// End-to-end checks for the store and plans build against a running Pixora
// server, with a local stand-in for the print lab and Stripe Tax
// (tests/fake-lab.ts). No real lab, Stripe or Apple service is ever called.
//
// Start the server with these extra settings, then run this file:
//   WHCC_API_KEY=whcc_test WHCC_API_BASE=http://127.0.0.1:4343 WHCC_WEBHOOK_SECRET=whsec_lab
//   STRIPE_SECRET_KEY=sk_test_fake STRIPE_API_BASE=http://127.0.0.1:4343 STRIPE_TAX_ENABLED=1
//   BASE=http://127.0.0.1:3103 DATABASE_URL=... node --import tsx --test tests/e2e-store.test.ts
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { existsSync, statSync } from "node:fs";
import path from "node:path";
import { PrismaClient } from "@prisma/client";
import { startFakeLab, type FakeLab } from "./fake-lab";
import { freePlanCommissionPct } from "../src/lib/pricing";

const BASE = process.env.BASE || "http://127.0.0.1:3103";
const db = new PrismaClient();
let fake: FakeLab;
let cookie = "";
let userId = "";
const SLUG = "emma-james-wedding";
const DRAFT = "pxs_site_draft";
let sheetId = "";
let photos: { id: string; filename: string }[] = [];
let print: { id: string; variants: { id: string; name: string; priceCents: number }[] };
let selfPrint: { id: string; variants: { id: string }[] };
let pickupId = "";
let cardProductId = "";
let collageProductId = "";

async function api(pathname: string, method = "GET", body?: unknown, signedIn = true, headers: Record<string, string> = {}) {
  const res = await fetch(`${BASE}${pathname}`, {
    method,
    redirect: "manual",
    headers: { "content-type": "application/json", ...(signedIn ? { cookie } : {}), ...headers },
    body: body === undefined ? undefined : typeof body === "string" ? body : JSON.stringify(body),
  });
  const text = await res.text();
  let json: any = {};
  try {
    json = JSON.parse(text);
  } catch {
    /* not JSON */
  }
  return { status: res.status, json, text, headers: res.headers };
}
const checkout = (body: Record<string, unknown>) => api(`/api/gallery/${SLUG}/checkout`, "POST", body, false);
const addr = (over: Record<string, string> = {}) => ({ line1: "1 Main St", line2: "", city: "Dallas", region: "TX", postal: "75001", country: "US", phone: "", ...over });
const buyer = { customerName: "Ann Lee", customerEmail: "ann@example.com", paymentMethod: "offline" };
const printLine = () => ({ productId: print.id, variantId: print.variants[2].id, photoId: photos[0].id, qty: 1 });

before(async () => {
  fake = await startFakeLab(Number(process.env.FAKE_LAB_PORT || 4343));
  const res = await fetch(`${BASE}/api/auth/login`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email: "demo@pixelset.app", password: "demo1234" }) });
  assert.equal(res.status, 200, "demo sign-in works");
  cookie = (res.headers.get("set-cookie") || "").split(";")[0];
  userId = (await db.user.findUniqueOrThrow({ where: { email: "demo@pixelset.app" } })).id;
  const col = await db.collection.findUniqueOrThrow({ where: { slug: SLUG }, include: { priceSheet: { include: { products: { include: { variants: { orderBy: { order: "asc" } } } } } } } });
  sheetId = col.priceSheetId!;
  photos = await db.photo.findMany({ where: { collectionId: col.id, isPrivate: false, mediaType: "IMAGE" }, take: 6, orderBy: { createdAt: "asc" }, select: { id: true, filename: true } });
  print = col.priceSheet!.products.find((p) => p.name === "Fine Art Print")!;
  selfPrint = col.priceSheet!.products.find((p) => p.name === "Signed Artist Print")!;
  // A clean slate for the things this file sets up.
  await db.coupon.deleteMany({ where: { userId, code: { in: ["HALFPRINT", "B2G1", "SOON", "ONCE"] } } });
  // Orders left by an earlier run of this file would use up the coupon limits.
  const old = await db.order.findMany({ where: { userId, customerEmail: "ann@example.com" }, select: { id: true } });
  const ids = old.map((o) => o.id);
  const labs = await db.labOrder.findMany({ where: { orderId: { in: ids } }, select: { id: true } });
  await db.labOrderEvent.deleteMany({ where: { labOrderId: { in: labs.map((l) => l.id) } } });
  await db.order.deleteMany({ where: { id: { in: ids } } });
  await db.shippingMethod.deleteMany({ where: { userId, kind: "PICKUP" } });
  await db.shippingMethod.updateMany({ where: { userId }, data: { countries: "" } });
  await db.storeProfile.update({ where: { userId }, data: { offlinePayments: true, cardPayments: false, minOrderCents: 0, storeOpen: true, taxEnabled: true, taxMode: "STRIPE", taxNexus: "", shipCountries: "", labEnabled: false, labProvider: "", orderDelayHours: 6 } });
});

after(async () => {
  await fake.close();
  await db.$disconnect();
});

// ---------------------------------------------------------------- S46 / S47 / S49

test("S46 the store ships only where the photographer chose, with a real address form", async () => {
  const set = await api("/api/store/settings", "PATCH", { shipCountries: ["us", "CA", "zz"] });
  assert.equal(set.status, 200, set.text);
  assert.equal((await db.storeProfile.findUniqueOrThrow({ where: { userId } })).shipCountries, "US,CA");
  const fr = await checkout({ lines: [printLine()], shipTo: addr({ country: "FR", region: "", postal: "75001", city: "Paris" }) });
  assert.equal(fr.status, 200, fr.text);
  assert.match(fr.json.shipCountryError, /does not ship to France/);
  assert.deepEqual(fr.json.shipCountries.map((c: any) => c.code), ["US", "CA"]);
  const blocked = await checkout({ lines: [printLine()], shipTo: addr({ country: "FR", region: "", city: "Paris" }), ...buyer, confirm: true });
  assert.equal(blocked.status, 400);
  assert.match(blocked.json.error, /does not ship to France/);
  const noZip = await checkout({ lines: [printLine()], shipTo: addr({ postal: "75" }), ...buyer, confirm: true });
  assert.equal(noZip.status, 400);
  assert.match(noZip.json.error, /ZIP/);
  const page = await api("/store/shipping");
  assert.equal(page.status, 200);
  assert.match(page.text, /Countries you ship to/);
});

test("S49 tax is worked out by Stripe Tax for the address, with the built-in table as fallback", async () => {
  const before = fake.calls.length;
  const p = await checkout({ lines: [printLine()], shipTo: addr() });
  assert.equal(p.status, 200, p.text);
  assert.equal(p.json.taxSource, "STRIPE");
  assert.equal(p.json.totals.tax, 206);
  const call = fake.calls.slice(before).find((c) => c.url === "/v1/tax/calculations");
  assert.ok(call, "Stripe Tax was asked");
  assert.match(decodeURIComponent(call!.raw), /customer_details\[address\]\[postal_code\]=75001/);
  // Manual mode never calls Stripe.
  await api("/api/store/settings", "PATCH", { taxMode: "AUTO" });
  const n = fake.calls.length;
  const t = await checkout({ lines: [printLine()], shipTo: addr() });
  assert.equal(t.json.taxSource, "TABLE");
  assert.ok(t.json.totals.tax > 0);
  assert.equal(fake.calls.length, n);
  await api("/api/store/settings", "PATCH", { taxMode: "STRIPE" });
  const page = await api("/store/taxes");
  assert.match(page.text, /Exact tax by address/);
  assert.match(page.text, /Connected\./);
});

// ---------------------------------------------------------------- coupons

test("S39 S40 S42 coupons: chosen products, buy and get free, start dates, per-gallery limits", async () => {
  const half = await api("/api/store/coupons", "POST", { code: "HALFPRINT", type: "PERCENT", value: 50, scope: "ITEMS", productIds: [print.id, "not-mine"], perCollectionLimit: 1 });
  assert.equal(half.status, 200, half.text);
  const row = await db.coupon.findUniqueOrThrow({ where: { userId_code: { userId, code: "HALFPRINT" } } });
  assert.equal(row.scope, "ITEMS");
  assert.equal(row.productIds, print.id, "only the photographer's own products are kept");
  const two = [printLine(), { productId: selfPrint.id, variantId: selfPrint.variants[0].id, photoId: photos[1].id, qty: 1 }];
  const p = await checkout({ lines: two, couponCode: "HALFPRINT", shipTo: addr() });
  assert.equal(p.json.totals.discount, Math.round(print.variants[2].priceCents / 2), "only the print is discounted");
  const wrong = await checkout({ lines: [two[1]], couponCode: "HALFPRINT", shipTo: addr() });
  assert.match(wrong.json.totals.couponError, /only works on Fine Art Print/);

  const bogo = await api("/api/store/coupons", "POST", { code: "B2G1", type: "FREE_PRODUCT", buyProductId: print.id, buyQty: 2 });
  assert.equal(bogo.status, 200, bogo.text);
  const short = await checkout({ lines: [{ ...printLine(), qty: 2 }], couponCode: "B2G1", shipTo: addr() });
  assert.match(short.json.totals.couponError, /Add 1 more Fine Art Print/);
  const ok = await checkout({ lines: [{ ...printLine(), qty: 3 }], couponCode: "B2G1", shipTo: addr() });
  assert.equal(ok.json.totals.discount, print.variants[2].priceCents);
  assert.match(ok.json.totals.freeProductName, /Fine Art Print/);

  const soon = await api("/api/store/coupons", "POST", { code: "SOON", type: "PERCENT", value: 10, startsAt: "2031-01-01" });
  assert.equal(soon.status, 200);
  const early = await checkout({ lines: [printLine()], couponCode: "SOON", shipTo: addr() });
  assert.match(early.json.totals.couponError, /starts on/);
  const sheetOnly = await api(`/api/store/coupons/${soon.json.id}`, "PATCH", { rules: true, startsAt: null, priceSheetIds: ["someone-elses"], type: "PERCENT", value: 10 });
  assert.equal(sheetOnly.status, 200);
  assert.equal((await db.coupon.findUniqueOrThrow({ where: { id: soon.json.id } })).priceSheetIds, "");
  await db.coupon.update({ where: { id: soon.json.id }, data: { priceSheetIds: "another-sheet" } });
  const elsewhere = await checkout({ lines: [printLine()], couponCode: "SOON", shipTo: addr() });
  assert.match(elsewhere.json.totals.couponError, /can't be used in this gallery/);
  const page = await api("/store/coupons");
  assert.equal(page.status, 200);
  assert.match(page.text, /Buy 2 Fine Art Print, get 1 Fine Art Print free/);
});

// ---------------------------------------------------------------- lab

let orderId = "";
test("S27 a paid lab order waits for review, and says so, while no lab is connected nothing is sent", async () => {
  await api("/api/store/settings", "PATCH", { labEnabled: true, labProvider: "prodigi", studioAddress: { name: "Demo Studio", line1: "9 Studio Rd", city: "Austin", region: "TX", postal: "73301", country: "US" } });
  const o = await checkout({ lines: [printLine()], couponCode: "HALFPRINT", shipTo: addr(), ...buyer, confirm: true });
  assert.equal(o.status, 200, o.text);
  orderId = o.json.orderId;
  const order = await db.order.findUniqueOrThrow({ where: { id: orderId }, include: { labOrders: true, items: true } });
  assert.equal(order.paymentStatus, "AWAITING_PAYMENT");
  assert.equal(order.fulfillment, "LAB");
  assert.equal(JSON.parse(order.shipTo).postal, "75001");
  assert.equal(order.taxSource, "STRIPE");
  assert.ok(order.taxCalcId.startsWith("taxcalc_"));
  assert.ok(order.labHoldUntil && Math.abs(order.labHoldUntil.getTime() - Date.now() - 6 * 3600e3) < 60e3, "held about 6 hours");
  assert.equal(order.labOrders.length, 1);
  assert.equal(order.labOrders[0].status, "QUEUED");
  // The per-gallery limit of HALFPRINT (1) is now used up.
  const again = await checkout({ lines: [printLine()], couponCode: "HALFPRINT", shipTo: addr() });
  assert.match(again.json.totals.couponError, /as many times as it can be in this gallery/);

  const unpaid = await api(`/api/store/orders/${orderId}/lab`, "POST", { action: "send" });
  assert.equal(unpaid.status, 409);
  assert.match(unpaid.json.detail, /Waiting for payment/);
  const paid = await api(`/api/store/orders/${orderId}/mark-paid`, "POST", {});
  assert.equal(paid.status, 200, paid.text);
  const after = await db.order.findUniqueOrThrow({ where: { id: orderId }, include: { labOrders: true } });
  assert.equal(after.paymentStatus, "PAID");
  assert.ok(after.taxTxnId.startsWith("tax_txn_"), "the tax is filed with Stripe Tax once paid");
  assert.equal(after.labOrders[0].status, "QUEUED", "still on hold");
  const send = await api(`/api/store/orders/${orderId}/lab`, "POST", { action: "send" });
  assert.equal(send.status, 409);
  assert.match(send.json.detail, /Lab not connected yet/);
  assert.equal((await db.labOrder.findFirstOrThrow({ where: { orderId } })).status, "QUEUED");
  const page = await api(`/store/orders/${orderId}`);
  assert.equal(page.status, 200);
  assert.match(page.text, /Lab not connected yet/);
  assert.match(page.text, /On hold for your review until/);
});

test("S09 S24 S28 change the order while it waits, then it goes to the lab with those choices", async () => {
  await api("/api/store/settings", "PATCH", { labProvider: "whcc" });
  await api(`/api/store/products/${print.id}/extras`, "PATCH", { labSku: "print-lustre", variants: print.variants.map((v) => ({ id: v.id, labSku: `print-${v.name}`, labOptions: "paper=lustre, finish=matte" })) });
  const item = (await db.orderItem.findFirstOrThrow({ where: { orderId } })).id;
  const noSku = await db.productVariant.findFirstOrThrow({ where: { id: print.variants[2].id } });
  assert.equal(JSON.parse(noSku.labOptions).paper, "lustre");
  for (const body of [
    { action: "options", colorCorrection: "on", packaging: "pkg_kraft_cream" },
    { action: "crop", itemId: item, mode: "fit" },
    { action: "swapPhoto", itemId: item, photoId: photos[2].id },
    { action: "hold", hours: 24 },
  ]) {
    const r = await api(`/api/store/orders/${orderId}/lab`, "POST", body);
    assert.equal(r.status, 200, `${body.action}: ${r.text}`);
  }
  const held = await db.order.findUniqueOrThrow({ where: { id: orderId }, include: { items: true } });
  assert.ok(held.labHoldUntil && held.labHoldUntil.getTime() - Date.now() > 23 * 3600e3);
  assert.equal(held.items[0].photoId, photos[2].id);
  assert.equal(held.items[0].cropMode, "fit");
  const foreign = await api(`/api/store/orders/${orderId}/lab`, "POST", { action: "swapPhoto", itemId: item, photoId: "nope" });
  assert.equal(foreign.status, 400);

  const before = fake.calls.length;
  const send = await api(`/api/store/orders/${orderId}/lab`, "POST", { action: "send" });
  assert.equal(send.status, 200, send.text);
  assert.match(send.json.detail, /Sent to WHCC \(test mode, nothing is printed\)/);
  const lo = await db.labOrder.findFirstOrThrow({ where: { orderId } });
  assert.equal(lo.status, "SENT");
  assert.ok(lo.labReference.startsWith("sub_"));
  assert.equal(lo.costCents, 1250);
  const sent = fake.calls.slice(before);
  const cfg = sent.find((c) => c.url === "/v1/commerce/configured-products")!;
  assert.equal(cfg.body.configuredProducts[0].productId, "print-8×10");
  assert.equal(cfg.body.configuredProducts[0].selections.paper, "lustre");
  assert.equal(cfg.body.configuredProducts[0].selections.color_correction, "yes");
  const swapped = await db.photo.findUniqueOrThrow({ where: { id: photos[2].id } });
  assert.ok(cfg.body.configuredProducts[0].images[0].url.endsWith(swapped.url.replace(/^https?:\/\/[^/]+/, "")), "the lab gets the swapped photo");
  const sub = sent.find((c) => c.url === "/v1/commerce/submissions")!;
  assert.equal(sub.body.shipping.packaging, "pkg_kraft_cream");
  assert.equal(sub.body.shipping.type, "dropship");
  assert.equal(sub.body.shipping.address.zip, "75001");
  // Once sent it cannot be sent twice or edited.
  assert.equal((await api(`/api/store/orders/${orderId}/lab`, "POST", { action: "send" })).status, 400);
  assert.equal((await api(`/api/store/orders/${orderId}/lab`, "POST", { action: "crop", itemId: item, mode: "fill" })).status, 400);
  assert.equal((await db.order.findUniqueOrThrow({ where: { id: orderId } })).status, "PROCESSING");
});

test("S09 lab progress messages update the order and email the client; forged ones are refused", async () => {
  const lo = await db.labOrder.findFirstOrThrow({ where: { orderId } });
  const conf = fake.submissions[lo.labReference].confirmationId;
  const body = JSON.stringify({ EventType: "order.shipped", ConfirmationId: conf, ShippingInfo: [{ Carrier: "UPS", TrackingNumber: "1Z999AA1", TrackingUrl: "https://track.example/1Z999AA1" }] });
  const t = Math.floor(Date.now() / 1000);
  const sig = createHmac("sha256", "whsec_lab").update(`${t}.${body}`).digest("hex");
  const forged = await api("/api/store/lab-webhook/whcc", "POST", body, false, { "whcc-signature": `t=${t},v1=${"0".repeat(64)}` });
  assert.equal(forged.status, 401);
  assert.equal((await db.labOrder.findUniqueOrThrow({ where: { id: lo.id } })).status, "SENT");
  const good = await api("/api/store/lab-webhook/whcc", "POST", body, false, { "whcc-signature": `t=${t},v1=${sig}` });
  assert.equal(good.status, 200, good.text);
  assert.equal(good.json.matched, true);
  const shipped = await db.labOrder.findUniqueOrThrow({ where: { id: lo.id } });
  assert.equal(shipped.status, "SHIPPED");
  assert.equal(shipped.trackingNumber, "1Z999AA1");
  assert.equal(shipped.carrier, "UPS");
  assert.equal((await db.order.findUniqueOrThrow({ where: { id: orderId } })).status, "SHIPPED");
  // A late "accepted" message never moves it backwards.
  const late = JSON.stringify({ EventType: "order.accepted", ConfirmationId: conf });
  const sig2 = createHmac("sha256", "whsec_lab").update(`${t}.${late}`).digest("hex");
  await api("/api/store/lab-webhook/whcc", "POST", late, false, { "whcc-signature": `t=${t},v1=${sig2}` });
  assert.equal((await db.labOrder.findUniqueOrThrow({ where: { id: lo.id } })).status, "SHIPPED");
  const events = await db.labOrderEvent.findMany({ where: { labOrderId: lo.id } });
  assert.ok(events.some((e) => e.status === "SHIPPED" && /tracking 1Z999AA1/.test(e.note)));
  // Reprint: a second lab order, sent straight away.
  const re = await api(`/api/store/orders/${orderId}/lab`, "POST", { action: "reprint", note: "Corner was creased" });
  assert.equal(re.status, 200, re.text);
  assert.equal(re.json.sent, true);
  assert.equal(await db.labOrder.count({ where: { orderId, isReprint: true, status: "SENT" } }), 1);
});

test("S13 an order with lab items and studio items is split, each part shipped its own way", async () => {
  await db.storeProfile.update({ where: { userId }, data: { orderDelayHours: 0 } });
  const o = await checkout({ lines: [printLine(), { productId: selfPrint.id, variantId: selfPrint.variants[0].id, photoId: photos[1].id, qty: 1 }], shipTo: addr(), ...buyer, confirm: true });
  assert.equal(o.status, 200, o.text);
  assert.deepEqual(o.json.shippingGroups.map((g: any) => g.group).sort(), ["LAB", "SELF"]);
  const order = await db.order.findUniqueOrThrow({ where: { id: o.json.orderId }, include: { labOrders: true } });
  assert.equal(order.fulfillment, "MIXED");
  assert.equal(order.labHoldUntil, null, "no review time set, so no hold");
  const before = fake.calls.length;
  await api(`/api/store/orders/${order.id}/mark-paid`, "POST", {});
  const lo = await db.labOrder.findFirstOrThrow({ where: { orderId: order.id } });
  assert.equal(lo.status, "SENT", "sent to the lab by itself as soon as it is paid");
  const cfg = fake.calls.slice(before).find((c) => c.url === "/v1/commerce/configured-products")!;
  assert.equal(cfg.body.configuredProducts.length, 1, "only the lab item goes to the lab");
  // The lab shipping alone does not finish a mixed order.
  await api(`/api/store/orders/${order.id}/lab`, "POST", { action: "setStatus", labOrderId: lo.id, status: "DELIVERED" });
  assert.notEqual((await db.order.findUniqueOrThrow({ where: { id: order.id } })).status, "COMPLETED");
  const page = await api(`/store/orders/${order.id}`);
  assert.match(page.text, /This order is split/);
});

test("S47 local pickup: no address asked, the lab sends to the studio, one tap tells the client it is ready", async () => {
  const made = await api("/api/store/shipping-methods", "POST", { kind: "PICKUP", name: "Collect from the studio", speed: "Ready in a week", baseCents: 0, pickupAddress: "9 Studio Rd, Austin", pickupNote: "Weekdays 10 to 4" });
  assert.equal(made.status, 200, made.text);
  pickupId = made.json.id;
  const p = await checkout({ lines: [printLine()], shipTo: addr() });
  const lab = p.json.shippingGroups.find((g: any) => g.group === "LAB");
  assert.ok(lab.options.some((o: any) => o.id === pickupId && o.pickup && o.pickupAddress === "9 Studio Rd, Austin"));
  assert.equal(p.json.pickup, false, "delivery stays the default");
  const o = await checkout({ lines: [printLine()], shipping: { LAB: pickupId }, country: "US", region: "TX", shipTo: { country: "US", region: "TX" }, ...buyer, confirm: true });
  assert.equal(o.status, 200, o.text);
  assert.equal(o.json.pickupAddress, "9 Studio Rd, Austin");
  const order = await db.order.findUniqueOrThrow({ where: { id: o.json.orderId } });
  assert.equal(order.pickup, true);
  assert.equal(order.shippingCents, 0);
  assert.match(order.shippingAddress, /^Pickup: 9 Studio Rd/);
  const early = await api(`/api/store/orders/${order.id}/lab`, "POST", { action: "pickupReady" });
  assert.equal(early.status, 400, "not before it is paid");
  const before = fake.calls.length;
  await api(`/api/store/orders/${order.id}/mark-paid`, "POST", {});
  const sub = fake.calls.slice(before).find((c) => c.url === "/v1/commerce/submissions")!;
  assert.equal(sub.body.shipping.type, "studio");
  assert.equal(sub.body.shipping.address.addr1, "9 Studio Rd");
  const ready = await api(`/api/store/orders/${order.id}/lab`, "POST", { action: "pickupReady" });
  assert.equal(ready.status, 200, ready.text);
  assert.ok((await db.order.findUniqueOrThrow({ where: { id: order.id } })).pickupReadyAt);
  // A country the store does not ship to can still choose pickup.
  const fr = await checkout({ lines: [printLine()], shipping: { LAB: pickupId }, shipTo: { country: "FR" } });
  assert.equal(fr.json.shipCountryError, "");
});

test("S50 the tax report groups paid orders by place and downloads as a spreadsheet", async () => {
  const r = await api("/api/store/tax-report?period=this-year&format=json");
  assert.equal(r.status, 200, r.text);
  const tx = r.json.rows.find((x: any) => x.region === "TX" && x.country === "US");
  assert.ok(tx && tx.orders >= 3 && tx.taxCents >= 206 * 3, JSON.stringify(tx));
  assert.ok(r.json.bySource.STRIPE >= 206 * 3);
  const csv = await api("/api/store/tax-report?period=this-year");
  assert.match(csv.headers.get("content-type") ?? "", /text\/csv/);
  assert.match(csv.text.split("\n")[0], /^Place,Country,State or province,Orders/);
  assert.match(csv.text, /Texas,US,TX/);
  const page = await api("/store/taxes/report?period=this-year");
  assert.equal(page.status, 200);
  assert.match(page.text, /Tax to remit/);
  assert.equal((await api("/api/store/tax-report", "GET", undefined, false)).status, 401);
});

// ---------------------------------------------------------------- S17 / S18 designs

test("S17 a client designs a card; the exact print file is made and sent to the lab", async () => {
  const made = await api("/api/store/products", "POST", { priceSheetId: sheetId, name: `Holiday Card ${Date.now()}`, category: "CARD", selfFulfilled: false, variants: [{ name: "5×7 Set of 25", priceCents: 6500 }] });
  assert.equal(made.status, 200, made.text);
  cardProductId = made.json.id;
  const variant = await db.productVariant.findFirstOrThrow({ where: { productId: cardProductId } });
  await api(`/api/store/products/${cardProductId}/extras`, "PATCH", { labSku: "card-5x7", layoutIds: ["card-trio", "card-framed", "bogus"] });
  assert.equal((await db.product.findUniqueOrThrow({ where: { id: cardProductId } })).layoutIds, "card-trio,card-framed");
  const line = (design: unknown) => ({ productId: cardProductId, variantId: variant.id, photoId: photos[0].id, qty: 1, design });
  const none = await checkout({ lines: [line(undefined)], shipTo: addr() });
  assert.equal(none.status, 400);
  assert.match(none.json.error, /Design your Holiday Card/);
  const notOffered = await checkout({ lines: [line({ layoutId: "card-arch", data: {} })], shipTo: addr() });
  assert.equal(notOffered.status, 400);
  const partial = await checkout({ lines: [line({ layoutId: "card-trio", data: { slots: [photos[0].id], texts: { greeting: "Joy", names: "The Lees" } } })], shipTo: addr() });
  assert.match(partial.json.error, /choose 2 more photos/);
  const o = await checkout({
    lines: [line({ layoutId: "card-trio", data: { slots: [photos[0].id, photos[1].id, photos[2].id], texts: { greeting: "Happy Holidays", names: "The Lee Family" }, bg: "#f6f1e8", ink: "#7a2e2e" } })],
    shipTo: addr(),
    ...buyer,
    confirm: true,
  });
  assert.equal(o.status, 200, o.text);
  const item = await db.orderItem.findFirstOrThrow({ where: { orderId: o.json.orderId } });
  assert.ok(item.designId);
  assert.equal(item.photoIds.split(",").length, 3);
  assert.ok(item.printFileUrl, "a print file was made");
  const file = path.join(process.cwd(), "public", item.printFileUrl.replace(/^\/media\//, "/").replace(/^\//, ""));
  assert.ok(existsSync(file), file);
  assert.ok(statSync(file).size > 20000, "a real 300 dpi image");
  const sharp = (await import("sharp")).default;
  const meta = await sharp(file).metadata();
  assert.equal(meta.width, 1500);
  assert.equal(meta.height, 2100);
  const before = fake.calls.length;
  await api(`/api/store/orders/${o.json.orderId}/mark-paid`, "POST", {});
  const cfg = fake.calls.slice(before).find((c) => c.url === "/v1/commerce/configured-products")!;
  assert.match(cfg.body.configuredProducts[0].images[0].url, /store-designs\//, "the lab gets the finished design, not a single photo");
});

test("S18 several photos in one print: the client fills a layout and the collage is printed", async () => {
  const made = await api("/api/store/products", "POST", { priceSheetId: sheetId, name: `Story Collage ${Date.now()}`, category: "PRINT", selfFulfilled: true, variants: [{ name: "20×16", priceCents: 9000 }] });
  collageProductId = made.json.id;
  const variant = await db.productVariant.findFirstOrThrow({ where: { productId: collageProductId } });
  const set = await api(`/api/store/products/${collageProductId}/extras`, "PATCH", { photoSlots: 4 });
  assert.equal(set.status, 200, set.text);
  const bad = await api(`/api/store/products/${cardProductId}/extras`, "PATCH", { photoSlots: 4 });
  assert.equal(bad.status, 400);
  const o = await checkout({
    lines: [{ productId: collageProductId, variantId: variant.id, photoId: photos[0].id, qty: 1, design: { layoutId: "hero-4", data: { slots: photos.slice(0, 4).map((p) => p.id) } } }],
    shipTo: addr(),
    ...buyer,
    confirm: true,
  });
  assert.equal(o.status, 200, o.text);
  const item = await db.orderItem.findFirstOrThrow({ where: { orderId: o.json.orderId } });
  assert.equal(item.photoIds.split(",").length, 4);
  const sharp = (await import("sharp")).default;
  const meta = await sharp(path.join(process.cwd(), "public", item.printFileUrl.replace(/^\/media\//, "/").replace(/^\//, ""))).metadata();
  assert.equal(meta.width, 6000);
  assert.equal(meta.height, 4800);
  const gallery = await api(`/g/${SLUG}`, "GET", undefined, false);
  assert.equal(gallery.status, 200);
});

test("S03 on the Free plan the commission is taken out of the card payment itself", async () => {
  const user = await db.user.findUniqueOrThrow({ where: { id: userId } });
  const studio = await db.studioProfile.findUniqueOrThrow({ where: { userId } });
  try {
    await db.user.update({ where: { id: userId }, data: { plan: JSON.stringify({ gallery: "free", website: "pro", studio: "pro" }) } });
    await db.studioProfile.update({ where: { userId }, data: { stripeConnected: true, stripeAccount: "acct_e2e_store" } });
    await db.storeProfile.update({ where: { userId }, data: { cardPayments: true } });
    const o = await checkout({ lines: [{ productId: selfPrint.id, variantId: selfPrint.variants[0].id, photoId: photos[0].id, qty: 1 }], shipTo: addr(), customerName: "Ann Lee", customerEmail: "ann@example.com", paymentMethod: "card", confirm: true });
    assert.equal(o.status, 200, o.text);
    assert.ok(o.json.checkoutUrl, o.text);
    const order = await db.order.findUniqueOrThrow({ where: { id: o.json.orderId } });
    assert.equal(order.commissionCents, Math.round(((order.subtotalCents - order.discountCents) * freePlanCommissionPct()) / 100));
    assert.equal(order.platformFeeCents, order.commissionCents);
    const session = fake.sessions[order.stripeSessionId];
    assert.equal(session.fee, order.commissionCents, "Stripe is told to move the commission to Pixora");
    assert.equal(session.account, "acct_e2e_store", "charged on the photographer's own Stripe account");
    fake.pay(order.stripeSessionId);
    await api(`/pay/order/${order.id}?session_id=${order.stripeSessionId}`, "GET", undefined, false);
    assert.equal((await db.order.findUniqueOrThrow({ where: { id: order.id } })).paymentStatus, "PAID");
    const page = await api(`/store/orders/${order.id}`);
    assert.match(page.text, /Taken out of the card payment automatically/);
    const list = await api("/store/orders");
    assert.match(list.text, /Store commission on the Free plan/);
  } finally {
    await db.user.update({ where: { id: userId }, data: { plan: user.plan ?? undefined } });
    await db.studioProfile.update({ where: { userId }, data: { stripeConnected: studio.stripeConnected, stripeAccount: studio.stripeAccount } });
    await db.storeProfile.update({ where: { userId }, data: { cardPayments: false } });
  }
});

test("S25 the photographer orders prints at lab cost, pays by card, and the lab gets it", async () => {
  await db.productVariant.update({ where: { id: print.variants[2].id }, data: { labCostCents: 420 } });
  const lines = [{ productId: print.id, variantId: print.variants[2].id, photoId: photos[0].id, qty: 2 }, { productId: print.id, variantId: print.variants[2].id, photoId: photos[1].id, qty: 2 }];
  const col = await db.collection.findUniqueOrThrow({ where: { slug: SLUG } });
  const q = await api("/api/store/at-cost", "POST", { collectionId: col.id, lines });
  assert.equal(q.status, 200, q.text);
  assert.equal(q.json.subtotalCents, 1680);
  assert.equal(q.json.lab.connected, true);
  assert.equal(q.json.payments.ready, true);
  assert.match(q.json.studioAddress, /9 Studio Rd/);
  // A self-printed product cannot be ordered from the lab.
  const self = await api("/api/store/at-cost", "POST", { collectionId: col.id, lines: [{ productId: selfPrint.id, variantId: selfPrint.variants[0].id, photoId: photos[0].id, qty: 1 }] });
  assert.equal(self.status, 400);
  const started = await api("/api/store/at-cost", "POST", { collectionId: col.id, lines, confirm: true });
  assert.equal(started.status, 200, started.text);
  const order = await db.order.findUniqueOrThrow({ where: { id: started.json.orderId }, include: { labOrders: true } });
  assert.equal(order.atCost, true);
  assert.equal(order.paymentStatus, "AWAITING_PAYMENT");
  assert.equal(order.commissionCents, 0);
  assert.equal(order.totalCents, q.json.totalCents);
  assert.equal(order.labOrders[0].status, "QUEUED", "nothing goes to the lab before the payment");
  const session = fake.sessions[order.stripeSessionId];
  assert.equal(session.amount, order.totalCents);
  assert.equal(session.account, "", "paid to Pixora, not to a connected account");
  // Opening the order before paying changes nothing.
  await api(`/store/orders/${order.id}?session_id=${order.stripeSessionId}`);
  assert.equal((await db.order.findUniqueOrThrow({ where: { id: order.id } })).paymentStatus, "AWAITING_PAYMENT");
  fake.pay(order.stripeSessionId);
  const before = fake.calls.length;
  const page = await api(`/store/orders/${order.id}?session_id=${order.stripeSessionId}`);
  assert.equal(page.status, 200);
  assert.match(page.text, /Your order, at lab cost/);
  const paid = await db.order.findUniqueOrThrow({ where: { id: order.id }, include: { labOrders: true } });
  assert.equal(paid.paymentStatus, "PAID");
  assert.equal(paid.labOrders[0].status, "SENT");
  const sub = fake.calls.slice(before).find((c) => c.url === "/v1/commerce/submissions")!;
  assert.equal(sub.body.shipping.type, "studio");
  assert.equal(sub.body.shipping.address.addr1, "9 Studio Rd");
  // Backing out of the card page cancels the unpaid order.
  const second = await api("/api/store/at-cost", "POST", { collectionId: col.id, lines, confirm: true });
  const back = await api(`/store/at-cost?cancelled=${second.json.orderId}`);
  assert.match(back.text, /You were not charged/);
  assert.equal((await db.order.findUniqueOrThrow({ where: { id: second.json.orderId } })).status, "CANCELLED");
  assert.equal(await db.labOrder.count({ where: { orderId: second.json.orderId, status: "CANCELLED" } }), 1);
});

test("S08 the shop shows products on the gallery's own photos, and the photographer chooses which", async () => {
  const col = await db.collection.findUniqueOrThrow({ where: { slug: SLUG } });
  const other = await db.photo.findFirst({ where: { collectionId: { not: col.id } }, select: { id: true } });
  const put = await api("/api/store/showcase", "PUT", { collectionId: col.id, photoIds: [photos[3].id, other?.id ?? "x", photos[1].id, photos[3].id] });
  assert.equal(put.status, 200, put.text);
  assert.deepEqual(put.json.photoIds, [photos[3].id, photos[1].id], "only this gallery's photos, no repeats");
  const page = await api(`/store/previews?gallery=${col.id}`);
  assert.equal(page.status, 200);
  assert.match(page.text.replace(/<!-- -->/g, ""), /2 of 12 chosen/);
  // The gallery has a password, so look at it as its owner.
  const gallery = await api(`/g/${SLUG}?shop=1`);
  assert.equal(gallery.status, 200);
  assert.ok(gallery.text.replace(/\\"/g, '"').includes(`"showcase":["${photos[3].id}","${photos[1].id}"]`), "the gallery carries the chosen photos, in order");
  assert.equal((await api("/api/store/showcase", "PUT", { collectionId: "nope", photoIds: [] })).status, 404);
});

test("S15 the album designer offers the sizes on sale, paper and corners", async () => {
  const album = await db.product.findFirstOrThrow({ where: { priceSheetId: sheetId, category: "ALBUM" }, include: { variants: { orderBy: { order: "asc" } } } });
  const made = await api("/api/store/albums", "POST", { productId: album.id, clientName: "Ann Lee", clientEmail: "ann@example.com" });
  assert.ok(made.status === 200 || made.status === 201, made.text);
  const design = await db.albumDesign.findFirstOrThrow({ where: { userId, productId: album.id }, orderBy: { createdAt: "desc" } });
  const got = await api(`/api/album/${design.token}`, "GET", undefined, false);
  assert.deepEqual(got.json.sizes, album.variants.map((v) => v.name));
  const put = await api(`/api/album/${design.token}`, "PUT", { cover: { material: "Linen", color: "Sage", debossText: "A & L", photoUrl: "", size: album.variants[0].name, paper: "Fine art", corners: "Rounded" }, pages: [] }, false);
  assert.equal(put.status, 200, put.text);
  const list = await api("/store/albums");
  assert.match(list.text, /Fine art paper · rounded corners · Linen in Sage · 0 spreads/);
  await db.albumDesign.delete({ where: { id: design.id } });
});

test("S15 an approved album gives a print-ready order sheet and can be emailed to the lab", async () => {
  const album = await db.product.findFirstOrThrow({ where: { priceSheetId: sheetId, category: "ALBUM" }, include: { variants: { orderBy: { order: "asc" } } } });
  await api("/api/store/albums", "POST", { productId: album.id, title: "Lee Wedding", clientName: "Ann Lee", clientEmail: "ann@example.com" });
  const design = await db.albumDesign.findFirstOrThrow({ where: { userId, productId: album.id }, orderBy: { createdAt: "desc" } });
  const cover = { material: "Leather", color: "Navy", debossText: "A & L", photoUrl: "", size: album.variants[0].name, paper: "Matte", corners: "Rounded" };
  const pages = [{ layout: "SPLIT", slots: [{ photoUrl: "/uploads/a.jpg", caption: "First look" }, { photoUrl: "/uploads/b.jpg", caption: "" }] }];
  assert.equal((await api(`/api/album/${design.token}`, "PUT", { cover, pages }, false)).status, 200);
  // Not approved yet: no sheet, no send.
  assert.equal((await api(`/api/store/albums/${design.id}/sheet`)).status, 400);
  assert.equal((await api(`/api/store/albums/${design.id}/send`, "POST")).status, 400);
  await db.albumDesign.update({ where: { id: design.id }, data: { status: "APPROVED" } });
  const sheet = await api(`/api/store/albums/${design.id}/sheet`);
  assert.equal(sheet.status, 200, sheet.text);
  assert.match(sheet.headers.get("content-disposition") || "", /lee-wedding-order-sheet\.txt/);
  for (const bit of [`Size: ${album.variants[0].name}`, "Paper: Matte", "Corners: Rounded", "Cover: Leather in Navy", "Deboss text: A & L", "Spreads: 1", "/uploads/a.jpg  Caption: First look", "/uploads/b.jpg"]) {
    assert.ok(sheet.text.includes(bit), `sheet has ${bit}`);
  }
  // No email sending connected in this run: the send says so and leaves the status alone.
  const sent = await api(`/api/store/albums/${design.id}/send`, "POST");
  assert.equal(sent.status, 400, sent.text);
  assert.equal((await db.albumDesign.findUniqueOrThrow({ where: { id: design.id } })).status, "APPROVED");
  const list = await api("/store/albums");
  assert.match(list.text, /Download order sheet/);
  // Another studio cannot read it.
  assert.equal((await api(`/api/store/albums/${design.id}/sheet`, "GET", undefined, false)).status, 401);
  await db.albumDesign.delete({ where: { id: design.id } });
});

test("S52 the website has a print store section that lists products and opens each gallery's shop", async () => {
  const { makeBlock, blockDef } = await import("../src/lib/blocks");
  assert.ok(blockDef("store"), "the block is offered in the website editor");
  const site = await db.website.findFirstOrThrow({ where: { userId } });
  await db.sitePage.deleteMany({ where: { websiteId: site.id, slug: "print-store-e2e" } });
  const page = await db.sitePage.create({ data: { websiteId: site.id, type: "CUSTOM", title: "Print store", slug: "print-store-e2e", order: 99, blocks: JSON.stringify([makeBlock("store")]) } });
  try {
    // The new page is a draft until the photographer publishes, so look at it as the owner in draft preview.
    const res = await api(`/site/${site.slug}/print-store-e2e`, "GET", undefined, true, { cookie: `${cookie}; ${DRAFT}=1` });
    assert.equal(res.status, 200);
    const html = res.text.replace(/<!-- -->/g, "");
    assert.match(html, /Fine Art Print/);
    assert.match(html, /From \$\d/);
    assert.ok(html.includes(`/g/${SLUG}?shop=1`), "each gallery card opens that gallery's shop");
    const home = await api(`/site/${site.slug}`, "GET", undefined, true, { cookie: `${cookie}; ${DRAFT}=1` });
    assert.ok(home.text.includes("print-store-e2e"), "the page is in the site menu");
  } finally {
    await db.sitePage.delete({ where: { id: page.id } });
  }
});

test("store screens open for the signed-in photographer", async () => {
  for (const p of ["/store/settings", "/store/shipping", "/store/coupons", "/store/taxes", `/store/price-sheets/${sheetId}`, "/store/orders", "/store/at-cost", "/store/previews"]) {
    const r = await api(p);
    assert.equal(r.status, 200, p);
  }
  const s = await api("/store/settings");
  assert.match(s.text, /Print lab/);
  assert.match(s.text, /Fujifilm Canada/);
  assert.match(s.text, /Connected \(test mode\)/);
  const cron = await api("/api/cron/store", "GET", undefined, false);
  assert.ok([401, 503].includes(cron.status));
});
