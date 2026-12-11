// Invoice money and date rules, with no database access so they can be unit
// tested and shared by the server and the editor in the browser.
// Every amount is a whole number of the currency's smallest unit (cents).

// ---------------------------------------------------------------- currency

export interface CurrencyInfo {
  code: string;
  label: string;
  /** Smallest card payment Stripe accepts, in cents. */
  minChargeCents: number;
}

export const INVOICE_CURRENCIES: CurrencyInfo[] = [
  { code: "USD", label: "US dollar", minChargeCents: 50 },
  { code: "CAD", label: "Canadian dollar", minChargeCents: 50 },
  { code: "EUR", label: "Euro", minChargeCents: 50 },
  { code: "GBP", label: "British pound", minChargeCents: 30 },
  { code: "AUD", label: "Australian dollar", minChargeCents: 50 },
  { code: "NZD", label: "New Zealand dollar", minChargeCents: 50 },
];

export function isInvoiceCurrency(v: unknown): v is string {
  return typeof v === "string" && INVOICE_CURRENCIES.some((c) => c.code === v.toUpperCase());
}

/** A supported currency code, or USD when the value is missing or unknown. */
export function cleanCurrency(v: unknown): string {
  return isInvoiceCurrency(v) ? v.toUpperCase() : "USD";
}

export function currencyInfo(code: string): CurrencyInfo {
  return INVOICE_CURRENCIES.find((c) => c.code === cleanCurrency(code)) ?? INVOICE_CURRENCIES[0];
}

// The symbol always says which dollar it is, so a client in Toronto and a
// photographer in Dallas read the same amount the same way.
const SYMBOL: Record<string, string> = { USD: "$", CAD: "CA$", EUR: "€", GBP: "£", AUD: "A$", NZD: "NZ$" };

/** "$1,234.50", "CA$1,234.50", "€1,234.50", "-£5.00". Always two decimals. */
export function fmtCurrency(cents: number, currency = "USD"): string {
  const code = cleanCurrency(currency);
  const n = Math.round(Number(cents) || 0);
  const sign = n < 0 ? "-" : "";
  const abs = Math.abs(n);
  const whole = Math.floor(abs / 100).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  const dec = String(abs % 100).padStart(2, "0");
  return `${sign}${SYMBOL[code]}${whole}.${dec}`;
}

/** The bare symbol for input labels, e.g. "CA$". */
export function currencySymbol(currency = "USD"): string {
  return SYMBOL[cleanCurrency(currency)];
}

// ---------------------------------------------------------------- tax

export interface TaxLine {
  name: string;
  ratePct: number;
}

export interface InvoiceLine {
  description: string;
  qty: number;
  unitCents: number;
  /** false = this line is not taxed. Missing means taxed. */
  taxable?: boolean;
}

const round4 = (n: number) => Math.round(n * 10000) / 10000;

export function cleanTaxLines(input: unknown): TaxLine[] {
  if (!Array.isArray(input)) return [];
  const out: TaxLine[] = [];
  for (const raw of input) {
    const r = (raw ?? {}) as Record<string, unknown>;
    const ratePct = round4(Number(r.ratePct));
    if (!Number.isFinite(ratePct) || ratePct <= 0 || ratePct > 100) continue;
    out.push({ name: String(r.name ?? "").trim().slice(0, 40) || "Tax", ratePct });
    if (out.length >= 5) break;
  }
  return out;
}

/** The tax rates on an invoice. Older invoices only have one plain rate. */
export function parseTaxLines(json: string | null | undefined, legacyRate = 0): TaxLine[] {
  let lines: TaxLine[] = [];
  try {
    lines = cleanTaxLines(JSON.parse(json || "[]"));
  } catch {
    lines = [];
  }
  if (lines.length === 0 && legacyRate > 0) return [{ name: "Tax", ratePct: round4(legacyRate) }];
  return lines;
}

export function totalTaxRate(lines: TaxLine[]): number {
  return round4(lines.reduce((s, l) => s + l.ratePct, 0));
}

export const lineAmount = (it: { qty: number; unitCents: number }) => Math.round(it.qty * it.unitCents);

/**
 * The part of an invoice that tax is charged on: the taxed lines, less their
 * share of the discount. A discount is spread over every line in proportion
 * to its amount, so a discount never lowers tax on lines that were not taxed.
 */
export function taxableBaseCents(items: InvoiceLine[], discountCents: number): number {
  const subtotal = items.reduce((s, it) => s + lineAmount(it), 0);
  const taxed = items.reduce((s, it) => s + (it.taxable === false ? 0 : lineAmount(it)), 0);
  if (subtotal <= 0 || taxed <= 0) return 0;
  const share = taxed === subtotal ? discountCents : Math.round((discountCents * taxed) / subtotal);
  return Math.max(0, taxed - share);
}

export function discountCents(subtotal: number, discountType: string, discountValue: number): number {
  let d = 0;
  if (discountType === "PERCENT") d = Math.round((subtotal * discountValue) / 100);
  else if (discountType === "FIXED") d = Math.round(discountValue);
  return Math.max(0, Math.min(d, subtotal));
}

export interface InvoiceTotals {
  subtotal: number;
  discount: number;
  taxableBase: number;
  /** One row per tax rate. The rows always add up to `tax`. */
  taxes: { name: string; ratePct: number; cents: number }[];
  tax: number;
  tip: number;
  total: number;
}

/**
 * Invoice totals. Tax is worked out once on the taxable base at the combined
 * rate and rounded to the cent, then shared between the rates (largest
 * remainder first) so the rows on the invoice add up exactly to the tax
 * charged. Rates are not compounded.
 */
export function invoiceTotals(opts: {
  items: InvoiceLine[];
  taxLines: TaxLine[];
  discountType: string;
  discountValue: number;
  tipCents?: number;
}): InvoiceTotals {
  const subtotal = opts.items.reduce((s, it) => s + lineAmount(it), 0);
  const discount = discountCents(subtotal, opts.discountType, opts.discountValue);
  const taxableBase = taxableBaseCents(opts.items, discount);
  const rate = totalTaxRate(opts.taxLines);
  const tax = Math.round((taxableBase * rate) / 100);
  const exact = opts.taxLines.map((l) => (taxableBase * l.ratePct) / 100);
  const cents = exact.map((x) => Math.floor(x));
  let left = tax - cents.reduce((s, c) => s + c, 0);
  const order = exact.map((x, i) => ({ i, frac: x - Math.floor(x) })).sort((a, b) => b.frac - a.frac || a.i - b.i);
  for (let k = 0; left > 0 && order.length > 0; k++, left--) cents[order[k % order.length].i]++;
  const tip = Math.max(0, Math.round(opts.tipCents || 0));
  return {
    subtotal,
    discount,
    taxableBase,
    taxes: opts.taxLines.map((l, i) => ({ name: l.name, ratePct: l.ratePct, cents: cents[i] })),
    tax,
    tip,
    total: subtotal - discount + tax + tip,
  };
}

/** "GST (5%)" */
export function taxLabel(l: { name: string; ratePct: number }): string {
  return `${l.name} (${l.ratePct}%)`;
}

// ---------------------------------------------------------------- due dates

export const PAYMENT_TERMS: { id: string; label: string; days: number }[] = [
  { id: "RECEIPT", label: "Due when sent", days: 0 },
  { id: "NET7", label: "7 days after sending", days: 7 },
  { id: "NET15", label: "15 days after sending", days: 15 },
  { id: "NET30", label: "30 days after sending", days: 30 },
  { id: "NET45", label: "45 days after sending", days: 45 },
  { id: "NET60", label: "60 days after sending", days: 60 },
];

export function cleanTerms(v: unknown): string {
  return PAYMENT_TERMS.some((t) => t.id === v) ? String(v) : "";
}

/** The calendar day (YYYY-MM-DD) an invoice sent on `sentDay` falls due under the terms. */
export function termsDueDay(terms: string, sentDay: string): string | null {
  const t = PAYMENT_TERMS.find((x) => x.id === terms);
  if (!t || !/^\d{4}-\d{2}-\d{2}$/.test(sentDay)) return null;
  const d = new Date(`${sentDay}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + t.days);
  return d.toISOString().slice(0, 10);
}

export function termsLabel(terms: string): string {
  return PAYMENT_TERMS.find((x) => x.id === terms)?.label ?? "On a set date";
}

// ---------------------------------------------------------------- reminders

export const DAY_MS = 86_400_000;

export function cleanOffsets(input: unknown): number[] {
  const arr = Array.isArray(input) ? input : [];
  return Array.from(new Set(arr.map((n) => Math.round(Number(n))).filter((n) => Number.isFinite(n) && n >= -60 && n <= 120))).sort((a, b) => a - b);
}

export function parseOffsets(json: string | null | undefined): number[] {
  try {
    return cleanOffsets(JSON.parse(json || "[]"));
  } catch {
    return [];
  }
}

/**
 * Which reminder to email now for one payment, if any.
 * `dueAt` is the moment reminders for the due day go out. Offsets are days
 * before (negative), on (0) or after (positive) that day. Only the latest
 * reminder that has come due is sent; older ones that were missed are marked
 * as done with it, so a client never gets a burst of late emails. Reminders
 * whose time passed more than a day before the invoice was sent are skipped.
 */
export function reminderDue(opts: { schedule: number[]; done: number[]; dueAt: number; sentAt: number; now: number }): { offset: number; markDone: number[] } | null {
  const come = opts.schedule.filter((o) => opts.dueAt + o * DAY_MS <= opts.now && opts.dueAt + o * DAY_MS >= opts.sentAt - DAY_MS);
  const pending = come.filter((o) => !opts.done.includes(o));
  if (pending.length === 0) return null;
  return { offset: pending[pending.length - 1], markDone: Array.from(new Set([...opts.done, ...pending])).sort((a, b) => a - b) };
}

export function offsetLabel(offset: number): string {
  if (offset === 0) return "On the due date";
  const n = Math.abs(offset);
  return `${n} day${n === 1 ? "" : "s"} ${offset < 0 ? "before" : "after"}`;
}

// ---------------------------------------------------------------- header fields

export interface StudioInvoiceField {
  id: string;
  label: string;
  /** Printed on every invoice, or the starting value when perInvoice is on. */
  value: string;
  /** true = filled in on each invoice (a PO number, a job reference). */
  perInvoice: boolean;
}

export const MAX_INVOICE_FIELDS = 8;

export function cleanStudioFields(input: unknown): StudioInvoiceField[] {
  if (!Array.isArray(input)) return [];
  const out: StudioInvoiceField[] = [];
  const seen = new Set<string>();
  for (const raw of input) {
    const r = (raw ?? {}) as Record<string, unknown>;
    const label = String(r.label ?? "").trim().slice(0, 40);
    if (!label) continue;
    let id = String(r.id ?? "").replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 24);
    if (!id || seen.has(id)) id = `f${out.length + 1}${Math.abs(hash(label))}`.slice(0, 24);
    seen.add(id);
    out.push({ id, label, value: String(r.value ?? "").trim().slice(0, 120), perInvoice: r.perInvoice === true });
    if (out.length >= MAX_INVOICE_FIELDS) break;
  }
  return out;
}

function hash(s: string): number {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0;
  return h;
}

export function parseStudioFields(json: string | null | undefined): StudioInvoiceField[] {
  try {
    return cleanStudioFields(JSON.parse(json || "[]"));
  } catch {
    return [];
  }
}

export function parseFieldValues(json: string | null | undefined): Record<string, string> {
  try {
    const v = JSON.parse(json || "{}");
    if (!v || typeof v !== "object" || Array.isArray(v)) return {};
    const out: Record<string, string> = {};
    for (const [k, val] of Object.entries(v as Record<string, unknown>)) out[k.slice(0, 24)] = String(val ?? "").trim().slice(0, 120);
    return out;
  } catch {
    return {};
  }
}

/**
 * The header lines to print on one invoice: the studio's fields with this
 * invoice's own values where a field is filled in per invoice. Empty ones are
 * left off. The older single "Tax ID" setting is kept unless the studio has
 * made its own tax ID field.
 */
export function invoiceHeaderLines(fields: StudioInvoiceField[], values: Record<string, string>, legacyTaxId = ""): { label: string; value: string }[] {
  const out: { label: string; value: string }[] = [];
  const hasTaxField = fields.some((f) => /tax\s*(id|number|no)/i.test(f.label));
  if (legacyTaxId.trim() && !hasTaxField) out.push({ label: "Tax ID", value: legacyTaxId.trim() });
  for (const f of fields) {
    const value = (f.perInvoice ? values[f.id] ?? f.value : f.value).trim();
    if (value) out.push({ label: f.label, value });
  }
  return out;
}

// ---------------------------------------------------------------- scheduled send

/** "2026-12-20T09:30" as typed into a date and time box, or null. */
export function splitLocalDateTime(v: unknown): { date: string; time: string } | null {
  if (typeof v !== "string") return null;
  const m = v.trim().match(/^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2})(?::\d{2})?$/);
  if (!m) return null;
  const [h, min] = m[2].split(":").map(Number);
  if (h > 23 || min > 59) return null;
  const d = new Date(`${m[1]}T00:00:00Z`);
  if (isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== m[1]) return null;
  return { date: m[1], time: `${m[2]}:00` };
}
