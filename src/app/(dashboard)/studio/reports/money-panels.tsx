"use client";

import { useMemo } from "react";

interface Row {
  id: string;
  date: string;
  source: string;
  label: string;
  method: string;
  amountCents: number;
  tipCents: number;
}

function money(cents: number) {
  return `$${(cents / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

// Payment summary for manual rails (Zelle, Cash App, Venmo).
// No processor fees, no weekly payouts, no batching — payments go direct to your
// account and you confirm them here when received.
export function PaymentSummaryPanel({ rows }: { rows: Row[] }) {
  const { total, refunded, byMethod } = useMemo(() => {
    let totalCents = 0;
    let refundedCents = 0;
    const methods = new Map<string, number>();
    for (const r of rows) {
      const v = r.amountCents + r.tipCents;
      if (v > 0) {
        totalCents += v;
        const m = r.method || "Other";
        methods.set(m, (methods.get(m) ?? 0) + v);
      } else {
        refundedCents += -v;
      }
    }
    const methodList = Array.from(methods.entries())
      .sort((a, b) => b[1] - a[1])
      .map(([method, cents]) => ({ method, cents }));
    return { total: totalCents, refunded: refundedCents, byMethod: methodList };
  }, [rows]);

  return (
    <section className="space-y-4">
      <h2 className="font-display text-lg">Payment summary</h2>
      <p className="text-sm text-neutral-500 max-w-2xl">
        Confirmed payments by method. With manual payment rails (Zelle, Cash App, Venmo), funds arrive in your account directly — no processor fees, no payout delays.
      </p>
      <div className="grid md:grid-cols-3 gap-3">
        <div className="card p-4">
          <p className="text-xs text-neutral-500">Total confirmed</p>
          <p className="text-2xl font-display mt-1">{money(total)}</p>
          <p className="text-xs text-neutral-400 mt-1">Confirmed as received by you</p>
        </div>
        <div className="card p-4">
          <p className="text-xs text-neutral-500">Refunded</p>
          <p className="text-2xl font-display mt-1">{money(refunded)}</p>
        </div>
        <div className="card p-4">
          <p className="text-xs text-neutral-500">By method</p>
          {byMethod.length === 0 ? (
            <p className="text-sm text-neutral-400 mt-2">No payments yet</p>
          ) : (
            <div className="space-y-1 mt-2 text-sm">
              {byMethod.map((m) => (
                <div key={m.method} className="flex justify-between text-neutral-600">
                  <span className="capitalize">{m.method}</span>
                  <span>{money(m.cents)}</span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </section>
  );
}

// Legacy export names for backwards compatibility
export const PayoutsPanel = PaymentSummaryPanel;
export const DisputesPanel = () => null; // Removed: disputes are for processor chargebacks, not manual rails
