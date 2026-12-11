// End-to-end invoice checks (tax, due dates and reminders, currency, scheduled
// send and share link, header fields) against a running Pixora server and the
// local fake Stripe (tests/fake-stripe.ts). No real Stripe is ever called.
//
// Start the server with:
//   STRIPE_SECRET_KEY=sk_test_fake STRIPE_WEBHOOK_SECRET=whsec_test STRIPE_API_BASE=http://127.0.0.1:4248
//   CRON_SECRET=cron-local-test  (and no RESEND_API_KEY, so email shows as not connected)
// then:
//   BASE=http://127.0.0.1:3108 FAKE_STRIPE_PORT=4248 DATABASE_URL=... node --import tsx --test tests/e2e-inv.test.ts
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { PrismaClient } from "@prisma/client";
import { startFakeStripe, type FakeStripe } from "./fake-stripe";
import { invoiceTotals } from "../src/lib/invoice-math";
import { zonedTimeToUtc } from "../src/lib/utils";

const BASE = process.env.BASE || "http://127.0.0.1:3108";
const FAKE_PORT = Number(process.env.FAKE_STRIPE_PORT || 4248);
const CRON = process.env.CRON_SECRET || "cron-local-test";
const db = new PrismaClient();
let fake: FakeStripe;
let cookie = "";
let userId = "";
let contactId = "";
let zone = "America/Chicago";
const DAY = 86_400_000;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function api(path: string, method = "GET", body?: unknown, signedIn = true, headers: Record<string, string> = {}) {
  const res = await fetch(`${BASE}${path}`, {
    method,
    redirect: "manual",
    headers: { "content-type": "application/json", ...(signedIn ? { cookie } : {}), ...headers },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  let json: any = {};
  try {
    json = JSON.parse(text);
  } catch {
    /* not JSON */
  }
  return { status: res.status, json, text };
}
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
const cron = () => api("/api/cron/studio", "GET", undefined, false, { authorization: `Bearer ${CRON}` });
/** React puts comment markers between text pieces; drop them and tags before matching words. */
const words = (html: string) => html.replace(/<!--.*?-->/g, "").replace(/<[^>]+>/g, " ").replace(/&amp;/g, "&").replace(/&#x27;/g, "'").replace(/\s+/g, " ");
const day = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

before(async () => {
  fake = await startFakeStripe({ port: FAKE_PORT, webhookUrl: `${BASE}/api/stripe/webhook`, webhookSecret: "whsec_test" });
  const res = await fetch(`${BASE}/api/auth/login`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ email: "demo@pixelset.app", password: "demo1234" }),
  });
  assert.equal(res.status, 200, "demo sign-in works");
  cookie = (res.headers.get("set-cookie") || "").split(";")[0];
  const user = await db.user.findUniqueOrThrow({ where: { email: "demo@pixelset.app" } });
  userId = user.id;
  zone = user.timezone || zone;
  const sw = await api("/api/studio/payments/switch", "POST", { to: "pixora" });
  assert.equal(sw.status, 200, sw.text);
  const contact = await db.contact.create({ data: { userId, name: "Invoice Tester", email: `inv-${Date.now()}@example.com` } });
  contactId = contact.id;
  // Quiet every older invoice so only this run's invoices send reminders.
  await db.invoice.updateMany({ where: { userId }, data: { reminderSchedule: "[]" } });
});

after(async () => {
  await db.studioProfile.update({ where: { userId }, data: { invoiceCurrency: "USD", invoiceTerms: "", invoiceFieldsJson: "[]" } }).catch(() => undefined);
  await db.studioTaxRate.deleteMany({ where: { userId } }).catch(() => undefined);
  await fake.close();
  await db.$disconnect();
});

// ---------------------------------------------------------------- settings

test("invoice settings: tax rates, currency, terms and header fields are saved per studio (M33, M38, M36, M46)", async () => {
  const bad = await api("/api/studio/invoice-settings", "PUT", { currency: "JPY" });
  assert.equal(bad.status, 400);
  const zero = await api("/api/studio/invoice-settings", "PUT", { taxRates: [{ name: "Nothing", ratePct: 0 }] });
  assert.equal(zero.status, 400);
  const nameless = await api("/api/studio/invoice-settings", "PUT", { taxRates: [{ name: "", ratePct: 5 }] });
  assert.equal(nameless.status, 400);

  const put = await api("/api/studio/invoice-settings", "PUT", {
    currency: "CAD",
    terms: "NET15",
    taxRates: [
      { name: "GST", ratePct: 5, isDefault: true },
      { name: "QST", ratePct: 9.975, isDefault: true },
      { name: "Hotel tax", ratePct: 3.5, isDefault: false },
    ],
    fields: [
      { id: "bn", label: "Business number", value: "BN 80123 4567", perInvoice: false },
      { id: "po", label: "PO number", value: "", perInvoice: true },
    ],
  });
  assert.equal(put.status, 200, put.text);
  const get = await api("/api/studio/invoice-settings");
  assert.equal(get.json.currency, "CAD");
  assert.equal(get.json.terms, "NET15");
  assert.deepEqual(get.json.taxRates.map((r: any) => [r.name, r.ratePct, r.isDefault]), [["GST", 5, true], ["QST", 9.975, true], ["Hotel tax", 3.5, false]]);
  assert.deepEqual(get.json.fields.map((f: any) => f.label), ["Business number", "PO number"]);
  assert.equal(get.json.delivery.emailConnected, false, "no email key here, and the app says so");
  assert.equal(get.json.delivery.schedulerConnected, true);

  // Saving again with ids keeps the same rows (no duplicates) and removes what was left out.
  const keep = get.json.taxRates.filter((r: any) => r.name !== "Hotel tax");
  const again = await api("/api/studio/invoice-settings", "PUT", { taxRates: keep });
  assert.equal(again.status, 200);
  assert.deepEqual(again.json.taxRates.map((r: any) => r.id), keep.map((r: any) => r.id));
  assert.equal(await db.studioTaxRate.count({ where: { userId } }), 2);

  const page = await api("/studio/invoices/settings");
  assert.equal(page.status, 200);
  const text = words(page.text);
  assert.match(text, /Tax rates/);
  assert.match(text, /Email is not connected yet/);
  assert.match(text, /The timer is connected/);
  assert.doesNotMatch(page.text, /Pixieset/i);
});

// ---------------------------------------------------------------- the main flow

let mainId = "";
let mainToken = "";

test("a new invoice starts from the studio's defaults; per-line tax, several rates and header values are saved (M33, M38, M46)", async () => {
  const made = await api("/api/studio/invoices", "POST", { contactId, title: "Wedding collection" });
  assert.equal(made.status, 200, made.text);
  mainId = made.json.id;
  let inv = await db.invoice.findUniqueOrThrow({ where: { id: mainId } });
  mainToken = inv.token;
  assert.equal(inv.currency, "CAD");
  assert.equal(inv.paymentTerms, "NET15");
  assert.deepEqual(JSON.parse(inv.taxLines), [{ name: "GST", ratePct: 5 }, { name: "QST", ratePct: 9.975 }]);
  assert.equal(inv.taxRate, 14.975);

  const items = [
    { description: "Wedding day coverage", qty: 1, unitCents: 100000 },
    { description: "Travel", qty: 1, unitCents: 20000, taxable: false },
  ];
  const save = await api(`/api/studio/invoices/${mainId}`, "PATCH", { items, discountType: "PERCENT", discountValue: 10, headerFields: { po: "PO-4471" } });
  assert.equal(save.status, 200, save.text);
  const expected = invoiceTotals({ items, taxLines: JSON.parse(inv.taxLines), discountType: "PERCENT", discountValue: 10 });
  assert.equal(expected.taxableBase, 90000, "tax is charged on the taxed line less its share of the discount");
  const totals = await api(`/api/studio/invoices/${mainId}`);
  assert.equal(totals.json.currency, "CAD");
  assert.equal(totals.json.totals.subtotal, 120000);
  assert.equal(totals.json.totals.discount, 12000);
  assert.equal(totals.json.totals.tax, expected.tax);
  assert.equal(totals.json.totals.total, 120000 - 12000 + expected.tax);
  assert.equal(totals.json.totals.taxes.length, 2);
  assert.equal(totals.json.totals.taxes[0].cents + totals.json.totals.taxes[1].cents, expected.tax);
  inv = await db.invoice.findUniqueOrThrow({ where: { id: mainId } });
  assert.equal(JSON.parse(inv.items)[1].taxable, false);

  const tooMuch = await api(`/api/studio/invoices/${mainId}`, "PATCH", { taxLines: [{ name: "A", ratePct: 60 }, { name: "B", ratePct: 50 }] });
  assert.equal(tooMuch.status, 400);
  const badCurrency = await api(`/api/studio/invoices/${mainId}`, "PATCH", { currency: "XYZ" });
  assert.equal(badCurrency.status, 400);

  // A draft is not visible to the client.
  assert.equal((await api(`/pay/${mainToken}`, "GET", undefined, false)).status, 404);
  const editor = await api(`/studio/invoices/${mainId}`);
  assert.equal(editor.status, 200);
  const text = words(editor.text);
  assert.match(text, /GST \(5%\)/);
  assert.match(text, /QST \(9\.975%\)/);
  assert.match(text, /CA\$1,200\.00/);
  assert.match(text, /PO-4471|PO number/);
  assert.match(text, /Email is not connected yet/);
});

test("scheduled send: saved on the studio's clock, sent by the cron route when the time comes, due date counted from that day (M39, M36)", async () => {
  const past = await api(`/api/studio/invoices/${mainId}`, "PATCH", { action: "schedule", scheduledSendLocal: "2020-01-01T09:00" });
  assert.equal(past.status, 400);
  const junk = await api(`/api/studio/invoices/${mainId}`, "PATCH", { action: "schedule", scheduledSendLocal: "soon" });
  assert.equal(junk.status, 400);

  const when = new Date(Date.now() + 3 * DAY);
  const local = `${when.getUTCFullYear()}-${String(when.getUTCMonth() + 1).padStart(2, "0")}-${String(when.getUTCDate()).padStart(2, "0")}T09:30`;
  const ok = await api(`/api/studio/invoices/${mainId}`, "PATCH", { action: "schedule", scheduledSendLocal: local });
  assert.equal(ok.status, 200, ok.text);
  assert.equal(ok.json.scheduled, true);
  let inv = await db.invoice.findUniqueOrThrow({ where: { id: mainId } });
  assert.equal(inv.status, "DRAFT");
  assert.equal(inv.scheduledSendAt?.toISOString(), zonedTimeToUtc(local.slice(0, 10), "09:30:00", zone).toISOString(), "9:30 studio time, not server time");

  // No client email: refused, with a reason.
  const lonely = await db.invoice.create({ data: { userId, number: `NOEMAIL-${Date.now()}`, status: "DRAFT", items: "[]" } });
  const refused = await api(`/api/studio/invoices/${lonely.id}`, "PATCH", { action: "schedule", scheduledSendLocal: local });
  assert.equal(refused.status, 400);
  assert.match(refused.json.error, /email/);
  await db.invoice.delete({ where: { id: lonely.id } });

  const editor = words((await api(`/studio/invoices/${mainId}`)).text);
  assert.match(editor, /Scheduled to send/);
  assert.match(editor, /SCHEDULED/);

  // Before its time the cron leaves it alone.
  assert.equal((await api("/api/cron/studio", "GET", undefined, false)).status, 401, "the cron route needs its secret");
  const early = await cron();
  assert.equal(early.status, 200, early.text);
  assert.equal((await db.invoice.findUniqueOrThrow({ where: { id: mainId } })).status, "DRAFT");

  // Its time has come.
  await db.invoice.update({ where: { id: mainId }, data: { scheduledSendAt: new Date(Date.now() - 60_000) } });
  const run = await cron();
  assert.equal(run.status, 200);
  const mine = run.json.results.find((r: any) => r.userId === userId);
  assert.equal(mine.scheduledInvoices, 1);
  inv = await db.invoice.findUniqueOrThrow({ where: { id: mainId } });
  assert.equal(inv.status, "SENT");
  assert.ok(inv.sentAt);
  assert.equal(inv.scheduledSendAt, null);
  // 15 days after sending, as a calendar day.
  const sentDay = new Intl.DateTimeFormat("en-CA", { timeZone: zone, year: "numeric", month: "2-digit", day: "2-digit" }).format(inv.sentAt!);
  const due = new Date(`${sentDay}T12:00:00Z`);
  due.setUTCDate(due.getUTCDate() + 15);
  assert.equal(day(inv.dueDate!), due.toISOString().slice(0, 10));
  const log = await db.studioMessage.findFirst({ where: { userId, subject: `Invoice ${inv.number} sent (scheduled)` } });
  assert.ok(log, "the send is logged in the Studio inbox");
  assert.doesNotMatch(log!.meta, /Delivered/, "with no email key it does not claim delivery");
  // A second run does not send it again.
  await cron();
  assert.equal(await db.studioMessage.count({ where: { userId, subject: `Invoice ${inv.number} sent (scheduled)` } }), 1);
});

test("client page: currency, each tax, the untaxed line and the studio's header fields are shown; share link and QR in the editor (M33, M38, M39, M46)", async () => {
  const page = await api(`/pay/${mainToken}`, "GET", undefined, false);
  assert.equal(page.status, 200);
  const text = words(page.text);
  assert.match(text, /GST \(5%\)/);
  assert.match(text, /QST \(9\.975%\)/);
  assert.match(text, /Not taxed/);
  assert.match(text, /CA\$1,000\.00/);
  assert.match(text, /Business number: BN 80123 4567/);
  assert.match(text, /PO number: PO-4471/);
  assert.match(text, /\(CAD\)/);
  assert.match(text, /Print or save as PDF/);
  assert.doesNotMatch(text, /[^A]\$1,000\.00/, "no bare dollar sign on a Canadian dollar invoice");

  const editorHtml = (await api(`/studio/invoices/${mainId}`)).text;
  const editor = words(editorHtml);
  assert.match(editor, /Share link/);
  assert.match(editor, /Copy link/);
  assert.match(editor, /Show QR code/);
  assert.ok(editorHtml.includes(`/pay/${mainToken}`), "the editor carries the client link");
});

test("card payment: Stripe gets the invoice's currency and the total with tax; receipt shows the tax (M33, M38)", async () => {
  const inv0 = await db.invoice.findUniqueOrThrow({ where: { id: mainId } });
  const total = invoiceTotals({ items: JSON.parse(inv0.items), taxLines: JSON.parse(inv0.taxLines), discountType: inv0.discountType, discountValue: inv0.discountValue }).total;

  const gift = await api(`/api/pay/${mainToken}`, "POST", { method: "card", giftCardCode: "GC-ANY" }, false);
  assert.equal(gift.status, 400);
  assert.match(gift.json.error, /USD.*CAD|CAD/);

  const start = await api(`/api/pay/${mainToken}`, "POST", { method: "card", tipCents: 0 }, false);
  assert.equal(start.status, 200, start.text);
  const sid = sessionIdOf(start.json.url);
  const call = fake.calls.filter((c) => c.path === "checkout/sessions").pop()!;
  const li = Array.isArray(call.params.line_items) ? call.params.line_items[0] : call.params.line_items["0"];
  assert.equal(li.price_data.currency, "cad");
  assert.equal(Number(li.price_data.unit_amount), total);
  assert.equal(fake.sessions.get(sid)!.currency, "cad");
  assert.equal((await db.invoice.findUniqueOrThrow({ where: { id: mainId } })).status, "SENT", "not paid before Stripe confirms");

  await fake.pay(sid);
  await until(async () => (await db.invoice.findUniqueOrThrow({ where: { id: mainId } })).status === "PAID", "the invoice to be paid");
  const ledger = await db.studioPayment.findFirstOrThrow({ where: { userId, source: "INVOICE", sourceId: mainId } });
  assert.equal(ledger.currency, "CAD");
  assert.equal(ledger.amountCents, total);

  const locked = await api(`/api/studio/invoices/${mainId}`, "PATCH", { currency: "USD" });
  assert.equal(locked.status, 400, "currency is fixed once money was taken");

  const receipt = await api(`/pay/${mainToken}/receipt`, "GET", undefined, false);
  assert.equal(receipt.status, 200);
  const text = words(receipt.text);
  assert.match(text, /Paid in full/);
  assert.match(text, /GST \(5%\)/);
  assert.match(text, /QST \(9\.975%\)/);
  assert.match(text, /CA\$/);
  assert.match(text, /Business number: BN 80123 4567/);
  assert.match(text, /PO number: PO-4471/);
  const mail = await until(() => db.studioMessage.findFirst({ where: { userId, meta: { startsWith: "Payment receipt" }, subject: { contains: inv0.number } } }), "the receipt email log");
  assert.match(mail.body, /GST \(5%\): CA\$/);
  assert.doesNotMatch(mail.meta, /Delivered/);

  const tx = await api("/studio/reports/transactions");
  assert.match(words(tx.text), /CA\$/);
});

test("every invoice currency reaches Stripe as that currency (M38)", async () => {
  for (const code of ["USD", "EUR", "GBP", "AUD", "NZD"]) {
    const inv = await db.invoice.create({
      data: { userId, contactId, number: `CUR-${code}-${Date.now()}`, status: "SENT", sentAt: new Date(), currency: code, reminderSchedule: "[]", items: JSON.stringify([{ description: "Mini session", qty: 1, unitCents: 25000 }]), taxLines: JSON.stringify([{ name: "VAT", ratePct: 20 }]), taxRate: 20 },
    });
    const start = await api(`/api/pay/${inv.token}`, "POST", { method: "card" }, false);
    assert.equal(start.status, 200, `${code}: ${start.text}`);
    const s = fake.sessions.get(sessionIdOf(start.json.url))!;
    assert.equal(s.currency, code.toLowerCase());
    assert.equal(s.amount_total, 30000);
    const page = words((await api(`/pay/${inv.token}`, "GET", undefined, false)).text);
    const symbol = { USD: "$", EUR: "€", GBP: "£", AUD: "A$", NZD: "NZ$" }[code]!;
    assert.ok(page.includes(`${symbol}300.00`), `${code} total is shown as ${symbol}300.00`);
    assert.match(page, /VAT \(20%\)/);
  }
});

// ---------------------------------------------------------------- due dates and reminders

test("due dates per payment: overdue state, and reminders before, on and after each payment's own date (M36)", async () => {
  const now = Date.now();
  const end = (offsetDays: number) => new Date(`${day(new Date(now + offsetDays * DAY))}T23:59:59`);
  const inv = await db.invoice.create({
    data: {
      userId,
      contactId,
      number: `REM-${now}`,
      status: "SENT",
      sentAt: new Date(now - 20 * DAY),
      currency: "EUR",
      dueDate: end(-5),
      reminderSchedule: "[-3,0,3]",
      items: JSON.stringify([{ description: "Album", qty: 1, unitCents: 90000 }]),
      installments: {
        create: [
          { label: "Deposit", dueDate: end(-5), amountCents: 30000, order: 0 },
          { label: "Second payment", dueDate: end(2), amountCents: 30000, order: 1 },
          { label: "Final payment", dueDate: end(40), amountCents: 30000, order: 2 },
        ],
      },
    },
  });
  // An invoice with no schedule and a due date in the past.
  const simple = await db.invoice.create({
    data: { userId, contactId, number: `LATE-${now}`, status: "SENT", sentAt: new Date(now - 20 * DAY), dueDate: end(-1), reminderSchedule: "[0]", items: JSON.stringify([{ description: "Headshots", qty: 1, unitCents: 15000 }]) },
  });

  const run = await cron();
  assert.equal(run.status, 200);
  const insts = await db.invoiceInstallment.findMany({ where: { invoiceId: inv.id }, orderBy: { order: "asc" } });
  assert.deepEqual(JSON.parse(insts[0].remindersSent), [-3, 0, 3], "the overdue payment got its latest reminder, older ones are not sent late");
  assert.deepEqual(JSON.parse(insts[1].remindersSent), [-3], "the payment due in two days got its 'before' reminder");
  assert.deepEqual(JSON.parse(insts[2].remindersSent), [], "a payment far in the future is left alone");
  const mails = await db.studioMessage.findMany({ where: { userId, subject: { contains: inv.number }, meta: { startsWith: "Invoice reminder" } } });
  assert.equal(mails.length, 2);
  const overdueMail = mails.find((m) => m.meta.includes("(Deposit)"))!;
  assert.match(overdueMail.meta, /3 days after/);
  assert.match(overdueMail.body, /€300\.00/);
  assert.match(overdueMail.body, /Deposit/);
  assert.doesNotMatch(overdueMail.meta, /Delivered/, "no email key: logged, not claimed as delivered");
  assert.match(mails.find((m) => m.meta.includes("(Second payment)"))!.meta, /3 days before/);
  assert.deepEqual(JSON.parse((await db.invoice.findUniqueOrThrow({ where: { id: simple.id } })).remindersSent), [0]);
  assert.equal(await db.studioMessage.count({ where: { userId, subject: { contains: simple.number }, meta: { startsWith: "Invoice reminder" } } }), 1);

  // Nothing is sent twice.
  await cron();
  assert.equal(await db.studioMessage.count({ where: { userId, subject: { contains: inv.number }, meta: { startsWith: "Invoice reminder" } } }), 2);

  // Overdue shows to the client and the photographer.
  const page = words((await api(`/pay/${inv.token}`, "GET", undefined, false)).text);
  assert.match(page, /OVERDUE/);
  assert.match(page, /overdue/);
  const simplePage = words((await api(`/pay/${simple.token}`, "GET", undefined, false)).text);
  assert.match(simplePage, /OVERDUE/, "an invoice without a schedule is overdue after its due date");
  const editor = await api(`/studio/invoices/${simple.id}`);
  assert.match(editor.text, /data-invoice-status="OVERDUE"/);
  const list = words((await api("/studio/invoices")).text);
  assert.match(list, /OVERDUE/);

  // Paying the overdue payment stops its reminders; moving a due date starts them over.
  const pay = await api(`/api/pay/${inv.token}`, "POST", { method: "card", installmentId: insts[0].id }, false);
  assert.equal(pay.status, 200, pay.text);
  await fake.pay(sessionIdOf(pay.json.url));
  await until(async () => (await db.invoiceInstallment.findUniqueOrThrow({ where: { id: insts[0].id } })).paidAt, "the deposit to be paid");
  const moved = await api(`/api/studio/invoices/${simple.id}`, "PATCH", { dueDate: day(new Date(now + 10 * DAY)) });
  assert.equal(moved.status, 200);
  const after = await db.invoice.findUniqueOrThrow({ where: { id: simple.id } });
  assert.equal(after.remindersSent, "[]");
  assert.equal(day(after.dueDate!), day(new Date(now + 10 * DAY)));
  assert.match((await api(`/studio/invoices/${simple.id}`)).text, /data-invoice-status="SENT"/);
});

test("send now with no email key: marked sent, logged, and honest about delivery (M39)", async () => {
  const made = await api("/api/studio/invoices", "POST", { contactId, title: "Send now" });
  const id = made.json.id as string;
  await api(`/api/studio/invoices/${id}`, "PATCH", { items: [{ description: "Portraits", qty: 1, unitCents: 40000 }], paymentTerms: "", dueDate: "2031-05-06", currency: "GBP", taxLines: [] });
  const sent = await api(`/api/studio/invoices/${id}`, "PATCH", { action: "send" });
  assert.equal(sent.status, 200, sent.text);
  assert.equal(sent.json.sent, true);
  assert.equal(sent.json.delivered, false);
  const inv = await db.invoice.findUniqueOrThrow({ where: { id } });
  assert.equal(inv.status, "SENT");
  assert.equal(day(inv.dueDate!), "2031-05-06", "a set due date is kept as typed");
  const page = words((await api(`/pay/${inv.token}`, "GET", undefined, false)).text);
  assert.match(page, /£400\.00/);
  assert.match(page, /May 6, 2031/);
});
