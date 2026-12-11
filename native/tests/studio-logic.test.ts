/// <reference types="node" />
// Pure studio-app rules: where alerts open, the Home "needs you" list, forms,
// recording payments by hand, push keys and Tap to Pay amounts.
// Run: node --import tsx --test tests/studio-logic.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  appendNote, buildNeedsYou, cashNote, checkNewBooking, hrefFromNotification, hrefToRoute, invoiceMatches, invoiceState,
  notesList, paidByLabel, parseTimeInput, paymentToRecord, pushRegisterBody, timeLabel, upNext, weekDays,
} from "../src/studio/logic";
import { amountChanged, checkCharge, maxTipCents, MIN_CARD_CENTS, tipChoices } from "../src/studio/tap-to-pay/amounts";
import type { Invoice } from "../src/api/studio";

const inv = (o: Partial<Invoice> = {}): Invoice => ({ id: "i1", number: "1001", clientName: "Ana", totalCents: 30000, dueCents: 30000, status: "SENT", dueDate: null, token: "t", ...o });

test("alerts open the right screen", () => {
  assert.deepEqual(hrefToRoute("https://pixelset.onrender.com/studio/invoices/abc?x=1"), { name: "InvoiceDetail", params: { id: "abc" } });
  assert.deepEqual(hrefToRoute("/studio/calendar"), { name: "Tabs", params: { screen: "Bookings" } });
  assert.deepEqual(hrefToRoute("/studio/inbox/"), { name: "Tabs", params: { screen: "Inbox" } });
  assert.deepEqual(hrefToRoute("/studio/contracts/k1"), { name: "DocumentDetail", params: { kind: "contract", id: "k1" } });
  assert.deepEqual(hrefToRoute("/studio/projects/p1"), { name: "ProjectDetail", params: { id: "p1" } });
  assert.deepEqual(hrefToRoute("/studio/contacts"), { name: "Contacts" });
  assert.equal(hrefToRoute("/somewhere/else"), null);
  assert.equal(hrefToRoute(null), null);
});

test("an alert's link is found wherever the phone puts it", () => {
  assert.equal(hrefFromNotification({ request: { content: { data: { href: "/studio/inbox" } } } }), "/studio/inbox");
  assert.equal(hrefFromNotification({ request: { content: { data: { body: { href: "/a" } } } } }), "/a");
  assert.equal(hrefFromNotification({ request: { content: { data: {} }, trigger: { payload: { href: "/b" } } } }), "/b");
  assert.equal(hrefFromNotification({ request: { content: { data: null }, trigger: { remoteMessage: { data: { href: "/c" } } } } }), "/c");
  assert.equal(hrefFromNotification(null), null);
});

test("invoice states, including overdue by date", () => {
  const now = new Date(2026, 11, 11);
  assert.equal(invoiceState(inv({ status: "PAID" }), now), "paid");
  assert.equal(invoiceState(inv({ status: "DRAFT" }), now), "draft");
  assert.equal(invoiceState(inv({ status: "OVERDUE" }), now), "overdue");
  assert.equal(invoiceState(inv({ status: "PARTIAL" }), now), "sent");
  assert.equal(invoiceState(inv({ dueDate: "2026-12-01T00:00:00" }), now), "overdue");
  assert.equal(invoiceState(inv({ dueDate: "2026-12-01T00:00:00", dueCents: 0 }), now), "sent");
  assert.equal(invoiceMatches(inv({ status: "PAID" }), "unpaid", now), false);
  assert.equal(invoiceMatches(inv({ status: "DRAFT" }), "unpaid", now), true);
});

test("needs you: requests, then overdue invoices, then unread alerts", () => {
  const now = new Date(2026, 11, 11);
  const items = buildNeedsYou({
    now,
    inquiries: [{ id: "booking:b1", kind: "BOOKING", name: "Ana", email: "", message: "Mini", createdAt: "x", bookingId: "b1" }, { id: "m1", kind: "LEAD", name: "Leo", email: "", message: "", createdAt: "x" }],
    invoices: [inv({ status: "OVERDUE", dueDate: "2026-12-01" }), inv({ id: "i2" })],
    notifications: [{ id: "n1", kind: "x", title: "Contract signed", body: "Ana signed", href: "/studio/contracts/k", read: false, createdAt: "x" }, { id: "n2", kind: "x", title: "Old", body: "", href: "", read: true, createdAt: "x" }],
  });
  assert.deepEqual(items.map((i) => i.title), ["Booking request from Ana", "New inquiry from Leo", "Invoice 1001 is overdue", "Contract signed"]);
  assert.equal(items[3].notificationId, "n1");
  assert.equal(buildNeedsYou({ inquiries: null, invoices: null, notifications: null }).length, 0);
});

test("recording a payment by hand settles the chosen or next open instalment", () => {
  const payments = [
    { id: "p1", label: "Retainer", dueDate: "2026-12-01", amountCents: 5000, paidAt: "2026-12-01", method: "card" },
    { id: "p2", label: "Second", dueDate: "2026-12-10", amountCents: 10000, paidAt: null, method: "" },
    { id: "p3", label: "Final", dueDate: "2026-12-20", amountCents: 15000, paidAt: null, method: "" },
  ];
  assert.deepEqual(paymentToRecord({ payments, dueCents: 25000 }), { label: "Second", cents: 10000, installmentId: "p2" });
  assert.deepEqual(paymentToRecord({ payments, dueCents: 25000 }, "p3"), { label: "Final", cents: 15000, installmentId: "p3" });
  assert.deepEqual(paymentToRecord({ payments, dueCents: 25000 }, "p1"), { label: "Second", cents: 10000, installmentId: "p2" }, "a paid one can't be picked");
  assert.deepEqual(paymentToRecord({ payments: [], dueCents: 4200 }), { label: "Full balance", cents: 4200 });
  assert.equal(paymentToRecord({ payments: [], dueCents: 0 }), null);
  assert.equal(paymentToRecord({ payments: payments.map((p) => ({ ...p, paidAt: "x" })), dueCents: 0 }), null);
});

test("payment rows and notes say how it was paid", () => {
  assert.equal(paidByLabel("check"), "Paid by check");
  assert.equal(paidByLabel("bank_transfer"), "Paid by bank transfer");
  assert.equal(paidByLabel("stripe_card"), "Paid by card");
  assert.equal(paidByLabel(""), "Paid");
  const d = new Date(2026, 11, 11);
  assert.match(cashNote("1001", 15000, "No. 1042", d, "check"), /^Check payment of \$150\.00 received for invoice 1001 on .+\. No\. 1042$/);
  assert.match(cashNote("1001", 15000, "", d, "other"), /^Payment of \$150\.00/);
});

test("project notes split into entries and new ones go at the end", () => {
  assert.deepEqual(notesList("one\n\ntwo\n \nthree"), ["one", "two", "three"]);
  assert.deepEqual(notesList(undefined), []);
  const text = appendNote("one", " new ", new Date(2026, 11, 11));
  assert.equal(notesList(text).length, 2);
  assert.match(text, /new$/);
});

test("times typed the way people type them", () => {
  assert.equal(parseTimeInput("2:30 pm"), "14:30");
  assert.equal(parseTimeInput("2pm"), "14:00");
  assert.equal(parseTimeInput("12 am"), "00:00");
  assert.equal(parseTimeInput("9"), "09:00");
  assert.equal(parseTimeInput("14:75"), null);
  assert.equal(parseTimeInput("13 pm"), null);
  assert.equal(timeLabel("14:30"), "2:30 PM");
  assert.equal(timeLabel("00:05"), "12:05 AM");
});

test("the new booking form says what's missing", () => {
  const ok = { clientName: "Ana", clientEmail: "", title: "Family session", date: "2026-12-20", time: "10am", duration: "60", price: "250", awaitingClient: false, hasContact: false };
  assert.deepEqual(checkNewBooking(ok), {});
  const e = checkNewBooking({ ...ok, clientName: "", title: "", time: "soon", duration: "2", price: "abc", awaitingClient: true });
  assert.deepEqual(Object.keys(e).sort(), ["clientEmail", "clientName", "duration", "price", "time", "title"]);
});

test("week strip starts on Sunday and marks today", () => {
  const days = weekDays(new Date(2026, 11, 11), new Date(2026, 11, 11));
  assert.equal(days.length, 7);
  assert.equal(days[0].date.getDay(), 0);
  assert.equal(days.filter((d) => d.today).length, 1);
});

test("up next shows today's and tomorrow's live sessions only", () => {
  const now = new Date(2026, 11, 11, 9, 0);
  const at = (d: number, h: number) => new Date(2026, 11, d, h).toISOString();
  const b = (id: string, d: number, h: number, status = "CONFIRMED") => ({ id, title: id, clientName: "", clientEmail: "", sessionTypeName: "", startsAt: at(d, h), endsAt: at(d, h + 1), location: "", status, paymentStatus: "", totalCents: 0, paidCents: 0 });
  const r = upNext([b("later", 13, 10), b("tomorrow", 12, 10), b("cancelled", 11, 12, "CANCELLED"), b("today", 11, 12), b("done", 11, 7)], now);
  assert.deepEqual(r.map((x) => `${x.label}:${x.booking.id}`), ["TODAY:today", "TOMORROW:tomorrow"]);
});

test("push keys are checked before they reach the server", () => {
  const ios = pushRegisterBody("ios", "<" + "AB".repeat(32) + ">", { appId: "com.pixora.studio", sandbox: true });
  assert.deepEqual(ios, { platform: "IOS", token: "ab".repeat(32), label: "Pixora Studio on iPhone", appId: "com.pixora.studio", sandbox: true });
  const android = pushRegisterBody("android", "fcm:" + "x".repeat(40), { appId: "com.pixora.studio", sandbox: true });
  assert.equal("platform" in android && android.platform, "ANDROID");
  assert.equal("sandbox" in android && android.sandbox, false);
  assert.ok("error" in pushRegisterBody("ios", "short", { appId: "a", sandbox: false }));
  assert.ok("error" in pushRegisterBody("web", "x", { appId: "a", sandbox: false }));
});

test("Tap to Pay amounts follow the server's rules", () => {
  assert.equal(MIN_CARD_CENTS, 50);
  assert.equal(maxTipCents(2000), 10000);
  assert.equal(maxTipCents(50000), 50000);
  assert.deepEqual(tipChoices(10000).map((t) => t.cents), [0, 1000, 1500, 2000]);
  assert.equal(checkCharge(0), "Nothing is due on this, so there's nothing to charge.");
  assert.equal(checkCharge(30, 0), "Card payments need to be at least $0.50.");
  assert.equal(checkCharge(30, 20), null);
  assert.match(checkCharge(2000, 20000) ?? "", /up to \$100\.00/);
  assert.equal(checkCharge(2000, -1), "The tip can't be less than zero.");
  assert.equal(checkCharge(30000, 3000), null);
  assert.equal(amountChanged(30000, 30000), false);
  assert.equal(amountChanged(30000, 25000), true);
});
