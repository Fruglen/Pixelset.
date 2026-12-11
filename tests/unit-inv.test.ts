// Invoice money and date rules (src/lib/invoice-math.ts). No database needed:
//   node --import tsx --test tests/unit-inv.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  INVOICE_CURRENCIES,
  cleanCurrency,
  cleanOffsets,
  cleanStudioFields,
  cleanTaxLines,
  cleanTerms,
  currencyInfo,
  DAY_MS,
  fmtCurrency,
  invoiceHeaderLines,
  invoiceTotals,
  isInvoiceCurrency,
  parseTaxLines,
  reminderDue,
  splitLocalDateTime,
  taxableBaseCents,
  termsDueDay,
  totalTaxRate,
} from "../src/lib/invoice-math";
import { calcTotals, fmtMoney, invoiceEffectiveStatus, parseItems } from "../src/lib/studio";
import { zonedTimeToUtc } from "../src/lib/utils";

const line = (unitCents: number, qty = 1, taxable = true) => ({ description: "x", qty, unitCents, taxable });

test("currency: the six invoice currencies, each with its own symbol and two decimals", () => {
  assert.deepEqual(INVOICE_CURRENCIES.map((c) => c.code), ["USD", "CAD", "EUR", "GBP", "AUD", "NZD"]);
  assert.equal(fmtCurrency(123450, "USD"), "$1,234.50");
  assert.equal(fmtCurrency(123450, "CAD"), "CA$1,234.50");
  assert.equal(fmtCurrency(123450, "EUR"), "€1,234.50");
  assert.equal(fmtCurrency(123450, "GBP"), "£1,234.50");
  assert.equal(fmtCurrency(123450, "AUD"), "A$1,234.50");
  assert.equal(fmtCurrency(123450, "NZD"), "NZ$1,234.50");
  assert.equal(fmtCurrency(2480, "USD"), "$24.80", "always both cents digits");
  assert.equal(fmtCurrency(5, "EUR"), "€0.05");
  assert.equal(fmtCurrency(-500, "GBP"), "-£5.00");
  assert.equal(fmtCurrency(100000000, "USD"), "$1,000,000.00");
  assert.equal(fmtMoney(123450), "$1,234.50", "fmtMoney without a currency is still US dollars");
  assert.equal(fmtMoney(123450, "eur"), "€1,234.50");
});

test("currency: unknown codes are refused, not guessed", () => {
  assert.equal(isInvoiceCurrency("JPY"), false);
  assert.equal(isInvoiceCurrency("cad"), true);
  assert.equal(cleanCurrency("JPY"), "USD");
  assert.equal(cleanCurrency(undefined), "USD");
  assert.equal(cleanCurrency("gbp"), "GBP");
  assert.equal(currencyInfo("GBP").minChargeCents, 30);
  assert.equal(currencyInfo("USD").minChargeCents, 50);
});

test("tax: one rate on every line", () => {
  const t = invoiceTotals({ items: [line(10000), line(5000, 2)], taxLines: [{ name: "Sales tax", ratePct: 8.25 }], discountType: "NONE", discountValue: 0 });
  assert.equal(t.subtotal, 20000);
  assert.equal(t.tax, 1650);
  assert.deepEqual(t.taxes, [{ name: "Sales tax", ratePct: 8.25, cents: 1650 }]);
  assert.equal(t.total, 21650);
});

test("tax: a line marked not taxable is left out of the tax", () => {
  const t = invoiceTotals({ items: [line(10000), line(4000, 1, false)], taxLines: [{ name: "Sales tax", ratePct: 10 }], discountType: "NONE", discountValue: 0 });
  assert.equal(t.taxableBase, 10000);
  assert.equal(t.tax, 1000);
  assert.equal(t.total, 15000);
});

test("tax on discounted lines: a discount is shared across lines, so only the taxed share lowers the tax", () => {
  // $100 taxed + $100 not taxed, 10% off the lot: the taxed line carries $10 of the $20 discount.
  const pct = invoiceTotals({ items: [line(10000), line(10000, 1, false)], taxLines: [{ name: "VAT", ratePct: 20 }], discountType: "PERCENT", discountValue: 10 });
  assert.equal(pct.discount, 2000);
  assert.equal(pct.taxableBase, 9000);
  assert.equal(pct.tax, 1800);
  assert.equal(pct.total, 20000 - 2000 + 1800);
  // $30 off a $300 invoice where $100 is taxed: a third of the discount ($10) comes off the taxed part.
  const fixed = invoiceTotals({ items: [line(10000), line(20000, 1, false)], taxLines: [{ name: "GST", ratePct: 5 }], discountType: "FIXED", discountValue: 3000 });
  assert.equal(fixed.taxableBase, 9000);
  assert.equal(fixed.tax, 450);
  // Everything taxed: the whole discount comes off before tax.
  const all = invoiceTotals({ items: [line(10000), line(5000)], taxLines: [{ name: "GST", ratePct: 5 }], discountType: "FIXED", discountValue: 1500 });
  assert.equal(all.taxableBase, 13500);
  assert.equal(all.tax, 675);
});

test("tax: a discount can never be more than the subtotal and tax never goes below zero", () => {
  const t = invoiceTotals({ items: [line(5000)], taxLines: [{ name: "Tax", ratePct: 8 }], discountType: "FIXED", discountValue: 9999 });
  assert.equal(t.discount, 5000);
  assert.equal(t.taxableBase, 0);
  assert.equal(t.tax, 0);
  assert.equal(t.total, 0);
  assert.equal(taxableBaseCents([], 0), 0);
});

test("multiple rates: the rows always add up to the tax charged", () => {
  const t = invoiceTotals({ items: [line(10001)], taxLines: [{ name: "GST", ratePct: 5 }, { name: "QST", ratePct: 9.975 }], discountType: "NONE", discountValue: 0 });
  assert.equal(totalTaxRate([{ name: "GST", ratePct: 5 }, { name: "QST", ratePct: 9.975 }]), 14.975);
  assert.equal(t.tax, Math.round(10001 * 0.14975));
  assert.equal(t.taxes.reduce((s, x) => s + x.cents, 0), t.tax);
  assert.equal(t.taxes.length, 2);
});

test("rounding: three equal rates on an awkward amount still add up exactly, for every amount tried", () => {
  const taxLines = [{ name: "A", ratePct: 3.333 }, { name: "B", ratePct: 3.333 }, { name: "C", ratePct: 3.333 }];
  for (let cents = 1; cents <= 3000; cents += 7) {
    const t = invoiceTotals({ items: [line(cents)], taxLines, discountType: "NONE", discountValue: 0 });
    assert.equal(t.taxes.reduce((s, x) => s + x.cents, 0), t.tax, `amount ${cents}`);
    assert.ok(t.taxes.every((x) => Number.isInteger(x.cents) && x.cents >= 0));
    assert.equal(t.total, cents + t.tax);
  }
  // 78 cents at 8.25% is 6.435 cents of tax, which rounds down to 6.
  assert.equal(invoiceTotals({ items: [line(78)], taxLines: [{ name: "T", ratePct: 8.25 }], discountType: "NONE", discountValue: 0 }).tax, 6);
  assert.equal(invoiceTotals({ items: [line(50)], taxLines: [{ name: "T", ratePct: 5 }], discountType: "NONE", discountValue: 0 }).tax, 3, "2.5 cents rounds to 3");
});

test("quantities with decimals are rounded per line to whole cents", () => {
  const t = invoiceTotals({ items: [line(3333, 1.5)], taxLines: [], discountType: "NONE", discountValue: 0 });
  assert.equal(t.subtotal, 5000); // 49.995 -> 50.00
});

test("tip is added after tax and never taxed", () => {
  const t = invoiceTotals({ items: [line(10000)], taxLines: [{ name: "Tax", ratePct: 10 }], discountType: "NONE", discountValue: 0, tipCents: 1500 });
  assert.equal(t.tax, 1000);
  assert.equal(t.total, 12500);
});

test("calcTotals (used by reports and lists) agrees with invoiceTotals", () => {
  const items = parseItems(JSON.stringify([{ description: "Session", qty: 1, unitCents: 45000 }, { description: "Travel", qty: 1, unitCents: 6000, taxable: false }, { description: "Prints", qty: 3, unitCents: 2599 }]));
  assert.equal(items[1].taxable, false, "the not-taxed flag is kept when items are read back");
  assert.equal(items[0].taxable, undefined);
  const taxLines = [{ name: "State", ratePct: 6.25 }, { name: "City", ratePct: 2 }];
  for (const [type, value] of [["NONE", 0], ["PERCENT", 15], ["FIXED", 2500]] as const) {
    const a = invoiceTotals({ items, taxLines, discountType: type, discountValue: value, tipCents: 700 });
    const b = calcTotals(items, totalTaxRate(taxLines), type, value, 700);
    assert.equal(b.total, a.total, type);
    assert.equal(b.tax, a.tax, type);
    assert.equal(b.discount, a.discount, type);
  }
});

test("tax lines: cleaned, capped at five, and old single-rate invoices still work", () => {
  assert.deepEqual(cleanTaxLines([{ name: " GST ", ratePct: "5" }, { name: "", ratePct: 2 }, { name: "bad", ratePct: -1 }, { name: "big", ratePct: 101 }, "x"]), [
    { name: "GST", ratePct: 5 },
    { name: "Tax", ratePct: 2 },
  ]);
  assert.equal(cleanTaxLines(Array.from({ length: 9 }, (_, i) => ({ name: `T${i}`, ratePct: 1 }))).length, 5);
  assert.deepEqual(parseTaxLines("[]", 8.25), [{ name: "Tax", ratePct: 8.25 }]);
  assert.deepEqual(parseTaxLines("not json", 0), []);
  assert.deepEqual(parseTaxLines('[{"name":"VAT","ratePct":20}]', 99), [{ name: "VAT", ratePct: 20 }]);
});

test("payment terms: the due day is counted from the day the invoice is sent", () => {
  assert.equal(termsDueDay("RECEIPT", "2026-12-11"), "2026-12-11");
  assert.equal(termsDueDay("NET15", "2026-12-20"), "2027-01-04");
  assert.equal(termsDueDay("NET30", "2027-01-31"), "2027-03-02");
  assert.equal(termsDueDay("NET30", "2028-01-31"), "2028-03-01", "leap year");
  assert.equal(termsDueDay("", "2026-12-11"), null);
  assert.equal(termsDueDay("NET30", "tomorrow"), null);
  assert.equal(cleanTerms("NET7"), "NET7");
  assert.equal(cleanTerms("NET999"), "");
});

test("overdue: an invoice with no schedule turns overdue after its own due date", () => {
  const past = new Date(Date.now() - DAY_MS);
  const future = new Date(Date.now() + DAY_MS);
  assert.equal(invoiceEffectiveStatus("SENT", [], past), "OVERDUE");
  assert.equal(invoiceEffectiveStatus("SENT", [], future), "SENT");
  assert.equal(invoiceEffectiveStatus("SENT", [], null), "SENT");
  assert.equal(invoiceEffectiveStatus("DRAFT", [], past), "DRAFT");
  assert.equal(invoiceEffectiveStatus("PAID", [], past), "PAID");
  assert.equal(invoiceEffectiveStatus("CANCELLED", [], past), "CANCELLED");
  // With a schedule, each payment's own date decides.
  assert.equal(invoiceEffectiveStatus("SENT", [{ dueDate: future, amountCents: 1, paidAt: null }], past), "SENT");
  assert.equal(invoiceEffectiveStatus("SENT", [{ dueDate: past, amountCents: 1, paidAt: new Date() }, { dueDate: future, amountCents: 1, paidAt: null }], past), "PARTIAL");
  assert.equal(invoiceEffectiveStatus("SENT", [{ dueDate: past, amountCents: 1, paidAt: null }], future), "OVERDUE");
});

test("reminders: before, on and after the due day, each sent once", () => {
  const dueAt = Date.UTC(2026, 11, 20, 15, 0, 0);
  const sentAt = dueAt - 10 * DAY_MS;
  const schedule = [-3, 0, 3];
  const at = (days: number, done: number[] = []) => reminderDue({ schedule, done, dueAt, sentAt, now: dueAt + days * DAY_MS });
  assert.equal(at(-4), null, "nothing yet four days before");
  assert.deepEqual(at(-3), { offset: -3, markDone: [-3] });
  assert.equal(at(-2, [-3]), null, "not sent twice");
  assert.deepEqual(at(0, [-3]), { offset: 0, markDone: [-3, 0] });
  assert.deepEqual(at(3.5, [-3, 0]), { offset: 3, markDone: [-3, 0, 3] });
  assert.equal(at(30, [-3, 0, 3]), null);
});

test("reminders: after a long gap only the latest one goes out, and old ones are not sent late", () => {
  const dueAt = Date.UTC(2026, 11, 20, 15, 0, 0);
  const out = reminderDue({ schedule: [-3, 0, 3], done: [], dueAt, sentAt: dueAt - 10 * DAY_MS, now: dueAt + 5 * DAY_MS });
  assert.deepEqual(out, { offset: 3, markDone: [-3, 0, 3] });
  // Sent the day before it is due: the "3 days before" reminder is already in the past and is skipped.
  const late = reminderDue({ schedule: [-3, 0], done: [], dueAt, sentAt: dueAt - DAY_MS, now: dueAt - DAY_MS + 1000 });
  assert.equal(late, null);
  assert.deepEqual(cleanOffsets([3, "0", -3, 3, 999, "x", -61]), [-3, 0, 3]);
});

test("header fields: studio fields, per-invoice values, and the old Tax ID", () => {
  const fields = cleanStudioFields([
    { id: "abn", label: "ABN", value: "12 345 678 901", perInvoice: false },
    { id: "po", label: "PO number", value: "", perInvoice: true },
    { id: "ref", label: "Job reference", value: "TBC", perInvoice: true },
    { label: "", value: "dropped" },
  ]);
  assert.equal(fields.length, 3);
  assert.deepEqual(invoiceHeaderLines(fields, { po: "PO-7781" }, "TX-99"), [
    { label: "Tax ID", value: "TX-99" },
    { label: "ABN", value: "12 345 678 901" },
    { label: "PO number", value: "PO-7781" },
    { label: "Job reference", value: "TBC" },
  ]);
  // An empty per-invoice value prints nothing; a studio's own tax field replaces the old Tax ID.
  const own = cleanStudioFields([{ id: "t", label: "Tax ID", value: "EIN 12-3456789" }, { id: "po", label: "PO number", perInvoice: true }]);
  assert.deepEqual(invoiceHeaderLines(own, { po: "" }, "TX-99"), [{ label: "Tax ID", value: "EIN 12-3456789" }]);
  assert.equal(cleanStudioFields(Array.from({ length: 12 }, (_, i) => ({ label: `F${i}` }))).length, 8);
  const ids = cleanStudioFields([{ label: "A" }, { label: "B" }, { id: "same", label: "C" }, { id: "same", label: "D" }]).map((f) => f.id);
  assert.equal(new Set(ids).size, 4, "every field gets its own id");
});

test("scheduled send: the typed date and time are read on the studio's own clock", () => {
  assert.deepEqual(splitLocalDateTime("2026-12-20T09:30"), { date: "2026-12-20", time: "09:30:00" });
  assert.equal(splitLocalDateTime("2026-02-30T09:30"), null);
  assert.equal(splitLocalDateTime("2026-12-20T25:00"), null);
  assert.equal(splitLocalDateTime("next week"), null);
  const w = splitLocalDateTime("2026-12-20T09:30")!;
  assert.equal(zonedTimeToUtc(w.date, w.time, "America/Chicago").toISOString(), "2026-12-20T15:30:00.000Z");
  assert.equal(zonedTimeToUtc(w.date, w.time, "Europe/London").toISOString(), "2026-12-20T09:30:00.000Z");
  assert.equal(zonedTimeToUtc(w.date, w.time, "Pacific/Auckland").toISOString(), "2026-12-19T20:30:00.000Z");
  const s = splitLocalDateTime("2026-07-01T18:00")!;
  assert.equal(zonedTimeToUtc(s.date, s.time, "America/Chicago").toISOString(), "2026-07-01T23:00:00.000Z", "summer time");
});
