// Unit tests for the money maths and the Stripe helpers that need no server
// or database. Run: node --import tsx --test tests/unit-pay.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  bookingDueCents,
  checkRefund,
  cleanTip,
  creditUsable,
  minimumOrderShortfall,
  printCreditLimitCents,
  prorate,
  retotalOrder,
  splitPayment,
  tipFromPercent,
} from "../src/lib/pay-math";
import { computeCheckout, type PricedLine } from "../src/lib/store";
import { retainerAmount, calcTotals } from "../src/lib/studio";
import {
  isStripeTag,
  paymentsStatus,
  processorFeeCents,
  processorTag,
  signStripePayload,
  stripeAccountOf,
  stripeEncode,
  stripeMode,
  verifyStripeSignature,
} from "../src/lib/processors";
import { planItemUnitCents, subscriptionLines } from "../src/lib/billing";
import { PLAN_PRICE_CENTS, ADD_ON_PRICES } from "../src/lib/pricing";

const line = (unitCents: number, qty = 1, isDigital = false): PricedLine => ({
  productId: "p",
  productName: isDigital ? "Download" : "Print",
  variantName: "",
  category: isDigital ? "DIGITAL" : "PRINT",
  photoId: "ph",
  photoUrl: "",
  photoName: "a.jpg",
  qty,
  unitCents,
  shippingCents: 0,
  isDigital,
});

// ------------------------------------------------------------------ tips
test("tips: percent presets round to whole cents", () => {
  assert.equal(tipFromPercent(12345, 15), 1852);
  assert.equal(tipFromPercent(10000, 20), 2000);
  assert.equal(tipFromPercent(0, 20), 0);
  assert.equal(tipFromPercent(5000, -5), 0);
});
test("tips: typed tips are cleaned and capped", () => {
  assert.equal(cleanTip("1500", 20000), 1500);
  assert.equal(cleanTip(-300, 20000), 0);
  assert.equal(cleanTip("abc", 20000), 0);
  assert.equal(cleanTip(12.6, 20000), 13);
  assert.equal(cleanTip(999999, 20000), 20000, "never more than the amount being paid");
  assert.equal(cleanTip(999999, 2000), 10000, "small payments allow up to $100");
});
test("tips: an invoice tip is added after tax, not taxed", () => {
  const t = calcTotals([{ description: "Session", qty: 1, unitCents: 10000 }], 10, "NONE", 0, 1500);
  assert.equal(t.tax, 1000);
  assert.equal(t.total, 12500);
});

// ------------------------------------------------------------------ deposits
test("deposits: retainer types", () => {
  assert.equal(retainerAmount("PERCENT", 25, 40000), 10000);
  assert.equal(retainerAmount("FIXED", 5000, 40000), 5000);
  assert.equal(retainerAmount("FIXED", 90000, 40000), 40000, "never more than the session");
  assert.equal(retainerAmount("FULL", 0, 40000), 40000);
  assert.equal(retainerAmount("NONE", 0, 40000), 0);
});
test("deposits: what is due at booking", () => {
  assert.equal(bookingDueCents({ totalCents: 40000, retainerCents: 10000 }), 10000);
  assert.equal(bookingDueCents({ totalCents: 40000, retainerCents: 10000, payFull: true }), 40000);
  assert.equal(bookingDueCents({ totalCents: 40000, retainerCents: 10000, paidCents: 10000 }), 0, "retainer already paid");
  assert.equal(bookingDueCents({ totalCents: 40000, retainerCents: 10000, paidCents: 10000, payFull: true }), 30000, "pay the rest");
  assert.equal(bookingDueCents({ totalCents: 40000, retainerCents: 0 }), 0);
});
test("deposits: gift card covers the amount due, never the tip", () => {
  assert.deepEqual(splitPayment({ dueCents: 10000, tipCents: 1500, giftBalanceCents: 4000 }), { giftCents: 4000, tipCents: 1500, chargeCents: 7500 });
  assert.deepEqual(splitPayment({ dueCents: 10000, tipCents: 1500, giftBalanceCents: 50000 }), { giftCents: 10000, tipCents: 1500, chargeCents: 1500 });
  assert.deepEqual(splitPayment({ dueCents: 10000, giftBalanceCents: 50000 }), { giftCents: 10000, tipCents: 0, chargeCents: 0 });
  assert.deepEqual(splitPayment({ dueCents: 10000 }), { giftCents: 0, tipCents: 0, chargeCents: 10000 });
});

// ------------------------------------------------------------------ refunds
test("refunds: full, partial and over-refund", () => {
  assert.deepEqual(checkRefund({ paidCents: 10000, refundedCents: 0 }), { amountCents: 10000, full: true });
  assert.deepEqual(checkRefund({ paidCents: 10000, refundedCents: 0, amountCents: 2500 }), { amountCents: 2500, full: false });
  assert.deepEqual(checkRefund({ paidCents: 10000, refundedCents: 2500, amountCents: 7500 }), { amountCents: 7500, full: true });
  assert.ok("error" in checkRefund({ paidCents: 10000, refundedCents: 2500, amountCents: 7501 }), "cannot refund more than is left");
  assert.ok("error" in checkRefund({ paidCents: 10000, refundedCents: 10000 }), "already refunded");
  assert.ok("error" in checkRefund({ paidCents: 10000, refundedCents: 0, amountCents: -5 }));
});

// ------------------------------------------------------------------ proration
test("proration: halfway through a month", () => {
  const start = Date.UTC(2026, 0, 1);
  const end = Date.UTC(2026, 0, 31);
  const mid = (start + end) / 2;
  const up = prorate({ currentPriceCents: 1000, newPriceCents: 2000, periodStartMs: start, periodEndMs: end, nowMs: mid });
  assert.equal(up.creditCents, 500);
  assert.equal(up.dueCents, 1000);
  assert.equal(up.netCents, 500);
  const down = prorate({ currentPriceCents: 2000, newPriceCents: 1000, periodStartMs: start, periodEndMs: end, nowMs: mid });
  assert.equal(down.netCents, -500, "a downgrade leaves a credit");
});
test("proration: monthly to yearly charges the full year less unused time", () => {
  const start = Date.UTC(2026, 0, 1);
  const end = Date.UTC(2026, 0, 31);
  const p = prorate({ currentPriceCents: 1000, newPriceCents: 12000, periodStartMs: start, periodEndMs: end, nowMs: start + (end - start) * 0.25, cycleChanged: true });
  assert.equal(p.creditCents, 750);
  assert.equal(p.dueCents, 12000);
  assert.equal(p.netCents, 11250);
});
test("proration: outside the period is clamped", () => {
  const p = prorate({ currentPriceCents: 1000, newPriceCents: 2000, periodStartMs: 0, periodEndMs: 1000, nowMs: 5000 });
  assert.equal(p.fraction, 0);
  assert.equal(p.netCents, 0);
});

// ------------------------------------------------------------------ coupons, tax, minimum order
test("coupons are applied before tax", () => {
  const t = computeCheckout({ lines: [line(10000)], coupon: { type: "PERCENT", value: 10, minSpendCents: 0 }, taxEnabled: true, taxRate: 8, giftCardBalance: null, shippingCents: 500 });
  assert.equal(t.discount, 1000);
  assert.equal(t.tax, 720, "8% of $90, not of $100");
  assert.equal(t.total, 9000 + 500 + 720);
});
test("fixed coupons never go below zero and tax follows", () => {
  const t = computeCheckout({ lines: [line(3000)], coupon: { type: "FIXED", value: 5000, minSpendCents: 0 }, taxEnabled: true, taxRate: 10, giftCardBalance: null, shippingCents: 0 });
  assert.equal(t.discount, 3000);
  assert.equal(t.tax, 0);
  assert.equal(t.total, 0);
});
test("gift cards come off after tax and shipping", () => {
  const t = computeCheckout({ lines: [line(10000)], coupon: null, taxEnabled: true, taxRate: 10, giftCardBalance: 5000, shippingCents: 1000 });
  assert.equal(t.tax, 1000);
  assert.equal(t.giftCard, 5000);
  assert.equal(t.total, 7000);
});
test("minimum order uses goods after the coupon, before shipping and tax", () => {
  assert.equal(minimumOrderShortfall(4500, 5000), 500);
  assert.equal(minimumOrderShortfall(5000, 5000), 0);
  assert.equal(minimumOrderShortfall(100, 0), 0, "no minimum set");
  const t = computeCheckout({ lines: [line(5000)], coupon: { type: "PERCENT", value: 20, minSpendCents: 0 }, taxEnabled: true, taxRate: 10, giftCardBalance: null, shippingCents: 900 });
  assert.equal(minimumOrderShortfall(t.subtotal - t.discount, 5000), 1000, "shipping and tax do not count toward the minimum");
});
test("print credits only pay for prints", () => {
  const lines = [
    { qty: 1, unitCents: 6000, isDigital: false },
    { qty: 1, unitCents: 4000, isDigital: true },
  ];
  assert.equal(printCreditLimitCents({ lines, discountCents: 0 }), 6000);
  assert.equal(printCreditLimitCents({ lines, discountCents: 1000 }), 5400, "the coupon is shared in proportion");
  assert.equal(printCreditLimitCents({ lines: [lines[1]], discountCents: 0 }), 0, "nothing to cover on a downloads-only order");
});
test("credits: expiry and balance", () => {
  const day = 86400000;
  assert.equal(creditUsable({ active: true, balanceCents: 500, expiresAt: null }), "");
  assert.match(creditUsable({ active: true, balanceCents: 500, expiresAt: new Date(Date.now() - day) }), /expired/);
  assert.match(creditUsable({ active: false, balanceCents: 500 }), /no longer active/);
  assert.match(creditUsable({ active: true, balanceCents: 0 }), /no balance/);
});
test("editing an order keeps the coupon and tax in proportion", () => {
  const r = retotalOrder({ oldSubtotalCents: 10000, oldDiscountCents: 1000, oldTaxCents: 720, shippingCents: 500, giftCardCents: 0, newSubtotalCents: 5000 });
  assert.deepEqual(r, { subtotalCents: 5000, discountCents: 500, taxCents: 360, giftCardCents: 0, totalCents: 5360 });
  const g = retotalOrder({ oldSubtotalCents: 10000, oldDiscountCents: 0, oldTaxCents: 0, shippingCents: 0, giftCardCents: 8000, newSubtotalCents: 5000 });
  assert.equal(g.giftCardCents, 5000, "a gift card never covers more than the new total");
  assert.equal(g.totalCents, 0);
});

// ------------------------------------------------------------------ fees
test("processor fee estimates", () => {
  assert.equal(processorFeeCents(10000, "card"), 320);
  assert.equal(processorFeeCents(10000, "paypal"), 398);
  assert.equal(processorFeeCents(10000, "offline"), 0);
  assert.equal(processorFeeCents(0, "card"), 0);
});

// ------------------------------------------------------------------ Stripe helpers
test("webhook signatures: good, tampered, wrong secret, stale", () => {
  const secret = "whsec_unit";
  const payload = JSON.stringify({ id: "evt_1", type: "checkout.session.completed" });
  const header = signStripePayload(payload, secret);
  assert.equal(verifyStripeSignature(payload, header, secret), true);
  assert.equal(verifyStripeSignature(payload + " ", header, secret), false, "payload changed");
  assert.equal(verifyStripeSignature(payload, header, "whsec_other"), false);
  assert.equal(verifyStripeSignature(payload, signStripePayload(payload, secret, Math.floor(Date.now() / 1000) - 3600), secret), false, "older than 5 minutes");
  assert.equal(verifyStripeSignature(payload, null, secret), false);
  assert.equal(verifyStripeSignature(payload, "t=abc,v1=zz", secret), false);
  assert.equal(verifyStripeSignature(payload, `${header},v1=deadbeef`, secret), true, "any matching v1 passes (secret rotation)");
});
test("form encoding matches Stripe's nested style", () => {
  const out = stripeEncode({ mode: "payment", metadata: { kind: "order", orderId: "o1" }, line_items: [{ quantity: 2, price_data: { unit_amount: 500 } }], skip: undefined }).map(decodeURIComponent);
  assert.deepEqual(out, ["mode=payment", "metadata[kind]=order", "metadata[orderId]=o1", "line_items[0][quantity]=2", "line_items[0][price_data][unit_amount]=500"]);
});
test("status label follows the key", () => {
  const keep = { k: process.env.STRIPE_SECRET_KEY, w: process.env.STRIPE_WEBHOOK_SECRET };
  delete process.env.STRIPE_SECRET_KEY;
  delete process.env.STRIPE_WEBHOOK_SECRET;
  assert.equal(stripeMode(), null);
  assert.equal(paymentsStatus().label, "Payments not connected yet");
  assert.deepEqual(paymentsStatus().missing, ["STRIPE_SECRET_KEY", "STRIPE_WEBHOOK_SECRET"]);
  process.env.STRIPE_SECRET_KEY = "sk_test_abc";
  assert.equal(paymentsStatus().label, "Connected (test mode)");
  process.env.STRIPE_SECRET_KEY = "sk_live_abc";
  assert.equal(paymentsStatus().label, "Connected (live)");
  if (keep.k) process.env.STRIPE_SECRET_KEY = keep.k;
  else delete process.env.STRIPE_SECRET_KEY;
  if (keep.w) process.env.STRIPE_WEBHOOK_SECRET = keep.w;
});
test("each payment remembers the Stripe account that took it", () => {
  assert.equal(processorTag(), "stripe");
  assert.equal(processorTag("acct_1"), "stripe:acct_1");
  assert.equal(stripeAccountOf("stripe:acct_1"), "acct_1");
  assert.equal(stripeAccountOf("stripe"), undefined);
  assert.ok(isStripeTag("stripe") && isStripeTag("stripe:acct_1") && !isStripeTag("paypal") && !isStripeTag(""));
});

// ------------------------------------------------------------------ plan billing lines
test("plan: $10 a month, yearly is 12 months, add-ons are their own line items", () => {
  assert.equal(PLAN_PRICE_CENTS, 1000);
  assert.equal(planItemUnitCents("plan", "monthly"), 1000);
  assert.equal(planItemUnitCents("plan", "annual"), 12000);
  assert.equal(planItemUnitCents("video", "monthly"), ADD_ON_PRICES.videoHour);
  assert.equal(planItemUnitCents("campaigns", "annual"), ADD_ON_PRICES.campaignBlock * 12);
  assert.deepEqual(subscriptionLines({ extraVideoHours: 0, extraCampaignBlocks: 0 }, "monthly"), [{ kind: "plan", quantity: 1, unitCents: 1000 }]);
  assert.deepEqual(subscriptionLines({ extraVideoHours: 3, extraCampaignBlocks: 2 }, "monthly"), [
    { kind: "plan", quantity: 1, unitCents: 1000 },
    { kind: "video", quantity: 3, unitCents: 500 },
    { kind: "campaigns", quantity: 2, unitCents: 1000 },
  ]);
});
