// Unit tests for lab fulfilment (Store build, labs builder, Dec 11): the lab
// connectors' payload building (against a local fake, never a live lab),
// order delay hold maths, at cost pricing and mixed order splitting.
// Run: node --import tsx --test tests/unit-store-labs.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  addressText,
  buildLabSheet,
  holdUntilFor,
  isHoldDue,
  MAX_ORDER_DELAY_HOURS,
  missingAddressFields,
  parseAddress,
  priceAtCost,
  readLabSheet,
  retryDelayMinutes,
  sizeKey,
  splitOrderItems,
} from "../src/lib/labs/plan";
import { parseWhccSku, whcc, whccBase, whccHeaders, whccSelections, whccShipping, WHCC_API_VERSION, WHCC_LIVE_BASE, WHCC_TEST_BASE } from "../src/lib/labs/whcc";
import { prodigi, prodigiBody, PRODIGI_SANDBOX } from "../src/lib/labs/prodigi";
import { emailAdapter, emailOrderSheet, validEmail } from "../src/lib/labs/email";
import { labFileToken, readLabFileToken } from "../src/lib/labs/files";
import { isLabId, labIdFrom, labInfo, LABS } from "../src/lib/labs/catalog";
import { getAdapter, labStatusRows } from "../src/lib/labs/index";
import type { LabAccount, LabDeps, LabJob, MailLike, ShipTo } from "../src/lib/labs/types";

const SHIP: ShipTo = {
  name: "Ana Client",
  line1: "901 West Ave",
  line2: "Apt 4",
  city: "Austin",
  state: "TX",
  zip: "78701",
  country: "US",
  email: "ana@example.com",
  phone: "512-555-0100",
};

function job(over: Partial<LabJob> = {}): LabJob {
  return {
    version: 2,
    lab: "whcc",
    labName: "WHCC",
    orderNumber: "PX-1042",
    reprint: false,
    atCost: false,
    placedAt: "2026-12-01T10:00:00.000Z",
    customer: { name: "Ana Client", email: "ana@example.com" },
    shipTo: { ...SHIP },
    shipToText: "901 West Ave\nApt 4\nAustin, TX 78701",
    studioName: "North Light Studio",
    studioEmail: "studio@example.com",
    whiteLabel: false,
    note: "",
    labOrderId: "lo_1",
    items: [
      {
        itemId: "oi_1",
        product: "Lustre Print",
        category: "PRINT",
        size: "8x10",
        frame: "",
        quantity: 2,
        sku: "lustre-print",
        colorCorrect: true,
        filename: "IMG_001.jpg",
        source: "photo",
        fileUrl: "https://pixora.example/api/store/lab-file/tok1",
      },
    ],
    ...over,
  };
}

// ---------------------------------------------------------------- catalog

test("lab list holds every lab asked for, Fujifilm Canada included", () => {
  const ids = LABS.map((l) => l.id).sort();
  assert.deepEqual(ids, ["atkins", "fujifilm", "fujifilm-ca", "loxley", "millers", "mpix", "prodigi", "prodpi", "whcc"].sort());
  assert.equal(labInfo("fujifilm-ca").region, "Canada");
  // only labs with official public docs get an API connector
  assert.deepEqual(LABS.filter((l) => l.kind === "api").map((l) => l.id).sort(), ["prodigi", "whcc"]);
  for (const l of LABS.filter((x) => x.kind === "api")) assert.match(l.docsUrl ?? "", /^https:\/\//);
});

test("labIdFrom reads ids and display names", () => {
  assert.equal(labIdFrom("WHCC"), "whcc");
  assert.equal(labIdFrom("Miller's"), "millers");
  assert.equal(labIdFrom("Millers Lab"), "millers");
  assert.equal(labIdFrom("Fujifilm Canada"), "fujifilm-ca");
  assert.equal(labIdFrom("fujifilm-ca"), "fujifilm-ca");
  assert.equal(labIdFrom("Loxley Colour"), "loxley");
  assert.equal(labIdFrom(""), "whcc");
  assert.equal(labIdFrom("Unknown Lab"), "whcc");
  assert.ok(isLabId("mpix"));
  assert.ok(!isLabId("nope"));
});

test("status rows are honest: api labs need an account, email labs need an address", () => {
  const rows = labStatusRows({});
  assert.equal(rows.find((r) => r.id === "whcc")!.status, "Needs your lab account");
  assert.equal(rows.find((r) => r.id === "millers")!.ready, false);
  const ready = labStatusRows({ whcc: { apiKey: "k", mode: "test" }, millers: { orderEmail: "orders@lab.example" } });
  assert.match(ready.find((r) => r.id === "whcc")!.status, /^Connected/);
  assert.equal(ready.find((r) => r.id === "millers")!.status, "Orders go by email to orders@lab.example");
  assert.equal(getAdapter("mpix").info.kind, "email");
});

// ---------------------------------------------------------------- mixed orders

test("mixed order: the lab gets only lab items, grouped by lab", () => {
  const items = [
    { id: "a", category: "PRINT", selfFulfilled: false, lab: "WHCC" },
    { id: "b", category: "PRINT", selfFulfilled: true, lab: "WHCC" },
    { id: "c", category: "DIGITAL", selfFulfilled: false, lab: "" },
    { id: "d", category: "CANVAS", selfFulfilled: false, lab: "Miller's" },
    { id: "e", category: "PRINT", selfFulfilled: null, lab: "" },
  ];
  const s = splitOrderItems(items, "WHCC");
  assert.equal(s.fulfillment, "MIXED");
  assert.deepEqual(s.digital.map((i) => i.id), ["c"]);
  assert.deepEqual(s.self.map((i) => i.id), ["b", "e"]); // deleted product counts as self
  assert.deepEqual(s.lab.map((i) => i.id), ["a", "d"]);
  assert.deepEqual(s.byLab.get("whcc")!.map((i) => i.id), ["a"]);
  assert.deepEqual(s.byLab.get("millers")!.map((i) => i.id), ["d"]);
});

test("split fulfilment labels", () => {
  assert.equal(splitOrderItems([{ id: "a", category: "DIGITAL", selfFulfilled: false }], "WHCC").fulfillment, "DIGITAL");
  assert.equal(splitOrderItems([{ id: "a", category: "PRINT", selfFulfilled: false }], "WHCC").fulfillment, "LAB");
  assert.equal(splitOrderItems([{ id: "a", category: "PRINT", selfFulfilled: true }], "WHCC").fulfillment, "SELF");
  // default lab used when the sheet names none
  assert.ok(splitOrderItems([{ id: "a", category: "PRINT", selfFulfilled: false }], "Mpix").byLab.has("mpix"));
});

// ---------------------------------------------------------------- order delay

test("order delay: hold until paid time + delay hours", () => {
  const paid = new Date("2026-12-01T10:00:00.000Z");
  assert.equal(holdUntilFor(paid, 0), null);
  assert.equal(holdUntilFor(paid, 24)!.toISOString(), "2026-12-02T10:00:00.000Z");
  assert.equal(holdUntilFor(paid, 2.4)!.toISOString(), "2026-12-01T12:00:00.000Z");
  assert.equal(holdUntilFor(paid, -5), null);
  assert.equal(holdUntilFor(paid, 10_000)!.getTime() - paid.getTime(), MAX_ORDER_DELAY_HOURS * 3600_000);
  assert.equal(holdUntilFor(paid, Number.NaN), null);
});

test("order delay: due only once the time has come", () => {
  const hold = new Date("2026-12-02T10:00:00.000Z");
  assert.equal(isHoldDue(hold, new Date("2026-12-02T09:59:59.000Z")), false);
  assert.equal(isHoldDue(hold, new Date("2026-12-02T10:00:00.000Z")), true);
  assert.equal(isHoldDue(null, new Date()), true);
});

test("retry waits double then stop", () => {
  assert.deepEqual([1, 2, 3, 4].map(retryDelayMinutes), [15, 30, 60, 120]);
  assert.equal(retryDelayMinutes(5), null);
  assert.equal(retryDelayMinutes(0), null);
});

// ---------------------------------------------------------------- at cost

test("at cost: lab cost only, no markup, commission or fee, nothing charged", () => {
  const p = priceAtCost([
    { productName: "Lustre Print", variantName: "8x10", category: "PRINT", labCostCents: 165, qty: 3 },
    { productName: "Canvas", variantName: "16x20", category: "CANVAS", labCostCents: 4200, qty: 1 },
  ]);
  assert.equal(p.subtotalCents, 165 * 3 + 4200);
  assert.equal(p.commissionCents, 0);
  assert.equal(p.feeCents, 0);
  assert.equal(p.markupCents, 0);
  assert.equal(p.chargedCents, 0);
  assert.deepEqual(p.missing, []);
  assert.deepEqual(p.lines.map((l) => l.unitCents), [165, 4200]);
});

test("at cost: missing lab cost is refused by name; quantities clamped", () => {
  const p = priceAtCost([
    { productName: "Metal", variantName: "11x14", category: "METAL", labCostCents: 0, qty: 1 },
    { productName: "Print", variantName: "4x6", category: "PRINT", labCostCents: 30, qty: 9999 },
    { productName: "Print", variantName: "5x7", category: "PRINT", labCostCents: 50, qty: 0 },
  ]);
  assert.deepEqual(p.missing, ["Metal, 11x14"]);
  assert.equal(p.lines[1].qty, 500);
  assert.equal(p.lines[2].qty, 1);
});

// ---------------------------------------------------------------- addresses and sheet

test("parseAddress: US multi line with name", () => {
  const a = parseAddress("Ana Client\n901 West Ave\nApt 4\nAustin, TX 78701", { email: "ana@example.com" });
  assert.equal(a.name, "Ana Client");
  assert.equal(a.line1, "901 West Ave");
  assert.equal(a.line2, "Apt 4");
  assert.equal(a.city, "Austin");
  assert.equal(a.state, "TX");
  assert.equal(a.zip, "78701");
  assert.equal(a.country, "US");
  assert.deepEqual(missingAddressFields(a), []);
});

test("parseAddress: single line, Canada and UK", () => {
  const us = parseAddress("901 West Ave, Austin, TX 78701", { name: "Ana" });
  assert.equal(us.line1, "901 West Ave");
  assert.equal(us.city, "Austin");
  const ca = parseAddress("12 King St W\nToronto ON m5v2t6\nCanada", { name: "Bo" });
  assert.equal(ca.country, "CA");
  assert.equal(ca.state, "ON");
  assert.equal(ca.zip, "M5V 2T6");
  assert.equal(ca.city, "Toronto");
  const uk = parseAddress("3 Mill Lane\nGlasgow G1 1AA", { name: "Cat" });
  assert.equal(uk.country, "GB");
  assert.equal(uk.zip, "G1 1AA");
  assert.equal(uk.city, "Glasgow");
  const bad = parseAddress("somewhere", { name: "Dee" });
  assert.ok(missingAddressFields(bad).includes("postal code"));
  assert.match(addressText(SHIP), /Austin, TX 78701/);
});

test("lab sheet carries colour correction, print file source and white label; reads back", () => {
  const sheet = buildLabSheet({
    lab: "millers",
    order: {
      number: "PX-9",
      createdAt: new Date("2026-12-01T10:00:00.000Z"),
      customerName: "Ana Client",
      customerEmail: "ana@example.com",
      shippingAddress: "901 West Ave\nAustin, TX 78701",
      atCost: true,
    },
    items: [
      { id: "i1", productName: "Print", variantName: "8x10", category: "PRINT", frameName: "", qty: 0, photoName: "a.jpg", renderUrl: "", colorCorrect: true, labSku: " P810 " },
      { id: "i2", productName: "Card", variantName: "5x7", category: "CARD", frameName: "", qty: 25, photoName: "b.jpg", renderUrl: "/media/r.png", colorCorrect: false, labSku: "" },
    ],
    studioName: "North Light",
    studioEmail: "studio@example.com",
    whiteLabel: true,
  });
  assert.equal(sheet.labName, "Miller's");
  assert.equal(sheet.atCost, true);
  assert.equal(sheet.items[0].quantity, 1);
  assert.equal(sheet.items[0].sku, "P810");
  assert.equal(sheet.items[0].colorCorrect, true);
  assert.equal(sheet.items[1].source, "render");
  assert.equal(sheet.shipTo.city, "Austin");
  assert.deepEqual(readLabSheet(JSON.stringify(sheet)), sheet);
  assert.equal(readLabSheet('{"lab":"old"}'), null);
  assert.equal(readLabSheet("not json"), null);
  assert.equal(sizeKey('8 × 10"'), "8x10");
});

// ---------------------------------------------------------------- WHCC

test("WHCC headers, bases and lab code", () => {
  assert.equal(whccBase({ mode: "test" }), WHCC_TEST_BASE);
  assert.equal(whccBase({ mode: "live" }), WHCC_LIVE_BASE);
  const h = whccHeaders("KEY", { "Idempotency-Key": "x" });
  assert.equal(h.Authorization, "Bearer KEY");
  assert.equal(h["WHCC-API-Version"], WHCC_API_VERSION);
  assert.equal(h["Idempotency-Key"], "x");
  assert.deepEqual(parseWhccSku("framed-print?frame=black&mat=white"), { ref: "framed-print", fixed: { frame: "black", mat: "white" } });
  assert.deepEqual(parseWhccSku("lustre-print"), { ref: "lustre-print", fixed: {} });
});

test("WHCC selections: size matched, defaults used, required gaps reported, never guessed", () => {
  const fields = [
    { field: "size", required: true, values: [{ id: "5x7" }, { id: "8x10" }, { id: "11x14" }] },
    { field: "paper", default: "lustre" },
    { field: "quantity", required: true },
    { field: "mount", required: true },
  ];
  const r = whccSelections(fields, { size: "8×10 in", quantity: 3, product: "Print" }, { mount: "none" });
  assert.deepEqual(r.selections, { size: "8x10", paper: "lustre", mount: "none", quantity: 3 });
  assert.deepEqual(r.problems, []);
  const bad = whccSelections(fields, { size: "9x12", quantity: 1, product: "Print" });
  assert.equal(bad.problems.length, 2);
  assert.match(bad.problems[0], /no size matching "9x12"/);
  assert.match(bad.problems[1], /mount/);
});

test("WHCC shipping: drop ship address; white label maps to packaging and return address", () => {
  const plain = whccShipping({ shipTo: SHIP, whiteLabel: false }, { packagingId: "pkg_kraft_cream" });
  assert.equal(plain.type, "dropship");
  assert.equal(plain.priority, "dropship_lowest_cost");
  assert.deepEqual(plain.address, { name: "Ana Client", addr1: "901 West Ave", addr2: "Apt 4", city: "Austin", state: "TX", zip: "78701", country: "US", email: "ana@example.com", phone: "512-555-0100" });
  assert.equal(plain.packaging, undefined);
  const boutique = whccShipping(
    { shipTo: SHIP, whiteLabel: true },
    {
      shipping: "dropship_expedited",
      packagingId: "pkg_kraft_cream",
      returnAddress: { name: "North Light", addr1: "1 Main St", city: "Austin", state: "TX", zip: "78702", phone: "(512) 555-0199" },
    }
  );
  assert.equal(boutique.priority, "dropship_expedited");
  assert.equal(boutique.packaging, "pkg_kraft_cream");
  assert.deepEqual(boutique.returnAddress, { name: "North Light", addr1: "1 Main St", city: "Austin", state: "TX", zip: "78702", country: "US", phone: "5125550199" });
  // made-up packaging ids are never sent
  assert.equal(whccShipping({ shipTo: SHIP, whiteLabel: true }, { packagingId: "pkg_glitter" }).packaging, undefined);
});

type Call = { url: string; method: string; headers: Record<string, string>; body: unknown };

/** A local stand-in for WHCC's documented API, so no request ever leaves the machine. */
function fakeWhcc(opts: { offerPackaging?: boolean; failBuild?: boolean; status?: number } = {}) {
  const calls: Call[] = [];
  let polls = 0;
  const fetchFn = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input);
    const method = init?.method ?? "GET";
    const body = init?.body ? JSON.parse(String(init.body)) : undefined;
    calls.push({ url, method, headers: (init?.headers ?? {}) as Record<string, string>, body });
    const json = (status: number, v: unknown) => new Response(JSON.stringify(v), { status, headers: { "Content-Type": "application/json" } });
    assert.ok(url.startsWith(WHCC_TEST_BASE), `only the test base is used: ${url}`);
    if (opts.status) return json(opts.status, { error: "nope" });
    if (url.includes("/v1/catalog/products/")) {
      return json(200, { id: "lustre-print", configuration: { fields: [{ field: "size", required: true, values: [{ id: "8x10" }] }, { field: "quantity" }] } });
    }
    if (url.endsWith("/v1/commerce/configured-products") && method === "POST") {
      return json(202, { items: body.configuredProducts.map((_: unknown, i: number) => ({ configuredProductId: `cp_${i}`, status: "processing" })), actions: { poll: { url: `${WHCC_TEST_BASE}/v1/commerce/configured-products?ids=cp_0` } } });
    }
    if (url.includes("/v1/commerce/configured-products?ids=")) {
      polls++;
      return json(200, { items: [{ configuredProductId: "cp_0", status: opts.failBuild ? "failed" : polls > 1 ? "ready" : "processing" }] });
    }
    if (url.endsWith("/v1/commerce/submissions/calculate")) {
      return json(200, { validation: { isValidForSubmit: true }, options: { packaging: opts.offerPackaging ? [{ id: "pkg_charcoal" }] : [] } });
    }
    if (url.endsWith("/v1/commerce/submissions")) return json(202, { id: "sub_77", status: "submitting" });
    return json(404, {});
  }) as typeof fetch;
  return { calls, fetchFn };
}

function deps(fetchFn: typeof fetch, sendMail?: MailLike): LabDeps {
  return {
    fetch: fetchFn,
    sendMail: sendMail ?? (async () => ({ sent: false })),
    sleep: async () => {},
    userId: "u1",
  };
}

test("WHCC connector: catalog, build, poll, calculate, submit with idempotency key", async () => {
  const { calls, fetchFn } = fakeWhcc({ offerPackaging: true });
  const account: LabAccount = { apiKey: "TEST_KEY", mode: "test", packagingId: "pkg_charcoal" };
  const r = await whcc.submit(job({ whiteLabel: true }), account, deps(fetchFn));
  assert.equal(r.sent, true, r.detail);
  assert.equal(r.labReference, "sub_77");
  assert.match(r.detail, /test, nothing is printed/);
  const build = calls.find((c) => c.url.endsWith("/configured-products") && c.method === "POST")!;
  assert.deepEqual(build.body, {
    configuredProducts: [{ productId: "lustre-print", selections: { size: "8x10", quantity: 2 }, images: [{ url: "https://pixora.example/api/store/lab-file/tok1" }] }],
  });
  const submit = calls.find((c) => c.url.endsWith("/v1/commerce/submissions"))!;
  assert.equal(submit.headers["Idempotency-Key"], "pixora-lo_1");
  assert.equal(submit.headers.Authorization, "Bearer TEST_KEY");
  const sb = submit.body as { items: unknown[]; reference: string; shipping: { packaging?: string } };
  assert.deepEqual(sb.items, [{ configuredProductId: "cp_0" }]);
  assert.equal(sb.reference, "PX-1042");
  assert.equal(sb.shipping.packaging, "pkg_charcoal");
});

test("WHCC connector: packaging not offered is dropped and said; failures are plain", async () => {
  const a = fakeWhcc({ offerPackaging: false });
  const r = await whcc.submit(job({ whiteLabel: true }), { apiKey: "K", mode: "test", packagingId: "pkg_charcoal" }, deps(a.fetchFn));
  assert.equal(r.sent, true);
  assert.match(r.detail, /premium packaging is not offered/);
  assert.equal((a.calls.at(-1)!.body as { shipping: { packaging?: string } }).shipping.packaging, undefined);

  const b = fakeWhcc({ failBuild: true });
  const failed = await whcc.submit(job(), { apiKey: "K", mode: "test" }, deps(b.fetchFn));
  assert.equal(failed.sent, false);
  assert.match(failed.detail, /could not prepare/);

  const c = fakeWhcc({ status: 401 });
  const denied = await whcc.submit(job(), { apiKey: "K", mode: "test" }, deps(c.fetchFn));
  assert.equal(denied.sent, false);
  assert.match(denied.detail, /refused the API key/);
  assert.ok(!denied.retryable);

  const d = fakeWhcc({ status: 503 });
  assert.equal((await whcc.submit(job(), { apiKey: "K", mode: "test" }, deps(d.fetchFn))).retryable, true);
});

test("WHCC connector refuses before calling anything when details are missing", async () => {
  const { calls, fetchFn } = fakeWhcc();
  assert.match((await whcc.submit(job(), {}, deps(fetchFn))).detail, /API key/);
  assert.match((await whcc.submit(job({ shipTo: { ...SHIP, zip: "" } }), { apiKey: "K" }, deps(fetchFn))).detail, /postal code/);
  const noSku = job();
  noSku.items[0].sku = "";
  assert.match((await whcc.submit(noSku, { apiKey: "K" }, deps(fetchFn))).detail, /No WHCC product code/);
  const http = job();
  http.items[0].fileUrl = "http://localhost:3000/api/store/lab-file/x";
  assert.match((await whcc.submit(http, { apiKey: "K" }, deps(fetchFn))).detail, /https/);
  assert.equal(calls.length, 0);
  assert.equal(whcc.ready(undefined).ok, false);
});

// ---------------------------------------------------------------- Prodigi

test("Prodigi body: recipient, items, idempotency, branding insert for white label", () => {
  const body = prodigiBody(job({ whiteLabel: true }), { apiKey: "K", shipping: "Express", insertUrl: "https://studio.example/insert.png" }) as Record<string, any>;
  assert.equal(body.merchantReference, "PX-1042");
  assert.equal(body.shippingMethod, "Express");
  assert.equal(body.idempotencyKey, "pixora-lo_1");
  assert.deepEqual(body.recipient.address, { line1: "901 West Ave", line2: "Apt 4", townOrCity: "Austin", stateOrCounty: "TX", postalOrZipCode: "78701", countryCode: "US" });
  assert.equal(body.recipient.phoneNumber, "512-555-0100");
  assert.deepEqual(body.items, [{ merchantReference: "oi_1", sku: "lustre-print", copies: 2, sizing: "fillPrintArea", assets: [{ printArea: "default", url: "https://pixora.example/api/store/lab-file/tok1" }] }]);
  assert.deepEqual(body.branding, { flyer: { url: "https://studio.example/insert.png" } });
  const plain = prodigiBody(job(), { apiKey: "K", shipping: "Teleport" }) as Record<string, any>;
  assert.equal(plain.shippingMethod, "Budget");
  assert.equal(plain.branding, undefined);
  // no colour correction field is invented
  assert.ok(!JSON.stringify(body).toLowerCase().includes("colo"));
});

test("Prodigi connector posts to the sandbox only in test mode", async () => {
  const saved = process.env.PRODIGI_API_KEY;
  delete process.env.PRODIGI_API_KEY;
  try {
    const seen: string[] = [];
    const fetchFn = (async (u: string | URL | Request, init?: RequestInit) => {
      seen.push(String(u));
      assert.equal((init?.headers as Record<string, string>)["X-API-Key"], "SANDBOX_KEY");
      return new Response(JSON.stringify({ outcome: "Created", order: { id: "ord_123" } }), { status: 200 });
    }) as typeof fetch;
    const r = await prodigi.submit(job({ lab: "prodigi" }), { apiKey: "SANDBOX_KEY", mode: "test" }, deps(fetchFn));
    assert.equal(r.sent, true);
    assert.equal(r.labReference, "ord_123");
    assert.deepEqual(seen, [`${PRODIGI_SANDBOX}/v4.0/Orders`]);
    assert.equal(prodigi.ready(undefined).ok, false);
  } finally {
    if (saved !== undefined) process.env.PRODIGI_API_KEY = saved;
  }
});

// ---------------------------------------------------------------- email labs

test("email order sheet: links to full-size files, colour correction and packaging asked plainly", () => {
  const sheet = emailOrderSheet(job({ whiteLabel: true, note: "Rush please" }), { orderEmail: "orders@lab.example", accountNumber: "A-77" }, "Miller's");
  assert.match(sheet.subject, /Print order PX-1042 from North Light Studio/);
  assert.match(sheet.text, /Hello Miller's/);
  assert.match(sheet.text, /Our account number with you: A-77/);
  assert.match(sheet.text, /Full-size file: https:\/\/pixora\.example\/api\/store\/lab-file\/tok1/);
  assert.match(sheet.text, /colour correction requested/);
  assert.match(sheet.text, /white label/);
  assert.match(sheet.text, /Note: Rush please/);
  assert.match(sheet.text, /901 West Ave/);
  const [head, row] = sheet.csv.split("\n");
  assert.match(head, /^order,line,product,size/);
  assert.equal(row, "PX-1042,1,Lustre Print,8x10,,2,lustre-print,yes,IMG_001.jpg,https://pixora.example/api/store/lab-file/tok1");
});

test("email labs send only to the address the photographer typed, through the mailer", async () => {
  const sent: { to: string; subject: string; attachments?: unknown[] }[] = [];
  const mail: MailLike = async (o) => {
    sent.push(o);
    return { sent: true, id: "m1" };
  };
  const adapter = emailAdapter("fujifilm-ca");
  assert.equal(adapter.ready({}).ok, false);
  assert.match(adapter.ready({}).note, /Fujifilm Canada/);
  const none = await adapter.submit(job(), {}, deps(fetch, mail));
  assert.equal(none.sent, false);
  assert.equal(sent.length, 0);
  const ok = await adapter.submit(job(), { orderEmail: "orders@lab.example" }, deps(fetch, mail));
  assert.equal(ok.sent, true);
  assert.equal(sent[0].to, "orders@lab.example");
  assert.equal(sent[0].attachments!.length, 1);
  // mail not set up: honest, not retried
  const off = await adapter.submit(job(), { orderEmail: "orders@lab.example" }, deps(fetch, async () => ({ sent: false })));
  assert.equal(off.sent, false);
  assert.match(off.detail, /isn't set up/);
  assert.ok(!off.retryable);
  const err = await adapter.submit(job(), { orderEmail: "orders@lab.example" }, deps(fetch, async () => ({ sent: false, error: "rate limited" })));
  assert.equal(err.retryable, true);
  assert.ok(validEmail("a@b.co"));
  assert.ok(!validEmail("a@b"));
  assert.ok(!validEmail("a@b.co, c@d.co"));
});

// ---------------------------------------------------------------- print file links

test("print file links are signed and expire", () => {
  const now = Date.UTC(2026, 11, 1);
  const tok = labFileToken("oi_1", now, 30);
  assert.equal(readLabFileToken(tok, now + 1000), "oi_1");
  assert.equal(readLabFileToken(tok, now + 31 * 86400_000), null);
  const [body] = tok.split(".");
  assert.equal(readLabFileToken(`${body}.forged`, now), null);
  const other = labFileToken("oi_2", now);
  assert.equal(readLabFileToken(`${other.split(".")[0]}.${tok.split(".")[1]}`, now), null);
});
