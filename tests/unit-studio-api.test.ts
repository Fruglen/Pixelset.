// Studio Manager phone app API (D06-D11): token format, device labels, day
// bounds in the studio's time zone, and invoice balances. No database needed.
// Run: node --import tsx --test tests/unit-studio-api.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import { APP_TOKEN_RE } from "../src/lib/auth";
import { appDeviceLabel, newAppToken } from "../src/lib/app-session";
import { dayRange, daysBetween, invoiceMoney, OFFLINE_METHODS, todayIn, type InvoiceLike } from "../src/lib/studio-api";

test("D06 app tokens look right and only the bearer form is accepted", () => {
  const t = newAppToken();
  assert.match(t, /^pxa_[0-9a-f]{64}$/);
  assert.notEqual(t, newAppToken());
  assert.equal(`Bearer ${t}`.match(APP_TOKEN_RE)?.[1], t);
  assert.equal(`bearer ${t}`.match(APP_TOKEN_RE)?.[1], t);
  assert.equal(t.match(APP_TOKEN_RE), null); // no "Bearer"
  assert.equal(`Bearer pxs_${"a".repeat(64)}`.match(APP_TOKEN_RE), null); // the old API token is not a session
  assert.equal(`Bearer ${t}x`.match(APP_TOKEN_RE), null);
});

test("D06 the app session's device name in Settings > Security", () => {
  assert.equal(appDeviceLabel("Jane's iPhone", ""), "Pixora app on Jane's iPhone");
  assert.equal(appDeviceLabel("<script>Pixel</script>", ""), "Pixora app on scriptPixel/script");
  assert.equal(appDeviceLabel("", "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Version/18.0 Mobile/15E148 Safari/604.1"), "Pixora app on iPhone");
  assert.equal(appDeviceLabel("", ""), "Pixora app");
  assert.ok(appDeviceLabel("x".repeat(200), "").length <= "Pixora app on ".length + 40);
});

test("D06/D07 days are counted on the studio's clock, not the server's", () => {
  // Chicago in December is UTC-6.
  const { start, end } = dayRange("2026-12-11", "2026-12-11", "America/Chicago");
  assert.equal(start.toISOString(), "2026-12-11T06:00:00.000Z");
  assert.equal(end.toISOString(), "2026-12-12T06:00:00.000Z");
  // A range across the March clock change still ends at local midnight.
  const spring = dayRange("2027-03-13", "2027-03-14", "America/Chicago");
  assert.equal(spring.start.toISOString(), "2027-03-13T06:00:00.000Z");
  assert.equal(spring.end.toISOString(), "2027-03-15T05:00:00.000Z");
  assert.equal(daysBetween("2026-12-01", "2026-12-31"), 31);
  assert.equal(daysBetween("2026-12-02", "2026-12-01"), 0);
  // 11:30 PM in Chicago on Dec 10 is already Dec 11 in UTC.
  assert.equal(todayIn("America/Chicago", new Date("2026-12-11T05:30:00Z")), "2026-12-10");
  assert.equal(todayIn("Not/AZone", new Date("2026-12-11T05:30:00Z")), "2026-12-11");
});

test("D08 balances: instalments, a plain invoice, drafts and cancelled ones", () => {
  const base: InvoiceLike = {
    id: "i1", number: "1001", title: "", status: "SENT", issueDate: new Date("2026-12-01"), dueDate: null,
    items: JSON.stringify([{ description: "Session", qty: 1, unitCents: 50000 }]),
    taxRate: 0, discountType: "NONE", discountValue: 0, tipCents: 0, token: "tok", paidAt: null, installments: [],
  };
  assert.equal(invoiceMoney(base).balanceCents, 50000);
  assert.equal(invoiceMoney({ ...base, status: "DRAFT" }).balanceCents, 0);
  assert.equal(invoiceMoney({ ...base, status: "CANCELLED" }).balanceCents, 0);
  const split = {
    ...base,
    installments: [
      { id: "a", label: "Retainer", dueDate: new Date("2026-12-01"), amountCents: 20000, paidAt: new Date("2026-12-02"), paymentMethod: "cash", order: 0 },
      { id: "b", label: "Balance", dueDate: new Date("2027-12-01"), amountCents: 30000, paidAt: null, paymentMethod: "", order: 1 },
    ],
  };
  const m = invoiceMoney(split);
  assert.equal(m.status, "PARTIAL");
  assert.equal(m.balanceCents, 30000);
  assert.deepEqual([...OFFLINE_METHODS], ["cash", "check", "bank_transfer", "other"]);
});

test("D06-D11 every phone route checks the sign-in and team role", () => {
  const routes = [
    "today", "calendar", "bookings/[id]", "invoices", "invoices/[id]", "invoices/[id]/payments",
    "documents", "inbox", "contacts", "contacts/[id]", "projects",
  ];
  for (const r of routes) {
    const path = `src/app/api/v1/studio/${r}/route.ts`;
    assert.ok(existsSync(path), path);
    const src = readFileSync(path, "utf8");
    assert.match(src, /studioApiContext\(\)/, `${r} signs in`);
    assert.match(src, /apiUnauthorized\(\)/, `${r} answers 401`);
    assert.match(src, /userId: (ctx\.)?user\.id|userId = ctx\.user\.id|getStages\(ctx\.user\.id\)/, `${r} stays inside the studio`);
  }
  // Recording money needs the payments permission.
  assert.match(readFileSync("src/app/api/v1/studio/invoices/[id]/payments/route.ts", "utf8"), /roleHas\(ctx\.role, "payments"\)/);
  // The docs list every route the app uses.
  const docs = readFileSync("docs/api-v1.md", "utf8");
  for (const r of ["/api/v1/auth/sign-in", "/api/v1/auth/sign-out", ...routes.map((r) => `/api/v1/studio/${r.replace("[id]", "{id}")}`)]) {
    assert.ok(docs.includes(r), `docs mention ${r}`);
  }
});
