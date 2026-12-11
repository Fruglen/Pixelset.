"use client";

import { useState } from "react";

import { currencySymbol, fmtCurrency } from "@/lib/invoice-math";

interface Inst {
  id: string;
  label: string;
  dueDate: string;
  overdue: boolean;
  amountCents: number;
  paid: boolean;
  paidAt: string;
  method: string;
}

export function PayClient({
  token,
  status,
  totalCents,
  installments,
  payMethods,
  tipsEnabled = true,
  currency = "USD",
}: {
  currency?: string;
  tipsEnabled?: boolean;
  token: string;
  status: string;
  totalCents: number;
  installments: Inst[];
  payMethods: {
    stripe: boolean;
    paypal: boolean;
    manual: boolean;
    manualInstructions: string;
    live?: { stripeLive: boolean; paypalLive: boolean; wallets: string[]; bnpl: string[] };
  };
}) {
  // GLE-134: only a connected processor can take a payment on this page.
  const money = (cents: number) => fmtCurrency(cents, currency);
  const canCard = payMethods.stripe && !!payMethods.live?.stripeLive;
  const canPaypal = payMethods.paypal && !!payMethods.live?.paypalLive;
  const canPayOnline = canCard || canPaypal;
  const howToPay = payMethods.manual ? payMethods.manualInstructions.trim() : "";

  const [method, setMethod] = useState<"card" | "paypal">(canCard ? "card" : "paypal");
  const [tip, setTip] = useState("");
  const [giftCode, setGiftCode] = useState("");
  const [giftOpen, setGiftOpen] = useState(false);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");

  const nextUnpaid = installments.find((i) => !i.paid);

  async function pay(installmentId?: string) {
    if (!canPayOnline) return;
    setError("");
    setBusy(installmentId ?? "full");
    const tipCents = tipsEnabled ? Math.max(0, Math.round((parseFloat(tip) || 0) * 100)) : 0;
    const res = await fetch(`/api/pay/${token}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ installmentId, tipCents, method, giftCardCode: giftCode.trim() }),
    });
    const data = await res.json().catch(() => ({}));
    // Fully covered by a gift card: nothing to pay by card.
    if (res.ok && data.paid) {
      window.location.reload();
      return;
    }
    if (!res.ok || !data.url) {
      setBusy("");
      setError(data.error ?? "Could not start the payment.");
      return;
    }
    window.location.href = data.url;
  }

  if (status === "CANCELLED") {
    return (
      <p className="text-center text-sm text-neutral-700 bg-neutral-100 border border-neutral-200 rounded-md px-4 py-3">
        This invoice was cancelled. Nothing is due.
      </p>
    );
  }
  if (status === "PAID") {
    return (
      <p className="text-center text-sm text-ok-700 bg-ok-50 border border-ok-200 rounded-md px-4 py-3">
        This invoice is paid in full, thank you!
      </p>
    );
  }

  return (
    <div className="card p-6 space-y-5">
      <h2 className="font-display text-lg">{canPayOnline ? "Make a payment" : "How to pay"}</h2>
      {error ? <p className="text-sm text-red-600">{error}</p> : null}

      {!canPayOnline ? (
        <div role="status" data-payments-status="none" className="rounded-lg border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900 space-y-1">
          <p className="font-medium">Payments not connected yet</p>
          <p>You can&apos;t pay online here right now, and you have not been charged.</p>
          <p className="whitespace-pre-wrap">{howToPay ? `How to pay: ${howToPay}` : "Your photographer will arrange payment with you."}</p>
        </div>
      ) : null}

      {installments.length > 0 ? (
        <div className="space-y-2">
          {installments.map((inst) => (
            <div
              key={inst.id}
              className={`flex items-center justify-between gap-3 rounded-md border px-4 py-3 text-sm ${
                inst.paid ? "border-ok-200 bg-ok-50" : inst.overdue ? "border-red-200 bg-red-50" : "border-neutral-200"
              }`}
            >
              <div>
                <p className="font-medium">{inst.label}</p>
                <p className="text-xs text-neutral-500">
                  {inst.paid ? `Paid ${inst.paidAt}${inst.method ? ` · ${inst.method}` : ""}` : `Due ${inst.dueDate}${inst.overdue ? " · overdue" : ""}`}
                </p>
              </div>
              <div className="flex items-center gap-3">
                <span className="font-medium">{money(inst.amountCents)}</span>
                {inst.paid ? (
                  <span className="text-ok-600 text-xs font-medium">✓ Paid</span>
                ) : canPayOnline ? (
                  <button
                    className="btn-primary !py-1.5 !px-3"
                    disabled={!!busy || inst.id !== nextUnpaid?.id}
                    title={inst.id !== nextUnpaid?.id ? "Pay earlier instalments first" : undefined}
                    onClick={() => pay(inst.id)}
                  >
                    {busy === inst.id ? "…" : "Pay"}
                  </button>
                ) : null}
              </div>
            </div>
          ))}
        </div>
      ) : (
        <div className="flex items-center justify-between text-sm">
          <span>Balance due</span>
          <span className="font-semibold">{money(totalCents)}</span>
        </div>
      )}

      {canPayOnline ? (
        <>
          <div className="space-y-2">
            <p className="label">Payment method</p>
            {canCard ? (
              <label className="flex items-center gap-2 text-sm cursor-pointer">
                <input type="radio" checked={method === "card"} onChange={() => setMethod("card")} />
                <span>
                  Card, Apple Pay or Google Pay
                  {payMethods.live?.wallets.length || payMethods.live?.bnpl.length ? (
                    <span className="block text-xs text-neutral-500">
                      Also accepts {[...(payMethods.live?.wallets ?? []), ...(payMethods.live?.bnpl ?? [])].join(", ")}
                    </span>
                  ) : null}
                </span>
              </label>
            ) : null}
            {canPaypal ? (
              <label className="flex items-center gap-2 text-sm cursor-pointer">
                <input type="radio" checked={method === "paypal"} onChange={() => setMethod("paypal")} />
                PayPal
              </label>
            ) : null}
            {howToPay ? <p className="text-xs text-neutral-500 whitespace-pre-wrap">Or pay another way: {howToPay}</p> : null}
          </div>

          {giftOpen ? (
            <div>
              <label className="label" htmlFor="invoice-gift">Gift card code</label>
              <input id="invoice-gift" className="input uppercase" value={giftCode} onChange={(e) => setGiftCode(e.target.value.toUpperCase())} placeholder="GC-..." />
              <p className="text-xs text-neutral-500 mt-1">The gift card is used first. Anything left over is paid by card or PayPal.</p>
            </div>
          ) : (
            <button type="button" className="text-sm underline text-neutral-600 min-h-[44px]" onClick={() => setGiftOpen(true)}>
              I have a gift card
            </button>
          )}

          <div className={`space-y-2 ${tipsEnabled ? "" : "hidden"}`}>
            <label className="label">Add a tip (optional)</label>
            <div className="flex items-end gap-3 flex-wrap">
              <div className="flex gap-1.5">
                {[5, 10, 15].map((pct) => {
                  const base = nextUnpaid ? nextUnpaid.amountCents : totalCents;
                  const val = ((base * pct) / 100 / 100).toFixed(2);
                  return (
                    <button
                      key={pct}
                      type="button"
                      className={tip === val ? "btn-primary !px-3 !py-1.5 text-sm" : "btn-secondary !px-3 !py-1.5 text-sm"}
                      onClick={() => setTip(val)}
                    >
                      {pct}%
                    </button>
                  );
                })}
                <button type="button" className="btn-secondary !px-3 !py-1.5 text-sm" onClick={() => setTip("")}>
                  No tip
                </button>
              </div>
              <input
                className="input w-28"
                placeholder={`Custom ${currencySymbol(currency)}`}
                aria-label={`Tip amount in ${currency}`}
                inputMode="decimal"
                value={tip}
                onChange={(e) => setTip(e.target.value)}
              />
            </div>
            <p className="text-xs text-neutral-400">Presets are worked out on the amount you are paying now.</p>
          </div>
          <div className="flex items-end gap-3">
            <div />
            {installments.length === 0 ? (
              <button className="btn-primary" disabled={!!busy} onClick={() => pay()}>
                {busy ? "Processing…" : `Pay ${money(totalCents)}`}
              </button>
            ) : null}
          </div>
          <p className="text-xs text-neutral-400">You pay on a secure page and come straight back here.</p>
        </>
      ) : null}
    </div>
  );
}
