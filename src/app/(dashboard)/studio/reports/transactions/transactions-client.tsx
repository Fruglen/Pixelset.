"use client";

import { useMemo, useState } from "react";

interface Row {
  id: string;
  date: string;
  source: string;
  label: string;
  payer: string;
  method: string;
  amountCents: number;
  tipCents: number;
  feeCents: number;
  kind: "invoice" | "ledger";
}

function money(cents: number) {
  const sign = cents < 0 ? "-" : "";
  return `${sign}$${(Math.abs(cents) / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

const RANGES = [
  { id: "all", label: "All Time", days: 0 },
  { id: "7", label: "Last 7 days", days: 7 },
  { id: "30", label: "Last 30 days", days: 30 },
  { id: "90", label: "Last 90 days", days: 90 },
  { id: "365", label: "Last 12 months", days: 365 },
];

const TABS = ["All", "Payments", "Refunds", "Disputes"] as const;
type Tab = (typeof TABS)[number];

// GLE-216: Pixieset Transactions view (inventory §6e) over the manual-rails ledger.
export function TransactionsClient({ rows }: { rows: Row[] }) {
  const [range, setRange] = useState("all");
  const [tab, setTab] = useState<Tab>("All");

  const inRange = useMemo(() => {
    const days = RANGES.find((r) => r.id === range)?.days ?? 0;
    if (!days) return rows;
    const cutoff = Date.now() - days * 86400000;
    return rows.filter((r) => new Date(r.date).getTime() >= cutoff);
  }, [rows, range]);

  const totals = useMemo(() => {
    let volume = 0;
    let refunds = 0;
    let fees = 0;
    for (const r of inRange) {
      const v = r.amountCents + r.tipCents;
      if (v > 0) volume += v;
      else refunds += -v;
      fees += r.feeCents;
    }
    return { volume, fees, net: volume - refunds - fees };
  }, [inRange]);

  const visible = inRange.filter((r) => {
    const v = r.amountCents + r.tipCents;
    if (tab === "Payments") return v > 0;
    if (tab === "Refunds") return v < 0;
    if (tab === "Disputes") return false; // manual rails have no processor chargebacks
    return true;
  });

  function exportCsv() {
    const head = ["Date", "Type", "Source", "Description", "Payer", "Method", "Amount", "Tip", "Fee"];
    const lines = visible.map((r) =>
      [
        r.date.slice(0, 10),
        r.amountCents + r.tipCents < 0 ? "Refund" : "Payment",
        r.source,
        r.label,
        r.payer,
        r.method,
        (r.amountCents / 100).toFixed(2),
        (r.tipCents / 100).toFixed(2),
        (r.feeCents / 100).toFixed(2),
      ]
        .map((v) => `"${String(v).replace(/"/g, '""')}"`)
        .join(",")
    );
    const blob = new Blob([[head.join(","), ...lines].join("\n")], { type: "text/csv" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = "transactions.csv";
    a.click();
  }

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <h1 className="font-display text-2xl">Transactions</h1>
        <div className="flex items-center gap-2">
          <select className="input !py-1.5" value={range} onChange={(e) => setRange(e.target.value)} aria-label="Date range">
            {RANGES.map((r) => (
              <option key={r.id} value={r.id}>
                {r.label}
              </option>
            ))}
          </select>
          <button className="btn-secondary" onClick={exportCsv} disabled={visible.length === 0}>
            Export
          </button>
        </div>
      </div>

      <div className="grid sm:grid-cols-3 gap-3">
        <div className="card p-4">
          <p className="text-xs text-neutral-500">Total Volume</p>
          <p className="text-2xl font-display mt-1">{money(totals.volume)}</p>
        </div>
        <div className="card p-4">
          <p className="text-xs text-neutral-500">Net Volume</p>
          <p className="text-2xl font-display mt-1">{money(totals.net)}</p>
        </div>
        <div className="card p-4">
          <p className="text-xs text-neutral-500">Fees</p>
          <p className="text-2xl font-display mt-1">{money(totals.fees)}</p>
        </div>
      </div>

      <div className="border-b border-neutral-200 flex gap-5">
        {TABS.map((t) => (
          <button key={t} onClick={() => setTab(t)} className={`pb-2.5 text-sm ${tab === t ? "tab-active" : "tab-inactive"}`}>
            {t}
          </button>
        ))}
      </div>

      {visible.length === 0 ? (
        <div className="card p-10 text-center">
          <p className="font-medium">{tab === "Disputes" ? "No disputes" : tab === "Refunds" ? "No refunds yet" : "No transactions yet"}</p>
          <p className="text-sm text-neutral-500 mt-1">
            {tab === "Disputes"
              ? "Manual payments (Zelle, Cash App, Venmo, check) are sent to you directly, so there are no card chargebacks to manage here."
              : "Transactions will appear here once you start accepting payments."}
          </p>
        </div>
      ) : (
        <div className="card overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-xs uppercase tracking-wide text-neutral-400 border-b border-neutral-200">
                <th className="text-left px-4 py-2 font-medium">Date</th>
                <th className="text-left px-4 py-2 font-medium">Type</th>
                <th className="text-left px-4 py-2 font-medium">Description</th>
                <th className="text-left px-4 py-2 font-medium">Client</th>
                <th className="text-left px-4 py-2 font-medium">Method</th>
                <th className="text-right px-4 py-2 font-medium">Amount</th>
              </tr>
            </thead>
            <tbody>
              {visible.map((r) => {
                const v = r.amountCents + r.tipCents;
                return (
                  <tr key={`${r.kind}-${r.id}`} className="border-b border-neutral-100">
                    <td className="px-4 py-2 whitespace-nowrap">
                      {new Date(r.date).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })}
                    </td>
                    <td className="px-4 py-2">
                      <span className={`text-[11px] uppercase tracking-wide rounded px-1.5 py-0.5 ${v < 0 ? "bg-red-50 text-red-700" : "bg-emerald-50 text-emerald-700"}`}>
                        {v < 0 ? "Refund" : "Payment"}
                      </span>
                    </td>
                    <td className="px-4 py-2">
                      {r.label}
                      <span className="text-xs text-neutral-400"> · {r.source}</span>
                    </td>
                    <td className="px-4 py-2">{r.payer || "-"}</td>
                    <td className="px-4 py-2 capitalize">{r.method}</td>
                    <td className="px-4 py-2 text-right whitespace-nowrap">{money(v)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
