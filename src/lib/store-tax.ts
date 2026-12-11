import { db } from "./db";
import { StripeError, stripeRequest } from "./processors";
import { TAX_REGIONS, regionName } from "./store-rates";

// Store build 2026-12-11 (S49, S50): automatic sales tax through Stripe Tax,
// and the store tax report.
//
// With STRIPE_SECRET_KEY set and STRIPE_TAX_ENABLED=1, a store whose tax mode
// is "STRIPE" asks Stripe Tax for the exact tax on each cart (state, county,
// city and district rates for the buyer's full address, and product-specific
// rules). When the order is paid, the calculation is filed as a Stripe Tax
// transaction so Stripe's own tax reports and filings match. Without the key
// the store falls back to Pixora's built-in state table and says so.

export function stripeTaxReady(): boolean {
  return !!process.env.STRIPE_SECRET_KEY && process.env.STRIPE_TAX_ENABLED === "1";
}

export const STRIPE_TAX_NOT_READY = "Automatic sales tax is not connected yet";

// Stripe product tax codes: physical goods, and digital photos delivered electronically.
const TAX_CODE_GOODS = "txcd_99999999";
const TAX_CODE_DIGITAL_PHOTO = "txcd_10501000";
const TAX_CODE_SHIPPING = "txcd_92010001";

export interface TaxQuoteLine {
  reference: string;
  amountCents: number; // line total after discount
  digital: boolean;
}

export interface TaxQuote {
  ok: true;
  taxCents: number;
  calcId: string;
  label: string;
  ratePct: number;
}

/**
 * Ask Stripe Tax what to charge. Amounts are tax-exclusive. Returns an error
 * (never a guess) when Stripe cannot work it out, so checkout can fall back.
 */
export async function stripeTaxQuote(opts: {
  currency: string;
  lines: TaxQuoteLine[];
  shippingCents: number;
  address: { line1?: string; city?: string; region?: string; postal?: string; country: string };
  stripeAccount?: string;
}): Promise<TaxQuote | { error: string }> {
  if (!stripeTaxReady()) return { error: STRIPE_TAX_NOT_READY };
  const lines = opts.lines.filter((l) => l.amountCents > 0);
  if (!opts.address.country) return { error: "Enter your address to calculate tax" };
  if (lines.length === 0) return { ok: true, taxCents: 0, calcId: "", label: "Tax", ratePct: 0 };
  try {
    const calc = await stripeRequest(
      "tax/calculations",
      {
        currency: (opts.currency || "usd").toLowerCase(),
        line_items: lines.map((l) => ({ amount: l.amountCents, reference: l.reference.slice(0, 200), tax_behavior: "exclusive", tax_code: l.digital ? TAX_CODE_DIGITAL_PHOTO : TAX_CODE_GOODS })),
        ...(opts.shippingCents > 0 ? { shipping_cost: { amount: opts.shippingCents, tax_behavior: "exclusive", tax_code: TAX_CODE_SHIPPING } } : {}),
        customer_details: {
          address: {
            ...(opts.address.line1 ? { line1: opts.address.line1 } : {}),
            ...(opts.address.city ? { city: opts.address.city } : {}),
            ...(opts.address.region ? { state: opts.address.region } : {}),
            ...(opts.address.postal ? { postal_code: opts.address.postal } : {}),
            country: opts.address.country,
          },
          address_source: "shipping",
        },
      },
      { stripeAccount: opts.stripeAccount }
    );
    const taxCents = typeof calc.tax_amount_exclusive === "number" ? calc.tax_amount_exclusive : 0;
    const base = lines.reduce((s, l) => s + l.amountCents, 0) + Math.max(0, opts.shippingCents);
    const ratePct = base > 0 ? Math.round((taxCents / base) * 100000) / 1000 : 0;
    const where = opts.address.region ? regionName(opts.address.country, opts.address.region) : opts.address.country;
    return { ok: true, taxCents, calcId: String(calc.id ?? ""), ratePct, label: taxCents > 0 ? `${where} sales tax (${ratePct}%)` : `No sales tax due in ${where}` };
  } catch (e) {
    return { error: e instanceof StripeError ? e.message : "Stripe Tax could not be reached" };
  }
}

/** File a paid order's tax calculation with Stripe Tax. Safe to call twice. */
export async function recordStripeTax(orderId: string): Promise<string> {
  const order = await db.order.findUnique({ where: { id: orderId } });
  if (!order || !order.taxCalcId || order.taxTxnId || !stripeTaxReady()) return "";
  try {
    const { chargeSetup } = await import("./pay-settle");
    const setup = await chargeSetup(order.userId);
    const txn = await stripeRequest("tax/transactions/create_from_calculation", { calculation: order.taxCalcId, reference: `${order.number}-${order.id.slice(-6)}`, metadata: { orderId: order.id } }, { stripeAccount: setup.stripeAccount || undefined, idempotencyKey: `tax-${order.id}` });
    const id = String(txn.id ?? "");
    if (id) await db.order.update({ where: { id: order.id }, data: { taxTxnId: id } });
    return id;
  } catch {
    return ""; // the order is still paid; the report shows it as "not filed with Stripe yet"
  }
}

// ---------------------------------------------------------------- tax report (S50)

export interface TaxReportRow {
  key: string;
  country: string;
  region: string;
  place: string;
  orders: number;
  salesCents: number; // goods after discounts, before shipping and tax
  shippingCents: number;
  taxCents: number;
  refundedTaxCents: number; // share of refunds that was tax
  netTaxCents: number;
}

export interface TaxReport {
  from: string;
  to: string;
  rows: TaxReportRow[];
  totals: Omit<TaxReportRow, "key" | "country" | "region" | "place">;
  untaxedOrders: number;
  orderCount: number;
  bySource: Record<string, number>;
}

export function taxPeriod(period: string, now = new Date()): { from: Date; to: Date; label: string } {
  const y = now.getFullYear();
  const m = now.getMonth();
  const q = Math.floor(m / 3);
  if (period === "last-month") return { from: new Date(y, m - 1, 1), to: new Date(y, m, 1), label: "Last month" };
  if (period === "this-quarter") return { from: new Date(y, q * 3, 1), to: new Date(y, q * 3 + 3, 1), label: "This quarter" };
  if (period === "last-quarter") return { from: new Date(y, q * 3 - 3, 1), to: new Date(y, q * 3, 1), label: "Last quarter" };
  if (period === "this-year") return { from: new Date(y, 0, 1), to: new Date(y + 1, 0, 1), label: "This year" };
  if (period === "last-year") return { from: new Date(y - 1, 0, 1), to: new Date(y, 0, 1), label: "Last year" };
  return { from: new Date(y, m, 1), to: new Date(y, m + 1, 1), label: "This month" };
}

/** Pure: roll paid orders up by where the buyer is. */
export function buildTaxReport(
  orders: { totalCents: number; subtotalCents: number; discountCents: number; shippingCents: number; taxCents: number; giftCardCents: number; refundedCents: number; shippingCountry: string; shippingRegion: string; taxSource: string }[],
  from: Date,
  to: Date
): TaxReport {
  const map = new Map<string, TaxReportRow>();
  const bySource: Record<string, number> = {};
  let untaxed = 0;
  for (const o of orders) {
    const country = o.shippingCountry || "";
    const region = o.shippingRegion || "";
    const key = `${country}-${region}`;
    const place = !country ? "Location not given" : region ? `${regionName(country, region)}${TAX_REGIONS.some((r) => r.country === country && r.code === region) ? "" : `, ${country}`}` : country;
    const row = map.get(key) ?? { key, country, region, place, orders: 0, salesCents: 0, shippingCents: 0, taxCents: 0, refundedTaxCents: 0, netTaxCents: 0 };
    const charged = o.totalCents + o.giftCardCents; // what the order came to, however it was paid
    const refundedTax = charged > 0 && o.refundedCents > 0 ? Math.round((o.taxCents * Math.min(o.refundedCents, charged)) / charged) : 0;
    row.orders += 1;
    row.salesCents += o.subtotalCents - o.discountCents;
    row.shippingCents += o.shippingCents;
    row.taxCents += o.taxCents;
    row.refundedTaxCents += refundedTax;
    row.netTaxCents += o.taxCents - refundedTax;
    map.set(key, row);
    if (o.taxCents === 0) untaxed += 1;
    else bySource[o.taxSource || "manual"] = (bySource[o.taxSource || "manual"] ?? 0) + o.taxCents;
  }
  const rows = Array.from(map.values()).sort((a, b) => b.netTaxCents - a.netTaxCents || b.salesCents - a.salesCents);
  const totals = rows.reduce(
    (t, r) => ({ orders: t.orders + r.orders, salesCents: t.salesCents + r.salesCents, shippingCents: t.shippingCents + r.shippingCents, taxCents: t.taxCents + r.taxCents, refundedTaxCents: t.refundedTaxCents + r.refundedTaxCents, netTaxCents: t.netTaxCents + r.netTaxCents }),
    { orders: 0, salesCents: 0, shippingCents: 0, taxCents: 0, refundedTaxCents: 0, netTaxCents: 0 }
  );
  return { from: from.toISOString(), to: to.toISOString(), rows, totals, untaxedOrders: untaxed, orderCount: orders.length, bySource };
}

export async function taxReport(userId: string, from: Date, to: Date): Promise<TaxReport> {
  const orders = await db.order.findMany({
    where: { userId, status: { not: "CANCELLED" }, atCost: false, paymentStatus: { in: ["PAID", "PARTIALLY_REFUNDED", "REFUNDED"] }, OR: [{ paidAt: { gte: from, lt: to } }, { paidAt: null, createdAt: { gte: from, lt: to } }] },
    select: { totalCents: true, subtotalCents: true, discountCents: true, shippingCents: true, taxCents: true, giftCardCents: true, refundedCents: true, shippingCountry: true, shippingRegion: true, taxSource: true },
  });
  return buildTaxReport(orders, from, to);
}

export function taxReportCsv(r: TaxReport): string {
  const d = (c: number) => (c / 100).toFixed(2);
  const esc = (s: string) => (/[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s);
  const lines = [["Place", "Country", "State or province", "Orders", "Sales", "Shipping", "Tax collected", "Tax refunded", "Net tax"].join(",")];
  for (const x of r.rows) lines.push([esc(x.place), x.country, x.region, String(x.orders), d(x.salesCents), d(x.shippingCents), d(x.taxCents), d(x.refundedTaxCents), d(x.netTaxCents)].join(","));
  lines.push(["Total", "", "", String(r.totals.orders), d(r.totals.salesCents), d(r.totals.shippingCents), d(r.totals.taxCents), d(r.totals.refundedTaxCents), d(r.totals.netTaxCents)].join(","));
  return lines.join("\n");
}
