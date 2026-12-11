// Store and plans build: unit tests that need no database. Fake lab and
// Stripe Tax servers run on localhost; nothing here calls a real service.
// Run: node --import tsx --test tests/unit-store.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { createHmac } from "node:crypto";
import type { AddressInfo } from "node:net";
import { couponAvailability, couponOutcome, describeCoupon, normaliseCountries, readShipTo, shipCountryList, shipToProblem, shipsTo, type CouponLine } from "../src/lib/store-rules";
import { quoteShipping, resolveTax, type ShippingMethodRow } from "../src/lib/store-rates";
import { computeCheckout } from "../src/lib/store";
import { buildTaxReport, stripeTaxQuote, stripeTaxReady, taxPeriod, taxReportCsv } from "../src/lib/store-tax";
import { CARD_LAYOUTS, cleanDesignData, collageLayouts, designProblem, findLayout, gridLayout, layoutsForProduct, needsDesign, sizeRatio } from "../src/lib/store-layouts";
import { readWhccEvent, verifyWhccSignature, whccProvider } from "../src/lib/labs/whcc";
import { labConnection, pickLab, LAB_NOT_CONNECTED, LAB_DIRECTORY } from "../src/lib/labs";
import { holdUntil, normaliseLabStatus } from "../src/lib/lab";
import type { LabJob } from "../src/lib/labs/types";
import { PLAN_STORAGE_BYTES, PLAN_CAMPAIGN_SENDS, FREE_CAMPAIGN_SENDS, ADD_ON_PRICES } from "../src/lib/pricing";

const L = (productId: string, unitCents: number, qty = 1, category = "PRINT"): CouponLine => ({ productId, productName: productId, category, qty, unitCents });

test("plan numbers: 200 GB, $12 storage block, 1,000 campaign emails", () => {
  assert.equal(PLAN_STORAGE_BYTES, 200 * 1024 ** 3);
  assert.equal(ADD_ON_PRICES.storageBlock, 1200);
  assert.equal(PLAN_CAMPAIGN_SENDS, 1000);
  assert.ok(FREE_CAMPAIGN_SENDS < PLAN_CAMPAIGN_SENDS);
});

test("S39 coupon on chosen products only discounts those lines", () => {
  const lines = [L("print810", 2000, 2), L("canvas", 10000, 1, "CANVAS")];
  const o = couponOutcome(lines, { type: "PERCENT", value: 50, minSpendCents: 0, scope: "ITEMS", productIds: "print810" });
  assert.equal(o.discount, 2000);
  const cat = couponOutcome(lines, { type: "FIXED", value: 3000, minSpendCents: 0, scope: "ITEMS", categories: "CANVAS" });
  assert.equal(cat.discount, 3000);
  const none = couponOutcome([L("mug", 500)], { type: "PERCENT", value: 50, minSpendCents: 0, scope: "ITEMS", productIds: "print810" }, { print810: "8x10 print" });
  assert.equal(none.discount, 0);
  assert.match(none.error, /8x10 print/);
});

test("S39 whole-order coupons and minimum spend keep their wording", () => {
  assert.equal(couponOutcome([L("a", 1000, 3)], { type: "PERCENT", value: 10, minSpendCents: 0 }).discount, 300);
  assert.match(couponOutcome([L("a", 1000)], { type: "PERCENT", value: 10, minSpendCents: 5000 }).error, /^Coupon requires a minimum spend of /);
  assert.equal(couponOutcome([L("a", 1000)], { type: "FREE_SHIPPING", value: 0, minSpendCents: 0 }).freeShipping, true);
});

test("S40 buy X get Y: same product, another product, and helpful errors", () => {
  const same = { type: "FREE_PRODUCT", value: 0, minSpendCents: 0, buyProductId: "p57", buyQty: 2 };
  assert.match(couponOutcome([L("p57", 800, 2)], same, { p57: "5x7" }).error, /Add 1 more 5x7/);
  assert.equal(couponOutcome([L("p57", 800, 3)], same).discount, 800);
  const other = { ...same, getProductId: "mag" };
  assert.match(couponOutcome([L("p57", 800, 2)], other, { mag: "Magnet" }).error, /Magnet/);
  const got = couponOutcome([L("p57", 800, 2), L("mag", 500, 1)], other);
  assert.equal(got.discount, 500);
  assert.match(got.freeProductName, /mag/);
  assert.match(couponOutcome([L("p57", 800, 1), L("mag", 500, 1)], other, { p57: "5x7" }).error, /needs 2 x 5x7/);
});

test("S42 coupon start date, price sheet limit and per-gallery limit", () => {
  const base = { active: true, useCount: 0 };
  const now = new Date("2026-12-11T12:00:00Z");
  assert.match(couponAvailability({ ...base, startsAt: new Date("2026-12-20T00:00:00Z") }, { now }), /starts on/);
  assert.equal(couponAvailability({ ...base, startsAt: new Date("2026-12-01T00:00:00Z") }, { now }), "");
  assert.match(couponAvailability({ ...base, expiresAt: new Date("2026-12-01T00:00:00Z") }, { now }), /expired/);
  assert.match(couponAvailability({ ...base, priceSheetIds: "s1,s2" }, { now, priceSheetId: "s9" }), /this gallery/);
  assert.equal(couponAvailability({ ...base, priceSheetIds: "s1,s2" }, { now, priceSheetId: "s2" }), "");
  assert.match(couponAvailability({ ...base, perCollectionLimit: 1 }, { now, usesInCollection: 1 }), /this gallery/);
  assert.match(couponAvailability({ ...base, useLimit: 5, useCount: 5 }, { now }), /use limit/);
  assert.match(describeCoupon({ type: "FREE_PRODUCT", value: 0, minSpendCents: 0, buyProductId: "a", buyQty: 2, getProductId: "b" }, { a: "8x10", b: "5x7" }), /Buy 2 8x10, get 1 5x7 free/);
});

test("S39 coupon feeds checkout totals and names the free product", () => {
  const lines = [{ productId: "a", productName: "Print", variantName: "8x10", category: "PRINT", photoId: "p", photoUrl: "", photoName: "", qty: 2, unitCents: 1000, shippingCents: 0, isDigital: false }];
  const t = computeCheckout({ lines, coupon: { type: "PERCENT", value: 25, minSpendCents: 0, scope: "ITEMS", productIds: "a" }, taxEnabled: true, taxRate: 10, giftCardBalance: null, shippingCents: 500 });
  assert.equal(t.discount, 500);
  assert.equal(t.tax, 150);
  assert.equal(t.total, 2000 - 500 + 500 + 150);
  const s = computeCheckout({ lines, coupon: null, taxEnabled: true, taxRate: 10, taxCentsOverride: 173, giftCardBalance: null, shippingCents: 0 });
  assert.equal(s.tax, 173);
});

const M = (p: Partial<ShippingMethodRow> & { id: string; name: string }): ShippingMethodRow => ({ speed: "", appliesTo: "ALL", baseCents: 900, perItemCents: 0, freeOverCents: 0, active: true, kind: "SHIP", pickupAddress: "", pickupNote: "", countries: "", ...p });
const shipLine = { productId: "a", qty: 1, unitCents: 2000, shippingCents: 400, isDigital: false, selfFulfilled: true };

test("S46 ship-to countries: store list, method countries, address checks", () => {
  assert.equal(shipsTo("", "FR"), true);
  assert.equal(shipsTo("US,CA", "FR"), false);
  assert.equal(shipsTo("US,CA", "ca"), true);
  assert.equal(normaliseCountries(["us", "zz", "CA", "US"]), "US,CA");
  assert.equal(shipCountryList("GB,IE").length, 2);
  assert.ok(shipCountryList("").length > 100);
  const methods = [M({ id: "us", name: "US post", countries: "US" }), M({ id: "intl", name: "International", countries: "GB,FR", baseCents: 2500 })];
  assert.deepEqual(quoteShipping([shipLine], methods, {}, "FR").groups[0].options.map((o) => o.id), ["intl"]);
  assert.equal(quoteShipping([shipLine], methods, {}, "US").total, 900);
  assert.equal(shipToProblem(readShipTo({ line1: "1 Main St", city: "Dallas", region: "tx", postal: "75001", country: "us" })), "");
  assert.match(shipToProblem(readShipTo({ line1: "1 Main St", city: "Dallas", region: "TX", postal: "750", country: "US" })), /ZIP/);
  assert.match(shipToProblem(readShipTo({ city: "Paris", country: "FR" })), /street/);
  assert.match(shipToProblem(readShipTo({ line1: "1 Rue", city: "Paris", country: "FR" })), /postcode/);
});

test("S47 pickup: offered beside delivery, never the default, free, no country limit", () => {
  const methods = [M({ id: "pick", name: "Studio pickup", kind: "PICKUP", baseCents: 0, pickupAddress: "12 Main St" }), M({ id: "post", name: "Post", countries: "US" })];
  const q = quoteShipping([shipLine], methods, {}, "US");
  assert.equal(q.groups[0].selectedId, "post");
  assert.equal(q.groups[0].pickup, false);
  const p = quoteShipping([shipLine], methods, { SELF: "pick" }, "US");
  assert.equal(p.groups[0].pickup, true);
  assert.equal(p.total, 0);
  assert.equal(p.groups[0].options.find((o) => o.id === "pick")?.pickupAddress, "12 Main St");
  // A country no delivery method serves still gets pickup.
  const far = quoteShipping([shipLine], methods, {}, "JP");
  assert.deepEqual(far.groups[0].options.map((o) => o.id), ["pick"]);
  assert.equal(far.groups[0].pickup, true);
});

test("S49 Stripe Tax: off without keys, quoted through the Stripe API when on, falls back on errors", async () => {
  const saved = { ...process.env };
  delete process.env.STRIPE_SECRET_KEY;
  delete process.env.STRIPE_TAX_ENABLED;
  assert.equal(stripeTaxReady(), false);
  const off = await stripeTaxQuote({ currency: "USD", lines: [{ reference: "1", amountCents: 1000, digital: false }], shippingCents: 0, address: { country: "US", region: "TX" } });
  assert.ok("error" in off && /not connected yet/.test(off.error));
  let seen = "";
  let fail = false;
  const server = http.createServer((req, res) => {
    let body = "";
    req.on("data", (c) => (body += c));
    req.on("end", () => {
      seen = `${req.method} ${req.url} ${decodeURIComponent(body)}`;
      res.setHeader("Content-Type", "application/json");
      if (fail) {
        res.statusCode = 400;
        return res.end(JSON.stringify({ error: { message: "The address is not valid" } }));
      }
      res.end(JSON.stringify({ id: "taxcalc_test_1", tax_amount_exclusive: 206 }));
    });
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  process.env.STRIPE_API_BASE = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  process.env.STRIPE_SECRET_KEY = "sk_test_unit";
  process.env.STRIPE_TAX_ENABLED = "1";
  try {
    const q = await stripeTaxQuote({ currency: "USD", lines: [{ reference: "1 Print", amountCents: 2000, digital: false }, { reference: "2 Download", amountCents: 500, digital: true }], shippingCents: 0, address: { line1: "1 Main St", city: "Dallas", region: "TX", postal: "75001", country: "US" } });
    assert.ok("ok" in q);
    if ("ok" in q) {
      assert.equal(q.taxCents, 206);
      assert.equal(q.calcId, "taxcalc_test_1");
      assert.match(q.label, /Texas/);
    }
    assert.match(seen, /POST \/v1\/tax\/calculations/);
    assert.match(seen, /line_items\[0\]\[amount\]=2000/);
    assert.match(seen, /customer_details\[address\]\[postal_code\]=75001/);
    assert.match(seen, /txcd_10501000/);
    fail = true;
    const bad = await stripeTaxQuote({ currency: "USD", lines: [{ reference: "1", amountCents: 2000, digital: false }], shippingCents: 0, address: { country: "US" } });
    assert.ok("error" in bad);
  } finally {
    server.close();
    process.env = saved;
  }
  // STRIPE mode falls back to the built-in table when Stripe gives no answer.
  const fallback = resolveTax({ taxEnabled: true, taxMode: "STRIPE", taxRate: 0, taxNexus: "" }, [], "US", "TX");
  assert.ok(fallback.ratePct > 0);
});

test("S50 tax report groups by place, nets refunds, exports CSV", () => {
  const o = (p: Partial<Parameters<typeof buildTaxReport>[0][number]>) => ({ totalCents: 1080, subtotalCents: 1000, discountCents: 0, shippingCents: 0, taxCents: 80, giftCardCents: 0, refundedCents: 0, shippingCountry: "US", shippingRegion: "TX", taxSource: "TABLE", ...p });
  const r = buildTaxReport([o({}), o({ refundedCents: 540 }), o({ shippingRegion: "CA", taxCents: 90, totalCents: 1090, taxSource: "STRIPE" }), o({ shippingCountry: "", shippingRegion: "", taxCents: 0, totalCents: 1000 })], new Date("2026-10-01"), new Date("2027-01-01"));
  const tx = r.rows.find((x) => x.region === "TX")!;
  assert.equal(tx.orders, 2);
  assert.equal(tx.taxCents, 160);
  assert.equal(tx.refundedTaxCents, 40);
  assert.equal(tx.netTaxCents, 120);
  assert.equal(r.totals.netTaxCents, 210);
  assert.equal(r.untaxedOrders, 1);
  assert.equal(r.bySource.STRIPE, 90);
  const csv = taxReportCsv(r);
  assert.match(csv.split("\n")[0], /Place,Country/);
  assert.match(csv, /Texas,US,TX,2,20.00,0.00,1.60,0.40,1.20/);
  assert.match(csv, /Total,,,4,/);
  const q = taxPeriod("last-quarter", new Date("2026-12-11"));
  assert.equal(q.from.getMonth(), 6);
  assert.equal(q.to.getMonth(), 9);
});

test("S17 S18 designs: layouts, cleaning, what is still missing", () => {
  assert.ok(CARD_LAYOUTS.length >= 6);
  for (const l of [...CARD_LAYOUTS, ...collageLayouts(4), ...collageLayouts(9)]) {
    for (const s of l.slots) assert.ok(s.x >= 0 && s.y >= 0 && s.x + s.w <= 1.0001 && s.y + s.h <= 1.0001, `${l.id} slot inside the canvas`);
  }
  assert.equal(gridLayout(5).slots.length, 5);
  assert.equal(findLayout("grid-6")?.slots.length, 6);
  assert.equal(findLayout("hero-4")?.slots.length, 4);
  assert.equal(findLayout("nope"), null);
  assert.equal(needsDesign({ category: "CARD" }), true);
  assert.equal(needsDesign({ category: "PRINT", photoSlots: 3 }), true);
  assert.equal(needsDesign({ category: "PRINT", photoSlots: 1 }), false);
  assert.deepEqual(layoutsForProduct({ category: "CARD", layoutIds: "card-arch,card-trio" }).map((l) => l.id), ["card-trio", "card-arch"]);
  assert.equal(layoutsForProduct({ category: "PRINT", photoSlots: 3 }).length, 3);
  const trio = findLayout("card-trio")!;
  const d = cleanDesignData({ slots: ["a", "b"], texts: { greeting: "  Hi <b>\u0007 ", names: "x".repeat(99) }, bg: "red", ink: "#123456" }, trio);
  assert.deepEqual(d.slots, ["a", "b", ""]);
  assert.equal(d.bg, trio.bg);
  assert.equal(d.ink, "#123456");
  assert.equal(d.texts.names.length, 44);
  assert.match(designProblem(d, trio), /1 more photo/);
  assert.equal(designProblem({ ...d, slots: ["a", "b", "c"] }, trio), "");
  assert.match(designProblem({ ...d, slots: ["a", "b", "c"], texts: { greeting: "", names: "" } }, trio), /greeting/);
  assert.equal(sizeRatio("5×7", true), 5 / 7);
  assert.equal(sizeRatio("20x16 canvas", false), 20 / 16);
  assert.equal(sizeRatio("Set of 25", true), null);
});

test("S09 S10 lab routing: honest when not connected, picks a lab by country", () => {
  const saved = { ...process.env };
  delete process.env.WHCC_API_KEY;
  delete process.env.PRODIGI_API_KEY;
  const store = { userId: "u", labEnabled: true, labProvider: "", labEndpoint: "", labEmail: "" };
  try {
    const none = labConnection(store, "US");
    assert.equal(none.connected, false);
    assert.equal(none.label, LAB_NOT_CONNECTED);
    assert.match(none.note, /WHCC_API_KEY/);
    assert.equal(labConnection({ ...store, labEnabled: false }).connected, false);
    process.env.WHCC_API_KEY = "test";
    assert.equal(pickLab(store, "US")?.id, "whcc");
    assert.equal(pickLab(store, "CA")?.id, "whcc");
    assert.equal(pickLab(store, "GB")?.id, "prodigi");
    assert.equal(labConnection(store, "US").connected, true);
    assert.match(labConnection(store, "US").label, /test mode/);
    assert.equal(labConnection(store, "GB").connected, false);
    assert.equal(pickLab({ ...store, labProvider: "email" }, "US")?.id, "email");
  } finally {
    process.env = saved;
  }
  for (const name of ["WHCC", "ProDPI", "Miller's", "Mpix", "Fujifilm Canada", "Loxley Colour", "Atkins Pro Lab"]) assert.ok(LAB_DIRECTORY.some((d) => d.name === name), name);
});

test("S27 review hold and lab status words", () => {
  const placed = new Date("2026-12-11T10:00:00Z");
  assert.equal(holdUntil(placed, 0), null);
  assert.equal(holdUntil(placed, 24)?.toISOString(), "2026-12-12T10:00:00.000Z");
  assert.equal(holdUntil(placed, 9999)?.toISOString(), "2026-12-18T10:00:00.000Z");
  assert.equal(normaliseLabStatus("in production"), "IN_PRODUCTION");
  assert.equal(normaliseLabStatus("Canceled"), "CANCELLED");
  assert.equal(normaliseLabStatus("failed"), "REJECTED");
  assert.equal(normaliseLabStatus("whatever"), null);
});

test("S09 S24 S28 WHCC adapter against a local fake: items, colour correction, packaging, idempotency, refusals", async () => {
  const saved = { ...process.env };
  const calls: { method: string; url: string; headers: http.IncomingHttpHeaders; body: Record<string, unknown> }[] = [];
  let refuse = false;
  const server = http.createServer((req, res) => {
    let raw = "";
    req.on("data", (c) => (raw += c));
    req.on("end", () => {
      const body = raw ? JSON.parse(raw) : {};
      calls.push({ method: req.method ?? "", url: req.url ?? "", headers: req.headers, body });
      res.setHeader("Content-Type", "application/json");
      const url = req.url ?? "";
      if (url.startsWith("/v1/catalog/products/")) return res.end(JSON.stringify({ configuration: { fields: url.includes("no-cc") ? [] : [{ name: "color_correction", options: [{ value: "no" }, { value: "yes" }] }] } }));
      if (url === "/v1/commerce/configured-products" && req.method === "POST") return res.end(JSON.stringify({ items: (body.configuredProducts as unknown[]).map((_, i) => ({ configuredProductId: `cp_${i}`, status: "ready" })) }));
      if (url === "/v1/commerce/submissions" && req.method === "POST") {
        if (refuse) {
          res.statusCode = 422;
          return res.end(JSON.stringify({ title: "Unprocessable", detail: "Address could not be verified", invalidParams: [{ name: "shipping.address.zip", reason: "is not valid" }] }));
        }
        res.statusCode = 202;
        return res.end(JSON.stringify({ id: "sub_123", status: "submitting", totalPrice: { value: "18.40" } }));
      }
      if (url.startsWith("/v1/commerce/submissions/")) return res.end(JSON.stringify({ id: "sub_123", status: "shipped", orders: [{ confirmationId: "conf_9", status: "shipped" }] }));
      res.statusCode = 404;
      res.end("{}");
    });
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  process.env.WHCC_API_BASE = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  process.env.WHCC_API_KEY = "whcc_test_key";
  const job: LabJob = {
    labOrderId: "lo1",
    orderId: "o1",
    reference: "ORD-1001",
    reprint: false,
    studioName: "Studio",
    recipient: { name: "Ann Lee", line1: "1 Main St", line2: "", city: "Dallas", region: "TX", postal: "75001", country: "US", phone: "", email: "ann@example.com" },
    shipTo: "client",
    speed: "expedited",
    colorCorrection: true,
    packaging: "pkg_kraft_cream",
    callbackUrl: "",
    items: [
      { name: "Print", size: "8x10", category: "PRINT", sku: "print-8x10", options: { paper: "lustre" }, quantity: 2, imageUrl: "https://x.test/a.jpg", imageUrls: ["https://x.test/a.jpg"], filename: "a.jpg", frame: "", crop: "fill" },
      { name: "Canvas", size: "16x20", category: "CANVAS", sku: "canvas-no-cc", options: {}, quantity: 1, imageUrl: "https://x.test/b.jpg", imageUrls: ["https://x.test/b.jpg"], filename: "b.jpg", frame: "", crop: "fill" },
    ],
  };
  const store = { labEndpoint: "", labEmail: "", userId: "u" };
  try {
    const noSku = await whccProvider.submit({ ...job, items: [{ ...job.items[0], sku: "" }] }, store);
    assert.equal(noSku.ok, false);
    assert.match(noSku.detail, /no WHCC product set/);
    assert.equal(calls.length, 0, "nothing is sent when a product is not mapped");

    const r = await whccProvider.submit(job, store);
    assert.equal(r.ok, true);
    assert.equal(r.reference, "sub_123");
    assert.equal(r.costCents, 1840);
    assert.match(r.detail, /test mode, nothing is printed/);
    assert.match(r.detail, /Canvas: this WHCC product has no colour correction option/);
    const cfg = calls.find((c) => c.url === "/v1/commerce/configured-products")!;
    assert.equal(cfg.headers.authorization, "Bearer whcc_test_key");
    assert.equal(cfg.headers["whcc-api-version"], "2026-10");
    const products = cfg.body.configuredProducts as { productId: string; selections: Record<string, unknown>; images: { url: string }[] }[];
    assert.equal(products[0].productId, "print-8x10");
    assert.equal(products[0].selections.paper, "lustre");
    assert.equal(products[0].selections.color_correction, "yes");
    assert.equal(products[1].selections.color_correction, undefined);
    const sub = calls.find((c) => c.url === "/v1/commerce/submissions")!;
    assert.equal(sub.headers["idempotency-key"], "pixora-lo1");
    const sb = sub.body as { reference: string; items: { quantity: number }[]; shipping: { type: string; priority: string; packaging: string; address: { addr1: string; zip: string; state: string } } };
    assert.equal(sb.reference, "ORD-1001");
    assert.deepEqual(sb.items.map((i) => i.quantity), [2, 1]);
    assert.equal(sb.shipping.type, "dropship");
    assert.equal(sb.shipping.priority, "dropship_expedited");
    assert.equal(sb.shipping.packaging, "pkg_kraft_cream");
    assert.equal(sb.shipping.address.zip, "75001");

    // Studio delivery (pickup and at-cost orders) and a reprint get their own idempotency key.
    calls.length = 0;
    await whccProvider.submit({ ...job, shipTo: "studio", reprint: true, colorCorrection: false, packaging: "" }, store);
    const sub2 = calls.find((c) => c.url === "/v1/commerce/submissions")!;
    assert.equal((sub2.body as { shipping: { type: string } }).shipping.type, "studio");
    assert.equal(sub2.headers["idempotency-key"], "pixora-lo1-r");
    assert.ok(!calls.some((c) => c.url.startsWith("/v1/catalog/")), "no colour lookup when colour correction is off");

    refuse = true;
    const bad = await whccProvider.submit(job, store);
    assert.equal(bad.ok, false);
    assert.match(bad.detail, /Address could not be verified/);
    assert.match(bad.detail, /shipping.address.zip/);

    const st = await whccProvider.refresh!("sub_123");
    assert.equal(st?.status, "SHIPPED");
    assert.equal(st?.reference, "conf_9");
  } finally {
    server.close();
    process.env = saved;
  }
});

test("S09 WHCC messages: signature check and event mapping", () => {
  const secret = "whsec_unit";
  const body = JSON.stringify({ EventType: "order.shipped", ConfirmationId: "conf_9", ShippingInfo: [{ Carrier: "UPS", TrackingNumber: "1Z999", TrackingUrl: "https://ups.test/1Z999" }] });
  const t = Math.floor(Date.now() / 1000);
  const sig = createHmac("sha256", secret).update(`${t}.${body}`).digest("hex");
  assert.equal(verifyWhccSignature(`t=${t},v1=${sig}`, body, secret), true);
  assert.equal(verifyWhccSignature(`t=${t},v1=${sig}`, body + " ", secret), false);
  assert.equal(verifyWhccSignature(`t=${t},v1=${sig}`, body, "other"), false);
  assert.equal(verifyWhccSignature(`t=${t - 3600},v1=${createHmac("sha256", secret).update(`${t - 3600}.${body}`).digest("hex")}`, body, secret), false, "old messages are refused");
  assert.equal(verifyWhccSignature("", body, secret), false);
  const e = readWhccEvent(JSON.parse(body));
  assert.equal(e?.status, "SHIPPED");
  assert.equal(e?.trackingNumber, "1Z999");
  assert.equal(e?.carrier, "UPS");
  assert.equal(readWhccEvent({ EventType: "order.rejected", ConfirmationId: "c", Errors: ["Image too small"] })?.status, "REJECTED");
  assert.equal(readWhccEvent({ EventType: "order.accepted", ConfirmationId: "c" })?.status, "IN_PRODUCTION");
  assert.equal(readWhccEvent({ EventType: "order.accepted" }), null);
});
