// The five Pixieset-complaint fixes (Dec 11 2026). No database needed.
// Run: node --import tsx --test tests/unit-complaints.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { computeOrderPayout } from "../src/lib/store-pricing";
import { DEFAULT_FREE_PLAN_COMMISSION_PCT, freePlanCommissionPct, PUBLIC_PLANS } from "../src/lib/pricing";
import { GALLERY_LIMITS } from "../src/lib/plans";
import { dueSalesSteps, salesStepDueDates, unsubscribeSig, checkUnsubscribeSig, salesSchedule } from "../src/lib/sales-emails";
import { DEFAULT_TEMPLATES, GALLERY_EMAIL_TEMPLATE_ROWS } from "../src/lib/emails";
import { howToFor, supportEmailAddress } from "../src/lib/page-howto";
import { HELP_GUIDES } from "../src/lib/help-guides";
import { approxInCurrency } from "../src/lib/fx";

const DAY = 24 * 3600 * 1000;
const read = (p: string) => readFileSync(p, "utf8");

// ---------------------------------------------------------------- fix 3
test("fix 3: the free-plan fee is a setting, 5% by default, 0 to 30", () => {
  assert.equal(DEFAULT_FREE_PLAN_COMMISSION_PCT, 5);
  assert.equal(freePlanCommissionPct(undefined), 5);
  assert.equal(freePlanCommissionPct(""), 5);
  assert.equal(freePlanCommissionPct("abc"), 5);
  assert.equal(freePlanCommissionPct("3"), 3);
  assert.equal(freePlanCommissionPct("0"), 0);
  assert.equal(freePlanCommissionPct("99"), 30);
  assert.equal(freePlanCommissionPct("-4"), 0);
  assert.equal(GALLERY_LIMITS.free.commissionPct, freePlanCommissionPct());
  assert.equal(GALLERY_LIMITS.pro.commissionPct, 0);
  const free = PUBLIC_PLANS.find((p) => p.id === "free")!;
  assert.ok(free.features.some((f) => f.includes(`${freePlanCommissionPct()}% Pixora fee`) && f.includes("none on free or coupon-free")));
  assert.ok(!free.features.some((f) => f.includes("15%")));
});

test("fix 3: no fee on free items or items a coupon made free", () => {
  const base = { lines: [{ qty: 1, labCostCents: 0, isDigital: true }], shippingCents: 0, taxCents: 0, paymentMethod: "offline", commissionPct: 5 };
  // A free download: nothing to charge a fee on.
  assert.equal(computeOrderPayout({ ...base, subtotalCents: 0, discountCents: 0, chargedCents: 0 }).commissionCents, 0);
  // A $40 print made free by a coupon.
  assert.equal(computeOrderPayout({ ...base, subtotalCents: 4000, discountCents: 4000, chargedCents: 0 }).commissionCents, 0);
  // A $100 order with $30 off: the fee is on the $70 actually paid.
  assert.equal(computeOrderPayout({ ...base, subtotalCents: 10000, discountCents: 3000, chargedCents: 7000 }).commissionCents, 350);
  // Shipping and tax never carry the fee.
  assert.equal(computeOrderPayout({ ...base, subtotalCents: 10000, discountCents: 0, shippingCents: 1500, taxCents: 800, chargedCents: 12300 }).commissionCents, 500);
});

// ---------------------------------------------------------------- fix 4
test("fix 4: phones get one big Save to Photos button in the gallery viewer", () => {
  const src = read("src/app/g/[slug]/gallery-view.tsx");
  assert.match(src, /data-testid="lightbox-save-phone"/);
  assert.match(src, /min-h-\[52px\]/, "the button is bigger than the 44px tap minimum");
  assert.match(src, /async function quickSave\(/);
  assert.match(src, /navigator\.share\(\{ files: \[file\]/, "it hands the photo to the share sheet, where Save Image puts it in Photos");
  assert.match(src, /device !== "desktop" &&\s*\n\s*data\.downloadEnabled/, "phones only, and only when downloads are allowed");
  const i18n = read("src/lib/gallery-i18n.ts");
  assert.equal((i18n.match(/savingToPhone:/g) || []).length, (i18n.match(/saveToPhotos:/g) || []).length, "every gallery language has the busy label");
});

// ---------------------------------------------------------------- fix 1
test("fix 1: sales emails go 3 and 10 days after publishing, and before the gallery closes", () => {
  const pub = new Date("2026-12-01T12:00:00Z");
  const [a, b, c] = salesStepDueDates({ publishedAt: pub, expiresAt: new Date("2027-01-01T12:00:00Z"), storeOn: true });
  assert.equal(a!.toISOString(), "2026-12-04T12:00:00.000Z");
  assert.equal(b!.toISOString(), "2026-12-11T12:00:00.000Z");
  assert.equal(c!.toISOString(), "2026-12-27T12:00:00.000Z");
  // No store: no print offer. No expiry: last chance after 25 days.
  const [, b2, c2] = salesStepDueDates({ publishedAt: pub, expiresAt: null, storeOn: false });
  assert.equal(b2, null);
  assert.equal(c2!.toISOString(), "2026-12-26T12:00:00.000Z");
});

test("fix 1: each step goes once, old steps are never sent late, expired galleries get none", () => {
  const pub = new Date("2026-12-01T12:00:00Z");
  const opts = { publishedAt: pub, expiresAt: null, storeOn: true, sent: "" };
  assert.deepEqual(dueSalesSteps({ ...opts, now: new Date(pub.getTime() + 2 * DAY) }), { send: [], skip: [] });
  assert.deepEqual(dueSalesSteps({ ...opts, now: new Date(pub.getTime() + 3 * DAY + 60000) }), { send: [1], skip: [] });
  assert.deepEqual(dueSalesSteps({ ...opts, sent: "1", now: new Date(pub.getTime() + 4 * DAY) }), { send: [], skip: [] });
  // Two steps due at once: only the later one goes.
  assert.deepEqual(dueSalesSteps({ ...opts, now: new Date(pub.getTime() + 10 * DAY + 60000) }), { send: [2], skip: [1] });
  // Switching it on for an old gallery does not send a flood.
  assert.deepEqual(dueSalesSteps({ ...opts, now: new Date(pub.getTime() + 40 * DAY) }), { send: [], skip: [1, 2, 3] });
  // Expired gallery: nothing.
  assert.deepEqual(dueSalesSteps({ ...opts, expiresAt: new Date(pub.getTime() + 5 * DAY), now: new Date(pub.getTime() + 6 * DAY) }), { send: [], skip: [] });
});

test("fix 1: the unsubscribe link is signed per photographer and address", () => {
  const sig = unsubscribeSig("user_1", "Ann@Example.com");
  assert.match(sig, /^[0-9a-f]{32}$/);
  assert.ok(checkUnsubscribeSig("user_1", "ann@example.com", sig));
  assert.ok(!checkUnsubscribeSig("user_2", "ann@example.com", sig));
  assert.ok(!checkUnsubscribeSig("user_1", "bob@example.com", sig));
  assert.ok(!checkUnsubscribeSig("user_1", "ann@example.com", "x".repeat(32)));
  assert.match(read("src/app/unsubscribe/page.tsx"), /checkUnsubscribeSig\(searchParams\.u, e, searchParams\.s\)/);
});

test("fix 1: on by default, editable wording, and wired to the cron and dashboard", () => {
  assert.match(read("prisma/schema.prisma"), /salesEmails\s+Boolean\s+@default\(true\)/);
  for (const k of ["GALLERY_SALES_1", "GALLERY_SALES_2", "GALLERY_SALES_3"]) {
    const t = DEFAULT_TEMPLATES.find((x) => x.key === k);
    assert.ok(t && t.subject && t.body.includes("{{business_name}}"), k);
    assert.ok(GALLERY_EMAIL_TEMPLATE_ROWS.some((r) => r.key === k), `${k} is in Settings, Email Templates`);
    assert.ok(!/pixieset/i.test(t!.subject + t!.body));
  }
  assert.match(read("src/app/api/cron/gallery/route.ts"), /processSalesEmails/);
  assert.match(read("src/app/(dashboard)/collections/page.tsx"), /processSalesEmails\(user\.id\)/);
  assert.match(read("src/app/api/collections/[id]/route.ts"), /"salesEmails"\]/);
  const sched = salesSchedule({ publishedAt: null, expiresAt: null, storeOn: false, sent: "" });
  assert.equal(sched.length, 3);
  assert.equal(sched[1].applies, false, "no print offer without a store");
});

// ---------------------------------------------------------------- fix 2
test("fix 2: every dashboard screen gets a short how-to", () => {
  const pages = [
    "/dashboard", "/collections", "/collections/abc123", "/collections/abc123/settings", "/collections/abc123/activities",
    "/collections/tools/qr-match", "/collections/marketing/contacts", "/collections/storage", "/collections/trash",
    "/store", "/store/orders", "/store/orders/o1", "/store/price-sheets/p1", "/store/coupons", "/store/settings",
    "/studio", "/studio/invoices", "/studio/invoices/settings", "/studio/contracts/c1", "/studio/calendar", "/studio/inbox",
    "/studio/automations", "/studio/campaigns", "/website", "/website/pages/p1", "/website/design", "/settings", "/settings/plan",
    "/settings/team", "/settings/profile", "/settings/security", "/editor", "/mobile-app", "/reports", "/help", "/something-new",
  ];
  const ids = new Set(HELP_GUIDES.map((g) => g.id));
  for (const p of pages) {
    const h = howToFor(p);
    assert.ok(h.title && h.steps.length >= 1 && h.steps.length <= 3, p);
    for (const s of h.steps) assert.ok(s.length < 160, `${p}: steps stay short`);
    if (h.guide) assert.ok(ids.has(h.guide), `${p}: guide ${h.guide} exists`);
    assert.ok(!/pixieset/i.test(h.title + h.steps.join(" ")));
  }
  assert.equal(howToFor("/collections/abc123/settings").title, "Collection settings");
  assert.equal(howToFor("/collections/abc123").title, "Your collection");
  assert.equal(howToFor("/studio/invoices/settings").title, "Invoice settings");
});

test("fix 2: support promises a same-day reply from a person and copies the support address", () => {
  const prev = { a: process.env.SUPPORT_EMAIL, b: process.env.SUPPORT_INBOX_EMAILS };
  try {
    delete process.env.SUPPORT_EMAIL;
    process.env.SUPPORT_INBOX_EMAILS = "owner@example.com, two@example.com";
    assert.equal(supportEmailAddress(), "owner@example.com");
    process.env.SUPPORT_EMAIL = "help@example.com";
    assert.equal(supportEmailAddress(), "help@example.com");
  } finally {
    if (prev.a === undefined) delete process.env.SUPPORT_EMAIL;
    else process.env.SUPPORT_EMAIL = prev.a;
    if (prev.b === undefined) delete process.env.SUPPORT_INBOX_EMAILS;
    else process.env.SUPPORT_INBOX_EMAILS = prev.b;
  }
  const bubble = read("src/components/support-bubble.tsx");
  assert.match(bubble, /A real person reads every message and replies the same day/);
  assert.match(bubble, /data-testid="page-howto"/);
  assert.match(read("src/app/api/support/route.ts"), /supportEmailAddress\(\)/);
});

// ---------------------------------------------------------------- fix 5
test("fix 5: one currency sets invoices and the store, and plan prices show in it", () => {
  const route = read("src/app/api/account/currency/route.ts");
  assert.match(route, /invoiceCurrency: currency/);
  assert.match(route, /storeProfile\.updateMany\(\{ where: \{ userId: user\.id \}, data: \{ currency \} \}\)/);
  assert.match(route, /permissionError\("settings"\)/);
  assert.equal(approxInCurrency(1000, "USD", { EUR: 0.9 }), null);
  assert.equal(approxInCurrency(1000, "EUR", null), null);
  assert.equal(approxInCurrency(1000, "EUR", { EUR: 0.93 }), "about €9.30");
  assert.equal(approxInCurrency(1200, "CAD", { CAD: 1.4 }), "about CA$16.80");
  assert.equal(approxInCurrency(1000, "GBP", { EUR: 0.9 }), null, "no rate, no guess");
  assert.match(read("src/app/(dashboard)/settings/plan/page.tsx"), /Billing is in US dollars/);
  assert.match(read("src/lib/studio-api.ts"), /currency,\n\s+totalCents/);
});
