// Fast checks of the money, booking and security helpers. No database needed.
// Run: npm test
import { test } from "node:test";
import assert from "node:assert/strict";
import { slugify, zonedTimeToUtc } from "../src/lib/utils";
import { bookingCouponDiscount } from "../src/lib/booking-coupons";
import { computeOrderPayout } from "../src/lib/store-pricing";
import { ipMatches, isValidIpEntry } from "../src/lib/ip-guard";
import { isBlockedIp, parseExternalUrl } from "../src/lib/safe-fetch";
import { hashPassword, verifyPassword } from "../src/lib/auth";

test("slugify makes clean gallery addresses", () => {
  assert.equal(slugify("Emma & James' Wedding!"), "emma-james-wedding");
  assert.equal(slugify("   "), "collection");
  assert.ok(slugify("x".repeat(200)).length <= 60);
});

test("booking times convert from the photographer's time zone", () => {
  // 10:00 in Chicago during winter (UTC-6) is 16:00 UTC.
  assert.equal(zonedTimeToUtc("2027-01-15", "10:00", "America/Chicago").toISOString(), "2027-01-15T16:00:00.000Z");
  // Summer time (UTC-5).
  assert.equal(zonedTimeToUtc("2027-07-15", "10:00", "America/Chicago").toISOString(), "2027-07-15T15:00:00.000Z");
});

test("booking coupons never discount more than the price", () => {
  assert.equal(bookingCouponDiscount("PERCENT", 25, 20000), 5000);
  assert.equal(bookingCouponDiscount("FIXED", 5000, 3000), 3000);
  assert.equal(bookingCouponDiscount("PERCENT", 150, 1000), 1000);
  assert.equal(bookingCouponDiscount("FIXED", 500, 0), 0);
  assert.equal(bookingCouponDiscount("UNKNOWN", 500, 1000), 0);
});

test("store payouts subtract lab cost, card fee and commission, never below zero", () => {
  const p = computeOrderPayout({
    lines: [{ labCostCents: 400, qty: 2, isDigital: false }, { labCostCents: 999, qty: 1, isDigital: true }] as never,
    subtotalCents: 5000,
    discountCents: 0,
    shippingCents: 0,
    taxCents: 0,
    chargedCents: 5000,
    paymentMethod: "offline",
    commissionPct: 15,
  });
  assert.equal(p.labCostCents, 800, "digital items have no lab cost");
  assert.equal(p.commissionCents, 750);
  assert.equal(p.payoutCents, 5000 - 800 - p.feeCents - 750);
  const tiny = computeOrderPayout({
    lines: [{ labCostCents: 10_000, qty: 1, isDigital: false }] as never,
    subtotalCents: 100, discountCents: 0, shippingCents: 0, taxCents: 0, chargedCents: 100, paymentMethod: "offline", commissionPct: 0,
  });
  assert.equal(tiny.payoutCents, 0);
});

test("sign-in IP allowlist matches single addresses and ranges", () => {
  assert.equal(ipMatches([], "8.8.8.8"), true, "empty list allows everyone");
  assert.equal(ipMatches(["10.0.0.0/8"], "10.20.30.40"), true);
  assert.equal(ipMatches(["10.0.0.0/8"], "11.0.0.1"), false);
  assert.equal(ipMatches(["203.0.113.7"], "203.0.113.7"), true);
  assert.equal(isValidIpEntry("300.1.1.1"), false);
});

test("external photo links cannot reach private networks", () => {
  for (const ip of ["127.0.0.1", "10.0.0.5", "192.168.1.1", "169.254.169.254", "::1"]) {
    assert.equal(isBlockedIp(ip), true, ip);
  }
  assert.equal(isBlockedIp("8.8.8.8"), false);
  assert.equal(parseExternalUrl("file:///etc/passwd"), null);
  assert.equal(parseExternalUrl("javascript:alert(1)"), null);
  assert.ok(parseExternalUrl("https://example.com/photo.jpg"));
});

test("passwords are salted and checked correctly", () => {
  const a = hashPassword("correct horse");
  const b = hashPassword("correct horse");
  assert.notEqual(a, b, "same password gives different hashes");
  assert.equal(verifyPassword("correct horse", a), true);
  assert.equal(verifyPassword("wrong", a), false);
  assert.equal(verifyPassword("anything", "garbage"), false);
});

test("Pixora has one paid plan at $10 a month", async () => {
  const { planSetPriceCents, PAID_TIERS } = await import("../src/lib/plans");
  const free = { gallery: "free", website: "free", studio: "free" } as const;
  assert.equal(planSetPriceCents(free, "monthly"), 0);
  assert.equal(planSetPriceCents(PAID_TIERS, "monthly"), 1000);
  assert.equal(planSetPriceCents(PAID_TIERS, "annual"), 12000);
  assert.equal(planSetPriceCents({ ...free, website: "plus" }, "monthly"), 1000, "any paid tier is the one plan");
});
