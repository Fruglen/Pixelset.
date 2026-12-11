"use client";

import { useEffect, useState } from "react";

const money = (c: number) => `$${(c / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

interface PayoutInfo {
  connected: boolean;
  mode: "test" | "live" | null;
  label: string;
  ownAccount: boolean;
  instantEnabled: boolean;
  balance: { availableCents: number; instantCents: number; pendingCents: number } | null;
  error?: string;
}
interface TaxInfo {
  connected: boolean;
  ownAccount?: boolean;
  forms: { id: string; type: string; year: string; status: string }[];
  note?: string;
}

// Card payouts (Stripe balance, instant payout) and 1099-K status.
export function PayoutPanel() {
  const [info, setInfo] = useState<PayoutInfo | null>(null);
  const [tax, setTax] = useState<TaxInfo | null>(null);
  const [amount, setAmount] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  async function load() {
    const [a, b] = await Promise.all([
      fetch("/api/studio/payments/payouts").then((r) => r.json()).catch(() => null),
      fetch("/api/studio/payments/tax-forms").then((r) => r.json()).catch(() => null),
    ]);
    setInfo(a);
    setTax(b);
  }
  useEffect(() => {
    load();
  }, []);

  async function payout() {
    const cents = Math.round((parseFloat(amount.replace(",", ".")) || 0) * 100);
    if (cents <= 0) return setMsg({ ok: false, text: "Enter the amount to pay out." });
    if (!confirm(`Send ${money(cents)} to your bank or debit card now? Stripe charges a fee for instant payouts.`)) return;
    setBusy(true);
    setMsg(null);
    const res = await fetch("/api/studio/payments/payouts", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ amountCents: cents }) });
    const data = await res.json().catch(() => ({}));
    setBusy(false);
    if (!res.ok) return setMsg({ ok: false, text: data.error || "The payout did not start." });
    setMsg({ ok: true, text: `Payout started. Stripe says: ${data.status || "in transit"}.` });
    setAmount("");
    load();
  }

  if (!info) return <div className="card p-4 text-sm text-neutral-500">Checking card payouts...</div>;
  return (
    <div className="grid md:grid-cols-2 gap-3">
      <div className="card p-4 space-y-3" id="instant-payouts">
        <div className="flex items-center justify-between gap-2">
          <p className="text-sm font-medium">Card payouts</p>
          <span data-payments-status={info.mode ?? "none"} className={`text-xs px-2 py-0.5 rounded-full ${info.mode === "live" ? "bg-emerald-50 text-emerald-700" : info.mode === "test" ? "bg-sky-50 text-sky-700" : "bg-amber-50 text-amber-800"}`}>
            {info.label}
          </span>
        </div>
        {!info.connected ? (
          <p className="text-sm text-neutral-600">Payments not connected yet. Once the Stripe keys are added, card payments are paid out to your bank by Stripe and your balance shows here.</p>
        ) : !info.ownAccount ? (
          <p className="text-sm text-neutral-600">Card payments Pixora handles for you are paid out on Stripe&apos;s normal schedule. Instant payouts need your own connected Stripe account (Studio settings).</p>
        ) : info.balance ? (
          <>
            <dl className="grid grid-cols-3 gap-2 text-sm">
              <div><dt className="text-xs text-neutral-500">Available</dt><dd className="font-medium">{money(info.balance.availableCents)}</dd></div>
              <div><dt className="text-xs text-neutral-500">On the way</dt><dd className="font-medium">{money(info.balance.pendingCents)}</dd></div>
              <div><dt className="text-xs text-neutral-500">Instant</dt><dd className="font-medium">{money(info.balance.instantCents)}</dd></div>
            </dl>
            {info.instantEnabled ? (
              <div className="flex flex-wrap items-end gap-2">
                <div>
                  <label className="label" htmlFor="payout-amount">Instant payout amount</label>
                  <input id="payout-amount" className="input !w-36" inputMode="decimal" placeholder="0.00" value={amount} onChange={(e) => setAmount(e.target.value)} />
                </div>
                <button type="button" className="btn-primary min-h-[44px]" disabled={busy} onClick={payout}>
                  {busy ? "Starting..." : "Pay out now"}
                </button>
              </div>
            ) : (
              <p className="text-xs text-neutral-500">Instant payouts are not switched on yet. Your balance is paid out on Stripe&apos;s normal schedule.</p>
            )}
          </>
        ) : (
          <p className="text-sm text-neutral-600">Stripe could not show your balance right now.</p>
        )}
        {msg ? <p className={`text-sm ${msg.ok ? "text-emerald-600" : "text-red-600"}`} role="status">{msg.text}</p> : null}
      </div>

      <div className="card p-4 space-y-2" id="tax-forms">
        <p className="text-sm font-medium">1099-K tax forms (US)</p>
        <p className="text-xs text-neutral-500">Stripe prepares and files the 1099-K when your card payments pass the IRS threshold. Pixora shows the status Stripe reports. It is not tax advice.</p>
        {tax && tax.forms.length > 0 ? (
          <ul className="divide-y divide-neutral-100 text-sm">
            {tax.forms.map((f) => (
              <li key={f.id} className="py-2 flex justify-between gap-3">
                <span>{f.type} {f.year}</span>
                <span className="text-neutral-600 capitalize">{f.status.replace(/_/g, " ")}</span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-neutral-600">{tax?.note || "No tax forms yet."}</p>
        )}
        {tax && tax.forms.length > 0 ? <p className="text-xs text-neutral-500">Download the form itself from your Stripe dashboard or the email Stripe sends you.</p> : null}
      </div>
    </div>
  );
}
