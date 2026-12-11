/// <reference types="node" />
// The studio API client against a fake fetch, with answers shaped like the
// server's /api/v1 routes (docs/api-v1.md section 3).
// Run: node --import tsx --test tests/studio-api.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { ApiError, createClient } from "../src/api/http";
import { createStudioApi, payToken, toDayRange, ymdLocal } from "../src/api/studio";

const BASE = "https://pixora.test";
type Call = { url: string; init: RequestInit };
type Answer = { status?: number; body?: unknown };

function fake(answers: Answer[] | ((url: string, init: RequestInit) => Answer)) {
  const calls: Call[] = [];
  let i = 0;
  const fetcher = async (url: string, init: RequestInit = {}) => {
    calls.push({ url, init });
    const a = typeof answers === "function" ? answers(url, init) : answers[Math.min(i++, answers.length - 1)];
    return new Response(a.body === undefined ? "" : JSON.stringify(a.body), { status: a.status ?? 200 });
  };
  return { calls, fetcher };
}

function make(answers: Answer[] | ((url: string, init: RequestInit) => Answer), token: string | null = "pxa_saved") {
  const f = fake(answers);
  const store = { token, signedOut: 0 };
  const api = createStudioApi(createClient(BASE, f.fetcher), {
    deviceName: "Test iPhone",
    getToken: () => store.token,
    setToken: (t) => {
      store.token = t;
    },
    onSignedOut: () => {
      store.signedOut++;
    },
  });
  return { api, calls: f.calls, store };
}

const hdr = (c: Call) => (c.init.headers ?? {}) as Record<string, string>;
const body = (c: Call) => JSON.parse(String(c.init.body));
const path = (c: Call) => new URL(c.url).pathname;
const query = (c: Call) => Object.fromEntries(new URL(c.url).searchParams);

const SIGNED_IN = { token: "pxa_new", expiresAt: "2027-03-11T00:00:00Z", role: "OWNER", roleLabel: "Owner", login: { email: "a@b.co" }, account: { id: "acc" } };

test("sign-in trades the password for a token and sends the device name", async () => {
  const { api, calls, store } = make([{ body: SIGNED_IN }], null);
  assert.deepEqual(await api.signIn(" a@b.co ", "pw"), { step: "done" });
  assert.equal(path(calls[0]), "/api/v1/auth/sign-in");
  assert.deepEqual(body(calls[0]), { email: "a@b.co", password: "pw", deviceName: "Test iPhone" });
  assert.equal(store.token, "pxa_new");
});

test("two-step sign-in asks for a code, then resends with it", async () => {
  const { api, calls, store } = make([{ status: 401, body: { error: "Enter your code.", twoFactor: true } }, { body: SIGNED_IN }], null);
  assert.deepEqual(await api.signIn("a@b.co", "pw"), { step: "code" });
  assert.equal(store.signedOut, 0, "a code request is not a sign-out");
  const r = await api.submitCode(" 123456 ");
  assert.equal(r.step, "done");
  assert.deepEqual(body(calls[1]), { email: "a@b.co", password: "pw", code: "123456", deviceName: "Test iPhone" });
  assert.equal(store.token, "pxa_new");
});

test("a code with no password waiting asks to start again", async () => {
  const { api } = make([{ body: SIGNED_IN }], null);
  const r = await api.submitCode("123456");
  assert.equal(r.step, "restart");
});

test("a wrong password throws the server's words", async () => {
  const { api, store } = make([{ status: 401, body: { error: "That email and password don't match." } }], null);
  await assert.rejects(api.signIn("a@b.co", "bad"), (e: unknown) => e instanceof ApiError && e.message === "That email and password don't match.");
  assert.equal(store.token, null);
});

test("every read carries the Bearer token", async () => {
  const { api, calls } = make([{ body: { date: "2026-12-11", bookings: [], blockedTime: [], counts: {} } }]);
  await api.today();
  assert.equal(hdr(calls[0]).Authorization, "Bearer pxa_saved");
});

test("a 401 on a read signs the app out", async () => {
  const { api, store } = make([{ status: 401, body: { error: "Please sign in." } }]);
  await assert.rejects(api.contacts());
  assert.equal(store.signedOut, 1);
});

test("isSignedIn is false with no token, and clears a token the server rejects", async () => {
  const none = make([{ body: {} }], null);
  assert.equal(await none.api.isSignedIn(), false);
  assert.equal(none.calls.length, 0);
  const stale = make([{ status: 401, body: {} }]);
  assert.equal(await stale.api.isSignedIn(), false);
  assert.equal(stale.store.token, null);
  const good = make([{ body: { bookings: [] } }]);
  assert.equal(await good.api.isSignedIn(), true);
});

test("sign-out tells the server and forgets the token", async () => {
  const { api, calls, store } = make([{ body: { ok: true } }]);
  await api.signOut();
  assert.equal(path(calls[0]), "/api/v1/auth/sign-out");
  assert.equal(hdr(calls[0]).Authorization, "Bearer pxa_saved");
  assert.equal(store.token, null);
});

test("toDayRange turns instants into inclusive studio days", () => {
  const from = new Date(2026, 11, 6, 0, 0); // Sun Dec 6, local midnight
  const to = new Date(2026, 11, 13, 0, 0); // next Sunday midnight is exclusive
  assert.deepEqual(toDayRange(from.toISOString(), to.toISOString()), { from: "2026-12-06", to: "2026-12-12" });
  assert.deepEqual(toDayRange("2026-12-01", "2026-12-31"), { from: "2026-12-01", to: "2026-12-31" });
  assert.equal(ymdLocal(new Date(2026, 0, 5)), "2026-01-05");
});

const SB = {
  id: "b1", title: "Family session", startsAt: "2026-12-12T16:00:00Z", endsAt: "2026-12-12T17:00:00Z", status: "PENDING",
  needsApproval: true, paymentStatus: "UNPAID", totalCents: 30000, paidCents: 5000, meetingLink: null, callPhone: null, where: "White Rock Lake",
  sessionType: { id: "st", name: "Mini session" }, contact: { id: "c1", name: "Ana Ruiz", email: "ana@x.co", phone: "555" }, notes: "Bring the dog",
};

test("the calendar read maps server bookings to the app's shape", async () => {
  const { api, calls } = make([{ body: { bookings: [SB], blockedTime: [] } }]);
  const r = await api.bookings({ from: "2026-12-06", to: "2026-12-12" });
  assert.equal(path(calls[0]), "/api/v1/studio/calendar");
  assert.deepEqual(query(calls[0]), { from: "2026-12-06", to: "2026-12-12" });
  assert.ok(r.ready);
  const b = r.items[0];
  assert.equal(b.clientName, "Ana Ruiz");
  assert.equal(b.sessionTypeName, "Mini session");
  assert.equal(b.location, "White Rock Lake");
  assert.equal(b.needsApproval, true);
  assert.equal(b.approvalState, "REQUESTED");
  assert.equal(b.contactId, "c1");
});

test("one booking comes with its contract, project and invoices", async () => {
  const { api, calls } = make([{ body: { booking: { ...SB, addOns: [{ name: "Prints", priceCents: 4000 }], retainerCents: 5000, discountCents: 0, contract: { id: "k", title: "Session contract", status: "SENT", signedAt: null, url: "u" }, project: { id: "p", name: "Ruiz family", stage: "BOOKED" }, invoices: [{ id: "i1", number: "1001", title: "", status: "SENT", issueDate: null, dueDate: null, currency: "usd", totalCents: 30000, balanceCents: 25000, contact: null, payUrl: "https://pixora.test/pay/tok1" }], webUrl: "w" } } }]);
  const r = await api.booking("b1");
  assert.equal(path(calls[0]), "/api/v1/studio/bookings/b1");
  assert.ok(r.ready);
  assert.equal(r.item.contract?.title, "Session contract");
  assert.equal(r.item.invoices[0].dueCents, 25000);
  assert.equal(r.item.invoices[0].token, "tok1");
  assert.equal(r.item.addOns.length, 1);
});

test("a read the server doesn't have yet says not ready instead of failing", async () => {
  const { api } = make([{ status: 404, body: "" }]);
  const r = await api.booking("b1");
  assert.equal(r.ready, false);
});

test("a booking that was deleted is a real 404 with the server's words", async () => {
  const { api } = make([{ status: 404, body: { error: "Booking not found." } }]);
  await assert.rejects(api.booking("gone"), (e: unknown) => e instanceof ApiError && e.status === 404);
});

test("requests merge bookings waiting for a yes with contact form leads", async () => {
  const { api, calls } = make((url) => {
    if (url.includes("/calendar")) return { body: { bookings: [SB, { ...SB, id: "b2", needsApproval: false }], blockedTime: [] } };
    return { body: { messages: [{ id: "m1", kind: "LEAD", name: "Leo", email: "leo@x.co", subject: "Wedding", body: "June 2027?", meta: null, read: false, createdAt: "2026-12-10T10:00:00Z" }], unread: 1, nextCursor: null } };
  });
  const r = await api.inquiries();
  assert.ok(r.ready);
  assert.equal(r.items.length, 2);
  assert.equal(r.items[0].id, "booking:b1");
  assert.equal(r.items[0].bookingId, "b1");
  assert.equal(r.items[0].startsAt, SB.startsAt);
  assert.equal(r.items[1].kind, "LEAD");
  assert.equal(r.items[1].unread, true);
  const inbox = calls.find((c) => c.url.includes("/inbox"))!;
  assert.equal(query(inbox).kind, "LEAD");
});

const INV = { id: "i1", number: "1001", title: "Family session", status: "SENT", issueDate: "2026-12-01", dueDate: "2026-12-20", currency: "usd", totalCents: 30000, balanceCents: 25000, contact: { id: "c1", name: "Ana Ruiz", email: "ana@x.co" }, payUrl: "https://pixora.test/pay/tok%201" };

test("unpaid invoices keep drafts, sent, part paid and overdue ones", async () => {
  const rows = ["DRAFT", "SENT", "PARTIAL", "OVERDUE", "PAID", "CANCELLED"].map((status, n) => ({ ...INV, id: `i${n}`, status }));
  const { api, calls } = make([{ body: { invoices: rows, nextCursor: "c2" } }]);
  const r = await api.invoices({ status: "unpaid" });
  assert.equal(query(calls[0]).status, "ALL");
  assert.ok(r.ready);
  assert.deepEqual(r.items.map((i) => i.status), ["DRAFT", "SENT", "PARTIAL", "OVERDUE"]);
  assert.equal(r.nextCursor, "c2");
  assert.equal(r.items[0].dueCents, 25000);
  assert.equal(r.items[0].clientName, "Ana Ruiz");
});

test("one invoice has its lines, schedule and the payment methods", async () => {
  const detail = { ...INV, subtotalCents: 30000, discountCents: 0, taxCents: 0, tipCents: 0, items: [{ description: "Session", qty: 1, unitCents: 30000 }], payments: [{ id: "p1", label: "Retainer", dueDate: "2026-12-01", amountCents: 5000, paidAt: "2026-12-01", method: "card" }, { id: "p2", label: "Balance", dueDate: "2026-12-20", amountCents: 25000, paidAt: null, method: "" }], notes: "", booking: { id: "b1", title: "Family session", startsAt: SB.startsAt }, webUrl: "w", canRecordPayment: true, paymentMethods: [{ id: "cash", label: "Cash" }, { id: "venmo", label: "Venmo" }] };
  const { api } = make([{ body: { invoice: detail } }]);
  const r = await api.invoice("i1");
  assert.ok(r.ready);
  assert.equal(r.item.items[0].unitCents, 30000);
  assert.equal(r.item.payments.length, 2);
  assert.equal(r.item.bookingId, "b1");
  assert.deepEqual(r.item.paymentMethods.map((m) => m.id), ["cash"], "methods the app doesn't know are left out");
  assert.equal(r.item.token, "tok 1");
});

test("recording a payment sends the method and the instalment", async () => {
  const { api, calls } = make([{ body: { ok: true, invoice: { ...INV, status: "PAID", balanceCents: 0, items: [], payments: [] } } }]);
  const r = await api.recordPayment("i1", "check", "p2");
  assert.equal(path(calls[0]), "/api/v1/studio/invoices/i1/payments");
  assert.equal(calls[0].init.method, "POST");
  assert.deepEqual(body(calls[0]), { method: "check", installmentId: "p2" });
  assert.equal(r.status, "PAID");
  assert.equal(r.dueCents, 0);
});

test("recording a payment on a paid invoice shows the server's reason", async () => {
  const { api } = make([{ status: 409, body: { error: "Nothing is owed on this invoice." } }]);
  await assert.rejects(api.recordPayment("i1", "cash"), (e: unknown) => e instanceof ApiError && e.status === 409 && /Nothing is owed/.test(e.message));
});

const MSG = { id: "m9", kind: "EMAIL", name: "Ana Ruiz", email: "ana@x.co", subject: "Our photos", body: "Hi!\n\nWhen  are they ready?", meta: null, read: false, createdAt: "2026-12-10T10:00:00Z" };

test("the inbox maps messages to rows and keeps the unread count", async () => {
  const { api, calls } = make([{ body: { messages: [MSG], unread: 3, nextCursor: null } }]);
  const r = await api.inbox({ filter: "unread" });
  assert.equal(query(calls[0]).filter, "unread");
  assert.ok(r.ready);
  assert.equal(r.unread, 3);
  assert.equal(r.items[0].preview, "Hi! When are they ready?");
  assert.equal(r.items[0].unread, true);
});

test("opening an unread message marks it read", async () => {
  const { api, calls } = make([{ body: { ok: true } }]);
  const row = { id: "m9", contactName: "Ana Ruiz", subject: "Our photos", preview: "", unread: true, updatedAt: MSG.createdAt, body: "Hi" };
  const r = await api.thread("m9", row);
  assert.equal(path(calls[0]), "/api/studio/messages/m9");
  assert.equal(calls[0].init.method, "PATCH");
  assert.deepEqual(body(calls[0]), { read: true });
  assert.ok(r.ready);
  assert.equal(r.item.thread?.unread, false);
  assert.equal(r.item.messages[0].body, "Hi");
});

test("a message opened from an alert is found in the inbox", async () => {
  const { api, calls } = make((url, init) => (init.method === "PATCH" ? { body: { ok: true } } : { body: { messages: [MSG], unread: 1, nextCursor: null } }));
  const r = await api.thread("m9");
  assert.ok(r.ready);
  assert.equal(r.item.thread?.subject, "Our photos");
  assert.ok(calls.some((c) => c.init.method === "PATCH"));
});

test("projects never claim to know their notes", async () => {
  const { api } = make([{ body: { stages: [{ key: "BOOKED", label: "Booked", color: "#111", count: 1 }], projects: [{ id: "p1", name: "Ruiz family", stage: "BOOKED", order: 0, type: null, contact: { id: "c1", name: "Ana Ruiz", email: "a" }, booking: null, archived: false, updatedAt: "x" }] } }]);
  const r = await api.project("p1");
  assert.ok(r.ready);
  assert.equal(r.item.name, "Ruiz family");
  assert.equal(r.item.notes, undefined);
});

test("one contact brings their bookings, invoices and paperwork", async () => {
  const { api } = make([{ body: { contact: { id: "c1", name: "Ana Ruiz", email: "ana@x.co", phone: null, company: null, state: "CLIENT", tags: ["vip"], address: null, source: null, webUrl: "w", notes: [{ id: "n1", body: "Likes mornings", createdAt: "x" }], bookings: [SB], invoices: [INV], projects: [], contracts: [{ id: "k", title: "Contract", status: "SIGNED", url: "u" }], quotes: [], questionnaires: [{ id: "q", status: "SENT", url: "u2" }] } } }]);
  const r = await api.contact("c1");
  assert.ok(r.ready);
  assert.equal(r.item.bookings?.[0].clientName, "Ana Ruiz");
  assert.equal(r.item.invoices?.[0].dueCents, 25000);
  assert.equal(r.item.bookingCount, 1);
  assert.deepEqual(r.item.tags, ["vip"]);
});

test("payToken reads the token from a pay page address", () => {
  assert.equal(payToken("https://pixelset.onrender.com/pay/abc123"), "abc123");
  assert.equal(payToken("/pay/a%2Fb?x=1"), "a/b");
  assert.equal(payToken(""), "");
});

test("Tap to Pay: no card company connected reads as not connected", async () => {
  const { api } = make([{ status: 409, body: { error: "Connect Stripe in Settings, Payments first." } }]);
  const r = await api.terminalStatus();
  assert.deepEqual(r, { connected: false, message: "Connect Stripe in Settings, Payments first." });
});

test("Tap to Pay: the connection token needs a secret", async () => {
  const ok = make([{ body: { secret: "pst_test_1", location: "tml_1", mode: "test" } }]);
  assert.deepEqual(await ok.api.terminalConnectionToken(), { secret: "pst_test_1", location: "tml_1", mode: "test" });
  const empty = make([{ body: {} }]);
  await assert.rejects(empty.api.terminalConnectionToken());
});
