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
