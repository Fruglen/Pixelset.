// End-to-end payment checks against a running Pixora server and the local
// fake Stripe (tests/fake-stripe.ts). No real Stripe or PayPal is ever called.
//
// Start the server with these extra settings, then run this file:
//   STRIPE_SECRET_KEY=sk_test_fake STRIPE_WEBHOOK_SECRET=whsec_test STRIPE_API_BASE=http://127.0.0.1:4242
//   STRIPE_INSTANT_PAYOUTS=1 PAYPAL_CLIENT_ID=pp_test PAYPAL_CLIENT_SECRET=pp_secret PAYPAL_API_BASE=http://127.0.0.1:4242
//   BASE=http://127.0.0.1:3101 DATABASE_URL=... node --import tsx --test tests/e2e-pay.test.ts
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { PrismaClient } from "@prisma/client";
import { startFakeStripe, type FakeStripe } from "./fake-stripe";

const BASE = process.env.BASE || "http://127.0.0.1:3101";
const FAKE_PORT = Number(process.env.FAKE_STRIPE_PORT || 4242);
const db = new PrismaClient();
let fake: FakeStripe;
let cookie = "";
let userId = "";

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function api(path: string, method = "GET", body?: unknown, signedIn = true) {
  const res = await fetch(`${BASE}${path}`, {
    method,
    redirect: "manual",
    headers: { "content-type": "application/json", ...(signedIn ? { cookie } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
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
/** Wait until a check passes (webhooks land a moment after the payment). */
async function until<T>(fn: () => Promise<T | null | undefined | false>, what: string, ms = 8000): Promise<T> {
  const end = Date.now() + ms;
  for (;;) {
    const v = await fn();
    if (v) return v;
    if (Date.now() > end) assert.fail(`timed out waiting for ${what}`);
    await sleep(150);
  }
}
const sessionIdOf = (url: string) => url.split("/pay/").pop() as string;

before(async () => {
  fake = await startFakeStripe({ port: FAKE_PORT, webhookUrl: `${BASE}/api/stripe/webhook`, webhookSecret: "whsec_test" });
  const res = await fetch(`${BASE}/api/auth/login`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ email: "demo@pixelset.app", password: "demo1234" }),
  });
  assert.equal(res.status, 200, "demo sign-in works");
  cookie = (res.headers.get("set-cookie") || "").split(";")[0];
  userId = (await db.user.findUniqueOrThrow({ where: { email: "demo@pixelset.app" } })).id;
  // Pixora-managed card payments on, PayPal on.
  const sw = await api("/api/studio/payments/switch", "POST", { to: "pixora" });
  assert.equal(sw.status, 200, sw.text);
  await db.studioProfile.update({ where: { userId }, data: { paypalConnected: true, tipsEnabled: true } });
  await db.storeProfile.update({ where: { userId }, data: { cardPayments: true, paypalPayments: true, offlinePayments: true, minOrderCents: 0, storeOpen: true } });
});

after(async () => {
  await fake.close();
  await db.$disconnect();
});

// ---------------------------------------------------------------- core

test("payments status shows Connected (test mode) and never a key", async () => {
  const r = await api("/api/payments/status");
  assert.equal(r.status, 200);
  assert.equal(r.json.label, "Connected (test mode)");
  assert.doesNotMatch(r.text, /sk_test_/);
});

test("webhook refuses a bad signature and handles an event only once", async () => {
  const bad = await fake.send("invoice.paid", { id: "in_x" }, { secret: "whsec_wrong" });
  assert.equal(bad.status, 400);
  const first = await fake.send("payment_intent.succeeded", { id: "pi_nothing", metadata: {} }, { id: "evt_once_1" });
  assert.equal(first.status, 200);
  const again = await fake.send("payment_intent.succeeded", { id: "pi_nothing", metadata: {} }, { id: "evt_once_1" });
  assert.equal(again.status, 200);
  assert.equal(again.json.duplicate, true);
});

// ---------------------------------------------------------------- store

async function storeFixture() {
  const collection = await db.collection.findUniqueOrThrow({ where: { slug: "emma-james-wedding" }, include: { priceSheet: { include: { products: { include: { variants: true } } } } } });
  const photos = await db.photo.findMany({ where: { collectionId: collection.id, isPrivate: false }, take: 4, orderBy: { createdAt: "asc" } });
  const digital = collection.priceSheet!.products.find((p) => p.category === "DIGITAL" && !p.allPhotos && p.pickCount === 0)!;
  const print = collection.priceSheet!.products.find((p) => p.category === "PRINT")!;
  return { collection, photos, digital, print, sheetId: collection.priceSheet!.id };
}
const customer = { customerName: "Test Client", customerEmail: "client@example.com", shippingAddress: "1 Test Street", country: "US", region: "CA" };

test("store checkout: card payment, webhook marks the order paid, downloads are delivered", async () => {
  const fx = await storeFixture();
  const lines = [{ productId: fx.digital.id, variantId: fx.digital.variants[0].id, photoId: fx.photos[0].id, qty: 1 }];
  const preview = await api("/api/gallery/emma-james-wedding/checkout", "POST", { lines, confirm: false }, false);
  assert.equal(preview.status, 200, preview.text);
  assert.ok(preview.json.paymentMethods.some((m: any) => m.id === "card"), "card is offered");
  assert.ok(preview.json.paymentMethods.some((m: any) => m.id === "paypal"), "PayPal is offered");
  assert.equal(preview.json.onlinePaymentEnabled, true);

  const placed = await api("/api/gallery/emma-james-wedding/checkout", "POST", { lines, ...customer, paymentMethod: "card", confirm: true }, false);
  assert.equal(placed.status, 200, placed.text);
  assert.equal(placed.json.awaitingPayment, true);
  assert.match(placed.json.checkoutUrl, /\/pay\/cs_test_/);
  assert.deepEqual(placed.json.downloads ?? [], [], "no downloads before payment");
  const orderId = placed.json.orderId as string;
  let order = await db.order.findUniqueOrThrow({ where: { id: orderId }, include: { items: true } });
  assert.equal(order.paymentStatus, "AWAITING_PAYMENT");
  assert.ok(order.items.every((i) => !i.downloadToken), "download links are held");

  // The receipt page offers payment and does not claim the order is paid.
  const before = await api(`/pay/order/${orderId}`, "GET", undefined, false);
  assert.match(before.text, /Waiting for payment/);
  assert.match(before.text, /Apple Pay/);

  await fake.pay(sessionIdOf(placed.json.checkoutUrl));
  order = await until(async () => {
    const o = await db.order.findUniqueOrThrow({ where: { id: orderId }, include: { items: true } });
    return o.paymentStatus === "PAID" ? o : null;
  }, "the order to be paid");
  assert.equal(order.processor, "stripe");
  assert.match(order.paymentRef, /^pi_/);
  assert.ok(order.paidAt);
  const token = order.items[0].downloadToken;
  assert.ok(token, "digital item got its download link");
  const dl = await fetch(`${BASE}/api/store/download/${token}`, { redirect: "manual" });
  assert.ok([200, 302, 307].includes(dl.status), `download gave ${dl.status}`);
  const receipt = await api(`/pay/order/${orderId}`, "GET", undefined, false);
  assert.match(receipt.text, /Receipt/);
  assert.match(receipt.text, /Your downloads/);

  // Paying twice (a repeated webhook) changes nothing.
  const s = fake.sessions.get(sessionIdOf(placed.json.checkoutUrl))!;
  const repeat = await fake.send("checkout.session.completed", s);
  assert.equal(repeat.status, 200);
  assert.equal(await db.studioMessage.count({ where: { userId, kind: "PAYMENT", subject: { contains: `${order.number} paid` } } }), 1, "one paid notice only");

  // S31: part refund, then the rest.
  const part = await api(`/api/store/orders/${orderId}/refund`, "POST", { amountCents: 500, reason: "Sorry for the delay" });
  assert.equal(part.status, 200, part.text);
  assert.equal(part.json.viaProcessor, true);
  assert.equal(fake.refunds.at(-1)!.amount, 500);
  let o2 = await db.order.findUniqueOrThrow({ where: { id: orderId } });
  assert.equal(o2.refundedCents, 500);
  assert.equal(o2.paymentStatus, "PARTIALLY_REFUNDED");
  const tooMuch = await api(`/api/store/orders/${orderId}/refund`, "POST", { amountCents: o2.totalCents });
  assert.equal(tooMuch.status, 400);
  const rest = await api(`/api/store/orders/${orderId}/refund`, "POST", {});
  assert.equal(rest.status, 200, rest.text);
  await sleep(300); // the charge.refunded webhook must not double count
  o2 = await db.order.findUniqueOrThrow({ where: { id: orderId } });
  assert.equal(o2.refundedCents, o2.totalCents);
  assert.equal(o2.paymentStatus, "REFUNDED");
});

test("store checkout: PayPal capture marks the order paid", async () => {
  const fx = await storeFixture();
  const lines = [{ productId: fx.digital.id, variantId: fx.digital.variants[0].id, photoId: fx.photos[1].id, qty: 1 }];
  const placed = await api("/api/gallery/emma-james-wedding/checkout", "POST", { lines, ...customer, paymentMethod: "paypal", confirm: true }, false);
  assert.equal(placed.status, 200, placed.text);
  assert.match(placed.json.checkoutUrl, /paypal\/approve\//);
  const ppId = placed.json.checkoutUrl.split("/").pop();
  const back = await fetch(`${BASE}/api/pay-order/${placed.json.orderId}/paypal-return?token=${ppId}`, { redirect: "manual" });
  assert.ok([302, 307].includes(back.status));
  assert.match(back.headers.get("location") || "", /paid=1/);
  const order = await db.order.findUniqueOrThrow({ where: { id: placed.json.orderId } });
  assert.equal(order.paymentStatus, "PAID");
  assert.equal(order.processor, "paypal");
});

test("store: minimum order, print credits, gift cards, packages and all-photos downloads", async () => {
  const fx = await storeFixture();
  const digitalLine = { productId: fx.digital.id, variantId: fx.digital.variants[0].id, photoId: fx.photos[0].id, qty: 1 };
  const printLine = { productId: fx.print.id, variantId: fx.print.variants[0].id, photoId: fx.photos[0].id, qty: 1 };

  // S26 minimum order
  await api("/api/store/settings", "PATCH", { minOrderCents: 500000 });
  const low = await api("/api/gallery/emma-james-wedding/checkout", "POST", { lines: [digitalLine], ...customer, paymentMethod: "card", confirm: true }, false);
  assert.equal(low.status, 400);
  assert.match(low.json.error, /minimum order is \$5,?000/i);
  await api("/api/store/settings", "PATCH", { minOrderCents: 0 });

  // S45 print credit: refused on downloads, capped to the printed products.
  const credit = await api("/api/store/gift-cards", "POST", { amountCents: 100000, kind: "PRINT_CREDIT", recipient: "e2e" });
  assert.equal(credit.status, 200, credit.text);
  const p1 = await api("/api/gallery/emma-james-wedding/checkout", "POST", { lines: [digitalLine], giftCardCode: credit.json.code, ...customer, confirm: false }, false);
  assert.match(p1.json.totals.giftCardError, /printed products/);
  const p2 = await api("/api/gallery/emma-james-wedding/checkout", "POST", { lines: [digitalLine, printLine], giftCardCode: credit.json.code, ...customer, confirm: false }, false);
  assert.equal(p2.status, 200, p2.text);
  const printPrice = fx.print.variants[0].priceCents;
  assert.ok(p2.json.totals.giftCard > 0 && p2.json.totals.giftCard <= printPrice, `credit ${p2.json.totals.giftCard} covers prints only (${printPrice})`);
  assert.ok(p2.json.totals.total > 0, "the download still has to be paid");

  // S44 gift card covering everything: no payment page, delivered straight away.
  const gift = await api("/api/store/gift-cards", "POST", { amountCents: 100000, recipient: "e2e" });
  const free = await api("/api/gallery/emma-james-wedding/checkout", "POST", { lines: [digitalLine], giftCardCode: gift.json.code, ...customer, paymentMethod: "card", confirm: true }, false);
  assert.equal(free.status, 200, free.text);
  assert.equal(free.json.awaitingPayment, false);
  assert.equal(free.json.checkoutUrl, "");
  assert.equal(free.json.downloads.length, 1);
  const left = await db.giftCard.findFirstOrThrow({ where: { userId, code: gift.json.code } });
  assert.equal(left.balanceCents, 100000 - free.json.totals.giftCard);

  // An expired gift card is refused.
  await db.giftCard.update({ where: { id: left.id }, data: { expiresAt: new Date(Date.now() - 86400000) } });
  const expired = await api("/api/gallery/emma-james-wedding/checkout", "POST", { lines: [digitalLine], giftCardCode: gift.json.code, ...customer, confirm: false }, false);
  assert.ok(expired.json.totals.giftCardError, "expired card gives an error");

  // S22 download package (client picks 3) and S20 all photos.
  const pack = await api("/api/store/products", "POST", { priceSheetId: fx.sheetId, name: "E2E three photo package", category: "DIGITAL", pickCount: 3, variants: [{ name: "High-res", priceCents: 4000 }] });
  assert.equal(pack.status, 200, pack.text);
  const all = await api("/api/store/products", "POST", { priceSheetId: fx.sheetId, name: "E2E all photos", category: "DIGITAL", allPhotos: true, variants: [{ name: "High-res", priceCents: 9000 }] });
  assert.equal(all.status, 200, all.text);
  const packP = await db.product.findFirstOrThrow({ where: { priceSheetId: fx.sheetId, name: "E2E three photo package" }, include: { variants: true }, orderBy: { order: "desc" } });
  const allP = await db.product.findFirstOrThrow({ where: { priceSheetId: fx.sheetId, name: "E2E all photos" }, include: { variants: true }, orderBy: { order: "desc" } });
  assert.equal(packP.pickCount, 3);
  assert.equal(allP.allPhotos, true);
  try {
    const tooMany = await api("/api/gallery/emma-james-wedding/checkout", "POST", { lines: [{ productId: packP.id, variantId: packP.variants[0].id, photoIds: fx.photos.map((p) => p.id), qty: 1 }], ...customer, confirm: false }, false);
    assert.equal(tooMany.status, 400);
    const lines = [
      { productId: packP.id, variantId: packP.variants[0].id, photoIds: fx.photos.slice(0, 3).map((p) => p.id), qty: 1 },
      { productId: allP.id, variantId: allP.variants[0].id, photoId: "", qty: 1 },
    ];
    const placed = await api("/api/gallery/emma-james-wedding/checkout", "POST", { lines, ...customer, paymentMethod: "card", confirm: true }, false);
    assert.equal(placed.status, 200, placed.text);
    assert.equal(placed.json.totals.subtotal, 13000, "one price per package, one for all photos");
    await fake.pay(sessionIdOf(placed.json.checkoutUrl));
    const order = await until(async () => {
      const o = await db.order.findUniqueOrThrow({ where: { id: placed.json.orderId }, include: { items: true } });
      return o.paymentStatus === "PAID" ? o : null;
    }, "the package order to be paid");
    assert.equal(order.items.filter((i) => i.productId === packP.id).length, 3, "three downloads for the package");
    assert.ok(order.items.every((i) => i.downloadToken), "every item has a download link");
    const allItem = order.items.find((i) => i.productId === allP.id)!;
    const meta = await api(`/api/store/download/${allItem.downloadToken}/bundle?meta=1`, "GET", undefined, false);
    assert.equal(meta.status, 200, meta.text);
    const total = meta.json.parts.reduce((n: number, p: any) => n + p.files, 0) + meta.json.misses.length;
    const inGallery = await db.photo.count({ where: { collectionId: fx.collection.id, isPrivate: false } });
    assert.ok(total >= inGallery, `bundle covers the gallery (${total} of ${inGallery})`);
  } finally {
    await db.product.updateMany({ where: { id: { in: [packP.id, allP.id] } }, data: { active: false } });
  }
});

test("store: change an unpaid order, then cancel it and get the gift card back (S32)", async () => {
  const fx = await storeFixture();
  const gift = await api("/api/store/gift-cards", "POST", { amountCents: 300, recipient: "e2e" });
  const lines = [
    { productId: fx.digital.id, variantId: fx.digital.variants[0].id, photoId: fx.photos[0].id, qty: 1 },
    { productId: fx.print.id, variantId: fx.print.variants[0].id, photoId: fx.photos[1].id, qty: 2 },
  ];
  const placed = await api("/api/gallery/emma-james-wedding/checkout", "POST", { lines, giftCardCode: gift.json.code, ...customer, paymentMethod: "offline", confirm: true }, false);
  assert.equal(placed.status, 200, placed.text);
  const orderId = placed.json.orderId;
  const before = await db.order.findUniqueOrThrow({ where: { id: orderId }, include: { items: true } });
  assert.equal(before.giftCardCents, 300);
  const printItem = before.items.find((i) => i.category === "PRINT")!;
  const edit = await api(`/api/store/orders/${orderId}`, "PATCH", { customerName: "New Name", shippingAddress: "2 New Road", items: [{ id: printItem.id, qty: 1 }] });
  assert.equal(edit.status, 200, edit.text);
  const mid = await db.order.findUniqueOrThrow({ where: { id: orderId }, include: { items: true } });
  assert.equal(mid.customerName, "New Name");
  assert.equal(mid.subtotalCents, before.subtotalCents - printItem.unitCents);
  assert.ok(mid.totalCents < before.totalCents);
  const cancel = await api(`/api/store/orders/${orderId}`, "PATCH", { action: "cancel" });
  assert.equal(cancel.status, 200, cancel.text);
  const end = await db.order.findUniqueOrThrow({ where: { id: orderId } });
  assert.equal(end.status, "CANCELLED");
  const card = await db.giftCard.findFirstOrThrow({ where: { userId, code: gift.json.code } });
  assert.equal(card.balanceCents, 300, "gift card balance came back");
  // A cancelled order cannot be paid.
  const pay = await api(`/api/pay-order/${orderId}`, "POST", { method: "card" }, false);
  assert.equal(pay.status, 409);
});

// ---------------------------------------------------------------- studio

test("M83: methods the studio switched off are left out of card checkout, bank debit only from $150", async () => {
  const set = await api("/api/studio/profile", "PATCH", { payMethodsOff: ["klarna", "not-a-method", "link"] });
  assert.equal(set.status, 200, set.text);
  const prof = await db.studioProfile.findFirstOrThrow({ where: { userId } });
  assert.equal(prof.payMethodsOff, "klarna,link", "unknown ids are dropped");
  const excludedFor = async (totalCents: number) => {
    const starts = new Date(Date.now() + 30 * 86400e3);
    const b = await db.booking.create({ data: { userId, title: "Methods test", startsAt: starts, endsAt: new Date(starts.getTime() + 3600e3), totalCents, retainerCents: 0, paymentStatus: "UNPAID", source: "ONLINE" } });
    const start = await api(`/api/pay-booking/${b.id}`, "POST", { method: "card", payFull: true }, false);
    assert.equal(start.status, 200, start.text);
    assert.match(String(start.json.url), /cs_test_/, "a new checkout was started");
    const call = fake.calls.filter((c) => c.method === "POST" && c.path === "checkout/sessions").pop()!;
    await db.booking.delete({ where: { id: b.id } }).catch(() => {});
    return Object.values((call.params.excluded_payment_method_types ?? {}) as Record<string, string>).sort();
  };
  assert.deepEqual(await excludedFor(5000), ["klarna", "link", "us_bank_account"]);
  assert.deepEqual(await excludedFor(20000), ["klarna", "link"], "bank debit can show from $150");
  const reset = await api("/api/studio/profile", "PATCH", { payMethodsOff: [] });
  assert.equal(reset.status, 200, reset.text);
  assert.deepEqual(await excludedFor(20000), [], "nothing left out once everything is back on");
});

test("booking: retainer paid with a tip, then the balance in full (M20, M21, M22)", async () => {
  const starts = new Date(Date.now() + 20 * 86400e3);
  const b = await db.booking.create({ data: { userId, title: "Pay test session", startsAt: starts, endsAt: new Date(starts.getTime() + 3600e3), totalCents: 40000, retainerCents: 10000, paymentStatus: "UNPAID", source: "ONLINE" } });
  const page = await api(`/pay/booking/${b.id}`, "GET", undefined, false);
  assert.equal(page.status, 200);
  assert.doesNotMatch(page.text, /Payments not connected yet/);

  const start = await api(`/api/pay-booking/${b.id}`, "POST", { tipCents: 1500, method: "card" }, false);
  assert.equal(start.status, 200, start.text);
  assert.match(start.json.url, /cs_test_/);
  let row = await db.booking.findUniqueOrThrow({ where: { id: b.id } });
  assert.equal(row.paymentStatus, "UNPAID", "nothing is marked paid before Stripe says so");
  const s1 = fake.sessions.get(sessionIdOf(start.json.url))!;
  assert.equal(s1.amount_total, 11500, "retainer plus tip");
  await fake.pay(s1.id);
  row = await until(async () => {
    const r = await db.booking.findUniqueOrThrow({ where: { id: b.id } });
    return r.paymentStatus === "RETAINER_PAID" ? r : null;
  }, "the retainer to be paid");
  assert.equal(row.paidCents, 10000);
  assert.equal(row.tipCents, 1500);

  const rest = await api(`/api/pay-booking/${b.id}`, "POST", { method: "card" }, false);
  assert.equal(rest.status, 200, rest.text);
  const s2 = fake.sessions.get(sessionIdOf(rest.json.url))!;
  assert.equal(s2.amount_total, 30000, "the rest of the booking");
  await fake.pay(s2.id);
  row = await until(async () => {
    const r = await db.booking.findUniqueOrThrow({ where: { id: b.id } });
    return r.paymentStatus === "PAID" ? r : null;
  }, "the booking to be paid in full");
  assert.equal(row.paidCents, 40000);
  const led = await db.studioPayment.findMany({ where: { userId, source: "BOOKING", sourceId: b.id } });
  assert.equal(led.length, 2, "two payments in the ledger");
  assert.equal(led.reduce((s, r) => s + r.tipCents, 0), 1500);
  const nothing = await api(`/api/pay-booking/${b.id}`, "POST", { method: "card" }, false);
  assert.equal(nothing.json.message, "Nothing is due right now.");
});

test("booking: a session gift card covers the whole retainer (M26)", async () => {
  const starts = new Date(Date.now() + 21 * 86400e3);
  const b = await db.booking.create({ data: { userId, title: "Gift test session", startsAt: starts, endsAt: new Date(starts.getTime() + 3600e3), totalCents: 20000, retainerCents: 5000, source: "ONLINE" } });
  const code = `PAYT${Date.now().toString(36).toUpperCase()}`;
  const gc = await db.giftCard.create({ data: { userId, code, initialCents: 7500, balanceCents: 7500 } });
  const r = await api(`/api/pay-booking/${b.id}`, "POST", { giftCardCode: code, method: "card" }, false);
  assert.equal(r.status, 200, r.text);
  assert.equal(r.json.paid, true);
  assert.equal((await db.booking.findUniqueOrThrow({ where: { id: b.id } })).paymentStatus, "RETAINER_PAID");
  assert.equal((await db.giftCard.findUniqueOrThrow({ where: { id: gc.id } })).balanceCents, 2500);
});

async function makeInvoice(totalCents: number, extra: Record<string, unknown> = {}) {
  return db.invoice.create({ data: { userId, number: `PT-${Date.now().toString(36)}-${Math.floor(Math.random() * 1e4)}`, title: "Pay test", status: "SENT", sentAt: new Date(), items: JSON.stringify([{ description: "Session", qty: 1, unitCents: totalCents }]), ...extra } });
}

test("invoice: paid by card with a tip, then part refunded (M37, M41, M44)", async () => {
  const inv = await makeInvoice(25000);
  const page = await api(`/pay/${inv.token}`, "GET", undefined, false);
  assert.equal(page.status, 200);
  const start = await api(`/api/pay/${inv.token}`, "POST", { method: "card", tipCents: 2000 }, false);
  assert.equal(start.status, 200, start.text);
  const s = fake.sessions.get(sessionIdOf(start.json.url))!;
  assert.equal(s.amount_total, 27000);
  assert.equal((await db.invoice.findUniqueOrThrow({ where: { id: inv.id } })).status, "SENT", "not paid before Stripe confirms");
  await fake.pay(s.id);
  const paid = await until(async () => {
    const i = await db.invoice.findUniqueOrThrow({ where: { id: inv.id } });
    return i.status === "PAID" ? i : null;
  }, "the invoice to be paid");
  assert.equal(paid.tipCents, 2000);
  assert.match(paid.processorRef, /^pi_/);
  // A repeated webhook does not pay it twice.
  await fake.send("checkout.session.completed", fake.sessions.get(s.id)!);
  assert.equal(await db.studioPayment.count({ where: { userId, source: "INVOICE", sourceId: inv.id, amountCents: { gt: 0 } } }), 1);

  const before = fake.refunds.length;
  const part = await api("/api/studio/payments/refund", "POST", { kind: "invoice", id: inv.id, amountCents: 5000, reason: "Shorter session" });
  assert.equal(part.status, 200, part.text);
  assert.equal(fake.refunds.length, before + 1, "the refund went through Stripe");
  assert.equal(Number(fake.refunds[fake.refunds.length - 1].amount), 5000);
  const row = await db.studioPayment.findFirstOrThrow({ where: { userId, source: "INVOICE", sourceId: inv.id, amountCents: { gt: 0 } } });
  assert.equal(row.refundedCents, 5000);
  const tooMuch = await api("/api/studio/payments/refund", "POST", { kind: "ledger", id: row.id, amountCents: 999999 });
  assert.equal(tooMuch.status, 400, "cannot refund more than was paid");
});

test("invoice: only the chosen ways to pay are offered, and a cancelled invoice cannot be paid (M37, M43)", async () => {
  const inv = await makeInvoice(8000, { paymentMethods: "paypal" });
  const card = await api(`/api/pay/${inv.token}`, "POST", { method: "card" }, false);
  assert.ok([400, 409].includes(card.status), card.text);
  assert.match(card.json.error, /not available/);
  const pp = await api(`/api/pay/${inv.token}`, "POST", { method: "paypal" }, false);
  assert.equal(pp.status, 200, pp.text);
  assert.ok(pp.json.url, "PayPal approval link");

  const cancel = await api(`/api/studio/invoices/${inv.id}`, "PATCH", { action: "cancel" });
  assert.equal(cancel.status, 200, cancel.text);
  const blocked = await api(`/api/pay/${inv.token}`, "POST", { method: "paypal" }, false);
  assert.equal(blocked.status, 400);
  const page = await api(`/pay/${inv.token}`, "GET", undefined, false);
  assert.match(page.text, /cancelled/i);
  const reopen = await api(`/api/studio/invoices/${inv.id}`, "PATCH", { action: "reopen" });
  assert.equal(reopen.status, 200, reopen.text);
  assert.equal((await db.invoice.findUniqueOrThrow({ where: { id: inv.id } })).cancelledAt, null);
});

test("invoice: 'take payment in person' never marks it paid by itself (M89)", async () => {
  const inv = await makeInvoice(6000);
  const r = await api(`/api/studio/invoices/${inv.id}`, "PATCH", { action: "tapToPay" });
  assert.equal(r.status, 200, r.text);
  assert.match(r.json.payUrl, new RegExp(`/pay/${inv.token}`));
  assert.equal((await db.invoice.findUniqueOrThrow({ where: { id: inv.id } })).status, "SENT");
});

test("payment link: create, pay with a tip, status shows paid (M48)", async () => {
  const made = await api("/api/studio/payment-links", "POST", { title: "Mini session deposit", amountCents: 7500 });
  assert.ok([200, 201].includes(made.status), made.text);
  const link = await db.paymentLink.findFirstOrThrow({ where: { userId, title: "Mini session deposit" }, orderBy: { createdAt: "desc" } });
  const page = await api(`/pay/link/${link.token}`, "GET", undefined, false);
  assert.equal(page.status, 200);
  assert.match(page.text, /Mini session deposit/);
  const start = await api(`/api/pay-link/${link.token}`, "POST", { method: "card", tipCents: 500, payerName: "Link Payer", payerEmail: "payer@example.com" }, false);
  assert.equal(start.status, 200, start.text);
  const s = fake.sessions.get(sessionIdOf(start.json.url))!;
  assert.equal(s.amount_total, 8000);
  assert.equal(await db.studioPayment.count({ where: { userId, source: "PAYMENT_LINK", sourceId: link.id } }), 0);
  await fake.pay(s.id);
  const row = await until(() => db.studioPayment.findFirst({ where: { userId, source: "PAYMENT_LINK", sourceId: link.id } }), "the link payment");
  assert.equal(row.amountCents, 7500);
  assert.equal(row.tipCents, 500, "the tip is kept apart from the amount");
  assert.equal(row.payerEmail, "payer@example.com");
  const full = await api("/api/studio/payments/refund", "POST", { kind: "ledger", id: row.id });
  assert.equal(full.status, 200, full.text);
  assert.equal((await db.studioPayment.findUniqueOrThrow({ where: { id: row.id } })).status, "REFUNDED");
  await db.paymentLink.update({ where: { id: link.id }, data: { active: false } });
  const off = await api(`/api/pay-link/${link.token}`, "POST", { method: "card" }, false);
  assert.equal(off.status, 404);
});

test("disputes list, payout balance, tax forms and instant payouts answer honestly (M84, M85, M86)", async () => {
  const d = await api("/api/studio/payments/disputes");
  assert.equal(d.status, 200, d.text);
  const p = await api("/api/studio/payments/payouts");
  assert.equal(p.status, 200, p.text);
  assert.equal(p.json.ownAccount, false, "Pixora-managed payments have no own Stripe balance");
  const no = await api("/api/studio/payments/payouts", "POST", { amountCents: 1000 });
  assert.equal(no.status, 409, "the shared account is never paid out");
  assert.equal(fake.payouts.length, 0);
  const t = await api("/api/studio/payments/tax-forms");
  assert.equal(t.status, 200, t.text);

  // With the photographer's own connected Stripe account, instant payouts work.
  await db.studioProfile.update({ where: { userId }, data: { stripeConnected: true, stripeAccount: "acct_test_e2e" } });
  try {
    const bal = await api("/api/studio/payments/payouts");
    assert.equal(bal.json.ownAccount, true, bal.text);
    assert.equal(bal.json.instantEnabled, true);
    const big = await api("/api/studio/payments/payouts", "POST", { amountCents: 99999999 });
    assert.equal(big.status, 400);
    const ok = await api("/api/studio/payments/payouts", "POST", { amountCents: 5000 });
    assert.equal(ok.status, 200, ok.text);
    assert.equal(fake.payouts.length, 1);
    assert.equal(fake.payouts[0].method, "instant");
    assert.equal(fake.payouts[0].account, "acct_test_e2e");
  } finally {
    await db.studioProfile.update({ where: { userId }, data: { stripeAccount: "" } });
    await api("/api/studio/payments/switch", "POST", { to: "pixora" });
  }
});

// ---------------------------------------------------------------- tap to pay prep

test("Tap to Pay prep: connection token, location and a card-present payment settle through the webhook (M88)", async () => {
  const anon = await api("/api/v1/terminal/connection-token", "POST", {}, false);
  assert.equal(anon.status, 401);
  await db.studioProfile.update({ where: { userId }, data: { terminalLocationId: "" } });
  const tok = await api("/api/v1/terminal/connection-token", "POST", {});
  assert.equal(tok.status, 200, tok.text);
  assert.match(tok.json.secret, /^pst_test_/);
  const bad = await api("/api/v1/terminal/location", "POST", { line1: "" });
  assert.equal(bad.status, 400);
  const loc = await api("/api/v1/terminal/location", "POST", { line1: "1 Studio Way", city: "Austin", state: "TX", postalCode: "78701" });
  assert.equal(loc.status, 200, loc.text);
  assert.ok(loc.json.location);
  assert.equal((await api("/api/v1/terminal/location")).json.location, loc.json.location);

  const inv = await makeInvoice(9000);
  const pi = await api("/api/v1/terminal/payment-intent", "POST", { invoiceId: inv.id });
  assert.equal(pi.status, 200, pi.text);
  assert.equal(pi.json.amountCents, 9000);
  assert.equal((await db.invoice.findUniqueOrThrow({ where: { id: inv.id } })).status, "SENT");
  const call = fake.calls.filter((c) => c.path === "payment_intents").pop()!;
  const ev = await fake.send("payment_intent.succeeded", { id: pi.json.paymentIntent, object: "payment_intent", amount: 9000, amount_received: 9000, status: "succeeded", payment_method_types: ["card_present"], metadata: call.params.metadata });
  assert.equal(ev.status, 200);
  await until(async () => (await db.invoice.findUniqueOrThrow({ where: { id: inv.id } })).status === "PAID", "the tap payment to settle");
});

// ---------------------------------------------------------------- Pixora plan

test("plan: subscribe monthly, add-on, switch to yearly with proration, cancel at period end, ended (M01, P02-P05, P08, P09)", async () => {
  const original = (await db.user.findUniqueOrThrow({ where: { id: userId } })).plan;
  await db.user.update({ where: { id: userId }, data: { plan: JSON.stringify({ gallery: "free", website: "free", studio: "free" }) } });
  const planOf = async () => JSON.parse((await db.user.findUniqueOrThrow({ where: { id: userId } })).plan);
  try {
    const start = await api("/api/account/billing");
    assert.equal(start.status, 200, start.text);
    assert.equal(start.json.stripeConnected, true);
    assert.equal(start.json.priceCents, 0);

    // Nothing can be bought as an add-on before there is a subscription.
    const early = await api("/api/account/billing", "POST", { action: "addon", key: "extraVideoHours", value: 1 });
    assert.equal(early.status, 403, early.text);

    const sub = await api("/api/account/billing", "POST", { action: "subscribe", gallery: "ultimate", website: "pro", studio: "pro", cycle: "monthly" });
    assert.equal(sub.status, 200, sub.text);
    assert.match(sub.json.url, /cs_test_/);
    assert.equal((await planOf()).gallery, "free", "the plan does not change before payment");
    const s = fake.sessions.get(sessionIdOf(sub.json.url))!;
    assert.equal(s.mode, "subscription");
    assert.equal(s.amount_total, 1000, "$10 a month");
    await fake.pay(s.id);
    let plan = await until(async () => {
      const p = await planOf();
      return p.billing?.status === "ACTIVE" ? p : null;
    }, "the plan to become active");
    assert.equal(plan.gallery, "ultimate");
    assert.equal(plan.billing.processor, "stripe");
    assert.equal(plan.billing.cycle, "monthly");
    const subId = plan.billing.stripeSubscriptionId as string;
    assert.match(subId, /^sub_/);

    const portal = await api("/api/account/billing", "POST", { action: "portal" });
    assert.equal(portal.status, 200, portal.text);
    assert.match(portal.json.url, /\/portal\//);

    // P08: an add-on becomes a line item on the same subscription.
    const addon = await api("/api/account/billing", "POST", { action: "addon", key: "extraVideoHours", value: 2 });
    assert.equal(addon.status, 200, addon.text);
    let items = fake.subscriptions.get(subId)!.items.data as any[];
    assert.equal(items.length, 2);
    assert.ok(items.some((it) => it.quantity === 2), "two extra video hours");
    assert.equal((await planOf()).billing.addOns.extraVideoHours, 2);

    // Monthly to yearly, prorated by Stripe.
    const yearly = await api("/api/account/billing", "POST", { action: "subscribe", gallery: "ultimate", website: "pro", studio: "pro", cycle: "annual" });
    assert.equal(yearly.status, 200, yearly.text);
    assert.ok(!yearly.json.url, "no new checkout for a change");
    const change = fake.calls.filter((c) => c.method === "POST" && c.path === `subscriptions/${subId}`).pop()!;
    assert.equal(change.params.proration_behavior, "create_prorations");
    items = fake.subscriptions.get(subId)!.items.data as any[];
    assert.ok(items.every((it) => it.price.recurring.interval === "year"));
    assert.equal(items.find((it) => it.price.metadata?.pixora === "plan" || /_plan_/.test(it.price.lookup_key || "")).price.unit_amount, 12000);
    assert.equal((await planOf()).billing.cycle, "annual");

    // A renewal keeps the plan active; a failed renewal tells the photographer.
    await fake.renew(subId);
    await fake.renew(subId, false);
    plan = await until(async () => {
      const p = await planOf();
      return p.billing.history.some((h: any) => h.type === "PAYMENT_FAILED") ? p : null;
    }, "the failed payment note");
    assert.equal(plan.billing.status, "ACTIVE");

    // Cancel at period end: still active until Stripe ends it.
    const cancel = await api("/api/account/billing", "POST", { action: "cancel" });
    assert.equal(cancel.status, 200, cancel.text);
    assert.equal(fake.subscriptions.get(subId)!.cancel_at_period_end, true);
    plan = await planOf();
    assert.equal(plan.billing.status, "ACTIVE");
    assert.equal(plan.billing.cancelAtPeriodEnd, true);
    assert.equal(plan.gallery, "ultimate", "paid features stay until the period ends");

    await fake.endSubscription(subId);
    plan = await until(async () => {
      const p = await planOf();
      return p.billing.status === "CLOSED" ? p : null;
    }, "the plan to end");
    assert.equal(plan.gallery, "free");
    assert.equal(plan.website, "free");
    assert.equal(plan.studio, "free");
  } finally {
    await db.user.update({ where: { id: userId }, data: { plan: original } });
  }
});
