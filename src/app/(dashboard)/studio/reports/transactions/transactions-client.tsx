"use client";

import { useEffect, useMemo, useState } from "react";
import { fmtCurrency } from "@/lib/invoice-math";
import { useRouter } from "next/navigation";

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
  refundedCents?: number;
  status?: string;
  processor?: string;
  currency?: string;
}
interface Dispute {
  id: string;
  paymentLabel: string;
  amountCents: number;
  reason: string;
  status: string;
  processor: string;
  createdAt: string;
}
const DISPUTE_WORDS: Record<string, string> = { OPEN: "Needs your reply", EVIDENCE_SENT: "Evidence sent", WON: "Won", LOST: "Lost", ACCEPTED: "Accepted" };

function money(cents: number, currency = "USD") {
  return fmtCurrency(cents, currency);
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

// Payments, refunds and disputes. Refunds for card payments go back through
// Stripe; disputes arrive from Stripe by webhook or can be added by hand.
export function TransactionsClient({ rows }: { rows: Row[] }) {
  const router = useRouter();
  const [range, setRange] = useState("all");
  const [tab, setTab] = useState<Tab>("All");
  const [disputes, setDisputes] = useState<Dispute[]>([]);
  const [refunding, setRefunding] = useState<Row | null>(null);
  const [refundAmount, setRefundAmount] = useState("");
  const [refundReason, setRefundReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);

  async function loadDisputes() {
    const res = await fetch("/api/studio/payments/disputes").then((r) => r.json()).catch(() => null);
    setDisputes(res?.disputes ?? []);
  }
  useEffect(() => {
    loadDisputes();
  }, []);

  const refundable = (r: Row) => Math.max(0, r.amountCents + r.tipCents - (r.refundedCents ?? 0));

  async function refund(full: boolean) {
    if (!refunding) return;
    const cents = full ? null : Math.round((parseFloat(refundAmount.replace(",", ".")) || 0) * 100);
    if (!full && !(cents && cents > 0)) return setNote({ ok: false, text: "Enter the amount to refund." });
    setBusy(true);
    setNote(null);
    const res = await fetch("/api/studio/payments/refund", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ kind: refunding.kind, id: refunding.id, amountCents: cents, reason: refundReason }),
    });
    const data = await res.json().catch(() => ({}));
    setBusy(false);
    if (!res.ok) return setNote({ ok: false, text: data.error || "The refund did not go through. Nothing was changed." });
    setNote({ ok: true, text: `Refunded ${money(data.amountCents)}. ${data.viaProcessor ? "The money is going back to the client's card." : "This payment was not taken by card here, so return the money yourself."}` });
    setRefunding(null);
    setRefundAmount("");
    setRefundReason("");
    router.refresh();
  }

  async function setDisputeStatus(id: string, status: string) {
    await fetch("/api/studio/payments/disputes", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "status", id, status }) });
    loadDisputes();
  }

  const inRange = useMemo(() => {
    const days = RANGES.find((r) => r.id === range)?.days ?? 0;
    if (!days) return rows;
    const cutoff = Date.now() - days * 86400000;
    return rows.filter((r) => new Date(r.date).getTime() >= cutoff);
  }, [rows, range]);

  // Money in different currencies is never added together. The totals count
  // the currency most of the payments are in, and say so when there are others.
  const { mainCurrency, otherCurrencies } = useMemo(() => {
    const count = new Map<string, number>();
    for (const r of inRange) count.set(r.currency || "USD", (count.get(r.currency || "USD") ?? 0) + 1);
    const sorted = Array.from(count.entries()).sort((a, b) => b[1] - a[1]);
    return { mainCurrency: sorted[0]?.[0] ?? "USD", otherCurrencies: sorted.slice(1).map((x) => x[0]) };
  }, [inRange]);

  const totals = useMemo(() => {
    let volume = 0;
    let refunds = 0;
    let fees = 0;
    for (const r of inRange) {
      if ((r.currency || "USD") !== mainCurrency) continue;
      const v = r.amountCents + r.tipCents;
      if (v > 0) volume += v;
      else refunds += -v;
      fees += r.feeCents;
    }
    return { volume, fees, net: volume - refunds - fees };
  }, [inRange, mainCurrency]);

  const visible = inRange.filter((r) => {
    const v = r.amountCents + r.tipCents;
    if (tab === "Payments") return v > 0;
    if (tab === "Refunds") return v < 0;
    if (tab === "Disputes") return false; // disputes have their own list below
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
          <p className="text-2xl font-display mt-1">{money(totals.volume, mainCurrency)}</p>
        </div>
        <div className="card p-4">
          <p className="text-xs text-neutral-500">Net Volume</p>
          <p className="text-2xl font-display mt-1">{money(totals.net, mainCurrency)}</p>
        </div>
        <div className="card p-4">
          <p className="text-xs text-neutral-500">Fees</p>
          <p className="text-2xl font-display mt-1">{money(totals.fees, mainCurrency)}</p>
        </div>
      </div>
      {otherCurrencies.length > 0 ? (
        <p className="text-xs text-neutral-500" data-mixed-currency="1">
          These totals count your {mainCurrency} payments. Payments in {otherCurrencies.join(", ")} are in the list below with their own amounts and are not added in.
        </p>
      ) : null}

      <div className="border-b border-neutral-200 flex gap-5">
        {TABS.map((t) => (
          <button key={t} onClick={() => setTab(t)} className={`pb-2.5 text-sm ${tab === t ? "tab-active" : "tab-inactive"}`}>
            {t}
          </button>
        ))}
      </div>

      {note ? <p className={`text-sm ${note.ok ? "text-ok-600" : "text-red-600"}`} role="status">{note.text}</p> : null}

      {refunding ? (
        <div className="card p-4 space-y-3" role="dialog" aria-label="Refund a payment">
          <p className="text-sm font-medium">Refund: {refunding.label}</p>
          <p className="text-sm text-neutral-600">
            Up to {money(refundable(refunding), refunding.currency)} can be refunded.{" "}
            {refunding.processor === "Stripe" ? "It goes back to the card the client paid with." : "This payment was not taken by card here, so return the money yourself. This records it in your books."}
          </p>
          <div className="grid sm:grid-cols-2 gap-3">
            <div>
              <label className="label" htmlFor="tx-refund-amount">Amount for a part refund</label>
              <input id="tx-refund-amount" className="input" inputMode="decimal" placeholder="0.00" value={refundAmount} onChange={(e) => setRefundAmount(e.target.value)} />
            </div>
            <div>
              <label className="label" htmlFor="tx-refund-reason">Reason (optional)</label>
              <input id="tx-refund-reason" className="input" value={refundReason} onChange={(e) => setRefundReason(e.target.value)} />
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            <button className="btn-primary min-h-[44px]" disabled={busy} onClick={() => refund(false)}>{busy ? "Working..." : "Refund this amount"}</button>
            <button className="btn-secondary min-h-[44px]" disabled={busy} onClick={() => refund(true)}>Refund everything ({money(refundable(refunding), refunding.currency)})</button>
            <button className="btn-secondary min-h-[44px]" disabled={busy} onClick={() => setRefunding(null)}>Close</button>
          </div>
        </div>
      ) : null}

      {tab === "Disputes" && disputes.length > 0 ? (
        <div className="card divide-y divide-neutral-100">
          {disputes.map((d) => (
            <div key={d.id} className="p-4 flex flex-wrap items-center gap-3 text-sm">
              <div className="flex-1 min-w-[12rem]">
                <p className="font-medium">{d.paymentLabel} · {money(d.amountCents)}</p>
                <p className="text-neutral-600">{d.reason}</p>
                <p className="text-xs text-neutral-400">
                  {new Date(d.createdAt).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })}
                  {d.processor ? ` · ${d.processor}` : ""}
                </p>
              </div>
              <select className="input !w-48" aria-label="Dispute status" value={d.status} onChange={(e) => setDisputeStatus(d.id, e.target.value)}>
                {Object.entries(DISPUTE_WORDS).map(([k, v]) => (
                  <option key={k} value={k}>{v}</option>
                ))}
              </select>
            </div>
          ))}
          <p className="p-4 text-xs text-neutral-500">Card disputes from Stripe appear here by themselves. Send your evidence in your Stripe dashboard before the deadline, then update the status here.</p>
        </div>
      ) : visible.length === 0 ? (
        <div className="card p-10 text-center">
          <p className="font-medium">{tab === "Disputes" ? "No disputes" : tab === "Refunds" ? "No refunds yet" : "No transactions yet"}</p>
          <p className="text-sm text-neutral-500 mt-1">
            {tab === "Disputes"
              ? "When a client disputes a card payment with their bank, Stripe tells Pixora and it shows up here."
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
                <th className="px-4 py-2" />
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
                      <span className={`text-[11px] uppercase tracking-wide rounded px-1.5 py-0.5 ${v < 0 ? "bg-red-50 text-red-700" : "bg-ok-50 text-ok-700"}`}>
                        {v < 0 ? "Refund" : "Payment"}
                      </span>
                      {r.status === "REFUNDED" ? <span className="ml-1 text-[11px] uppercase tracking-wide rounded px-1.5 py-0.5 bg-neutral-100 text-neutral-600">Refunded</span> : null}
                      {r.status === "PARTIALLY_REFUNDED" ? <span className="ml-1 text-[11px] uppercase tracking-wide rounded px-1.5 py-0.5 bg-amber-50 text-amber-700">Part refunded</span> : null}
                      {r.status === "DISPUTED" ? <span className="ml-1 text-[11px] uppercase tracking-wide rounded px-1.5 py-0.5 bg-red-50 text-red-700">Disputed</span> : null}
                    </td>
                    <td className="px-4 py-2">
                      {r.label}
                      <span className="text-xs text-neutral-400"> · {r.source}</span>
                    </td>
                    <td className="px-4 py-2">{r.payer || "-"}</td>
                    <td className="px-4 py-2 capitalize">
                      {r.method}
                      {r.processor ? <span className="text-xs text-neutral-400 normal-case"> · {r.processor}</span> : null}
                    </td>
                    <td className="px-4 py-2 text-right whitespace-nowrap">{money(v, r.currency)}</td>
                    <td className="px-4 py-2 text-right">
                      {v > 0 && refundable(r) > 0 ? (
                        <button className="text-xs underline min-h-[44px]" onClick={() => { setRefunding(r); setNote(null); window.scrollTo({ top: 0, behavior: "smooth" }); }}>
                          Refund
                        </button>
                      ) : null}
                    </td>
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
