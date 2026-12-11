import Link from "next/link";
import { requirePageUser } from "@/lib/auth";
import { getStoreProfile } from "@/lib/store";
import { formatStoreMoney } from "@/lib/store-rates";
import { taxPeriod, taxReport } from "@/lib/store-tax";

export const dynamic = "force-dynamic";

// Store build (S50): tax collected, grouped by where the buyer is, for filing.
const PERIODS = [
  ["this-month", "This month"],
  ["last-month", "Last month"],
  ["this-quarter", "This quarter"],
  ["last-quarter", "Last quarter"],
  ["this-year", "This year"],
  ["last-year", "Last year"],
] as const;

export default async function TaxReportPage(
  props: { searchParams: Promise<{ period?: string; from?: string; to?: string }> }
) {
  const searchParams = await props.searchParams;
  const user = await requirePageUser();
  const profile = await getStoreProfile(user.id);
  const period = PERIODS.some(([id]) => id === searchParams.period) ? String(searchParams.period) : "this-quarter";
  const custom = /^\d{4}-\d{2}-\d{2}$/.test(searchParams.from ?? "") && /^\d{4}-\d{2}-\d{2}$/.test(searchParams.to ?? "");
  const range = custom
    ? { from: new Date(`${searchParams.from}T00:00:00`), to: new Date(new Date(`${searchParams.to}T00:00:00`).getTime() + 86400000), label: `${searchParams.from} to ${searchParams.to}` }
    : taxPeriod(period);
  const report = await taxReport(user.id, range.from, range.to);
  const money = (c: number) => formatStoreMoney(c, profile.currency);
  const qs = custom ? `from=${searchParams.from}&to=${searchParams.to}` : `period=${period}`;
  const source: Record<string, string> = { STRIPE: "Worked out by Stripe Tax", TABLE: "Built in rate table", MANUAL: "Your own rates", manual: "Your own rates" };

  return (
    <div className="max-w-4xl space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <Link href="/store/taxes" className="text-sm text-neutral-500 hover:text-neutral-900">
            ← Taxes
          </Link>
          <h2 className="font-display text-xl mt-1">Tax report</h2>
          <p className="text-sm text-neutral-500">{range.label} · paid store orders, by where the buyer is.</p>
        </div>
        <a className="btn-primary min-h-[44px] inline-flex items-center justify-center" href={`/api/store/tax-report?${qs}`} data-testid="tax-report-csv">
          Download spreadsheet
        </a>
      </div>

      <div className="flex gap-2 overflow-x-auto pb-1">
        {PERIODS.map(([id, label]) => (
          <Link key={id} href={`/store/taxes/report?period=${id}`} className={`min-h-[44px] inline-flex items-center px-3 rounded border text-sm whitespace-nowrap ${!custom && period === id ? "bg-neutral-900 text-white border-neutral-900" : "border-neutral-300"}`}>
            {label}
          </Link>
        ))}
      </div>
      <form className="flex flex-wrap items-end gap-2 text-sm" method="get">
        <div>
          <label className="label">From</label>
          <input className="input" type="date" name="from" defaultValue={custom ? searchParams.from : ""} required />
        </div>
        <div>
          <label className="label">To</label>
          <input className="input" type="date" name="to" defaultValue={custom ? searchParams.to : ""} required />
        </div>
        <button className="btn-secondary min-h-[44px]">Show these dates</button>
      </form>

      <div className="grid grid-cols-2 md:grid-cols-4 gap-3" data-testid="tax-report-totals">
        {[
          ["Tax to remit", money(report.totals.netTaxCents)],
          ["Tax collected", money(report.totals.taxCents)],
          ["Tax refunded", money(report.totals.refundedTaxCents)],
          ["Taxable sales", money(report.totals.salesCents)],
        ].map(([label, value]) => (
          <div key={label} className="card p-3">
            <p className="text-xs text-neutral-500">{label}</p>
            <p className="text-lg font-medium">{value}</p>
          </div>
        ))}
      </div>

      {report.rows.length === 0 ? (
        <p className="text-sm text-neutral-400">No paid orders in these dates.</p>
      ) : (
        <>
          {/* Phone: one card per place. Wider screens: a table. */}
          <div className="md:hidden space-y-2">
            {report.rows.map((r) => (
              <div key={r.key} className="card p-3 text-sm">
                <div className="flex justify-between font-medium">
                  <span>{r.place}</span>
                  <span>{money(r.netTaxCents)}</span>
                </div>
                <p className="text-xs text-neutral-500 mt-1">
                  {r.orders} order{r.orders === 1 ? "" : "s"} · sales {money(r.salesCents)} · shipping {money(r.shippingCents)}
                  {r.refundedTaxCents ? ` · ${money(r.refundedTaxCents)} tax refunded` : ""}
                </p>
              </div>
            ))}
          </div>
          <div className="hidden md:block card overflow-x-auto">
            <table className="w-full text-sm" data-testid="tax-report-table">
              <thead>
                <tr className="text-left text-xs text-neutral-500 border-b border-neutral-100">
                  <th className="px-4 py-2">Place</th>
                  <th className="px-4 py-2 text-right">Orders</th>
                  <th className="px-4 py-2 text-right">Sales</th>
                  <th className="px-4 py-2 text-right">Shipping</th>
                  <th className="px-4 py-2 text-right">Tax collected</th>
                  <th className="px-4 py-2 text-right">Refunded</th>
                  <th className="px-4 py-2 text-right">Net tax</th>
                </tr>
              </thead>
              <tbody>
                {report.rows.map((r) => (
                  <tr key={r.key} className="border-b border-neutral-50">
                    <td className="px-4 py-2">{r.place}</td>
                    <td className="px-4 py-2 text-right">{r.orders}</td>
                    <td className="px-4 py-2 text-right">{money(r.salesCents)}</td>
                    <td className="px-4 py-2 text-right">{money(r.shippingCents)}</td>
                    <td className="px-4 py-2 text-right">{money(r.taxCents)}</td>
                    <td className="px-4 py-2 text-right">{money(r.refundedTaxCents)}</td>
                    <td className="px-4 py-2 text-right font-medium">{money(r.netTaxCents)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}

      <div className="text-xs text-neutral-500 space-y-1">
        <p>
          {report.orderCount} paid order{report.orderCount === 1 ? "" : "s"} in these dates, {report.untaxedOrders} with no tax charged.
        </p>
        {Object.entries(report.bySource).map(([k, v]) => (
          <p key={k}>
            {source[k] ?? k}: {money(v)}
          </p>
        ))}
        <p>Refunded tax is the tax share of each refund. Orders you bought at cost for yourself are left out.</p>
      </div>
    </div>
  );
}
