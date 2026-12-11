"use client";

import { useState } from "react";

// One payment box for bookings and payment links: choose what to pay, add a
// tip or a gift card, then continue to Stripe Checkout (cards, Apple Pay,
// Google Pay) or PayPal. Nothing is marked paid in the browser.

const money = (cents: number) => `$${(cents / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const TIP_PERCENTS = [10, 15, 20];

export interface PayChoice {
  id: string;
  label: string;
  cents: number;
  note?: string;
}

export function PayBox(props: {
  endpoint: string;
  body?: Record<string, unknown>;
  /** What can be paid. One entry = a fixed amount; several = the client picks. Empty = the client types an amount. */
  choices: PayChoice[];
  card: boolean;
  paypal: boolean;
  tips: boolean;
  gift: boolean;
  askPayer?: boolean;
  howToPay?: string;
  testMode?: boolean;
}) {
  const [choice, setChoice] = useState(props.choices[0]?.id ?? "");
  const [amount, setAmount] = useState("");
  const [tip, setTip] = useState(0);
  const [customTip, setCustomTip] = useState("");
  const [giftCode, setGiftCode] = useState("");
  const [giftOpen, setGiftOpen] = useState(false);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [paid, setPaid] = useState(false);

  const picked = props.choices.find((c) => c.id === choice);
  const base = picked ? picked.cents : Math.max(0, Math.round((parseFloat(amount.replace(",", ".")) || 0) * 100));
  const online = props.card || props.paypal;

  async function start(method: "card" | "paypal") {
    setError("");
    if (base <= 0) return setError("Enter the amount you want to pay.");
    if (props.askPayer && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email.trim())) return setError("Enter your email so we can send your receipt.");
    setBusy(method);
    const res = await fetch(props.endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...(props.body ?? {}), method, choice, amountCents: base, tipCents: props.tips ? tip : 0, giftCardCode: giftCode.trim(), payerName: name.trim(), payerEmail: email.trim() }),
    });
    const data = await res.json().catch(() => ({}));
    if (res.ok && data.url) {
      window.location.href = data.url;
      return;
    }
    setBusy("");
    if (res.ok && data.paid) {
      setPaid(true);
      window.location.reload();
      return;
    }
    setError(data.error || "We could not open the payment page. You have not been charged.");
  }

  if (paid) return <p className="text-sm text-emerald-700 text-center" role="status">Paid with your gift card. Thank you!</p>;

  if (!online) {
    return (
      <div role="status" data-payments-status="none" className="rounded-lg border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
        <p className="font-medium">Payments not connected yet</p>
        <p className="mt-1">You can&apos;t pay online here right now, and you have not been charged.</p>
        <p className="mt-1 whitespace-pre-wrap">{props.howToPay ? `How to pay: ${props.howToPay}` : "Your photographer will arrange payment with you."}</p>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {props.choices.length > 1 ? (
        <fieldset className="space-y-2">
          <legend className="label">What would you like to pay?</legend>
          {props.choices.map((c) => (
            <label key={c.id} className="flex items-start gap-3 min-h-[44px] border border-neutral-200 rounded-md px-3 py-2.5 text-sm cursor-pointer">
              <input type="radio" name="pay-choice" className="mt-1" checked={choice === c.id} onChange={() => { setChoice(c.id); setTip(0); setCustomTip(""); }} />
              <span className="flex-1">
                <span className="font-medium">{c.label}</span>
                {c.note ? <span className="block text-xs text-neutral-500">{c.note}</span> : null}
              </span>
              <span className="font-medium">{money(c.cents)}</span>
            </label>
          ))}
        </fieldset>
      ) : null}
      {props.choices.length === 0 ? (
        <div>
          <label className="label" htmlFor="pay-amount">Amount</label>
          <input id="pay-amount" className="input" inputMode="decimal" placeholder="0.00" value={amount} onChange={(e) => setAmount(e.target.value)} />
        </div>
      ) : null}

      {props.askPayer ? (
        <div className="grid sm:grid-cols-2 gap-3">
          <div>
            <label className="label" htmlFor="payer-name">Your name</label>
            <input id="payer-name" className="input" value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" />
          </div>
          <div>
            <label className="label" htmlFor="payer-email">Your email</label>
            <input id="payer-email" className="input" type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" />
          </div>
        </div>
      ) : null}

      {props.tips ? (
        <div>
          <p className="label">Add a tip (optional)</p>
          <div className="flex flex-wrap gap-2">
            {TIP_PERCENTS.map((pct) => {
              const cents = Math.round((base * pct) / 100);
              const on = tip === cents && cents > 0 && !customTip;
              return (
                <button key={pct} type="button" disabled={base <= 0} className={`${on ? "btn-primary" : "btn-secondary"} min-h-[44px] !px-3 text-sm`} onClick={() => { setTip(cents); setCustomTip(""); }}>
                  {pct}%{base > 0 ? ` (${money(cents)})` : ""}
                </button>
              );
            })}
            <button type="button" className={`${tip === 0 ? "btn-primary" : "btn-secondary"} min-h-[44px] !px-3 text-sm`} onClick={() => { setTip(0); setCustomTip(""); }}>
              No tip
            </button>
            <input
              aria-label="Other tip amount"
              className="input !w-28"
              inputMode="decimal"
              placeholder="Other $"
              value={customTip}
              onChange={(e) => {
                setCustomTip(e.target.value);
                setTip(Math.max(0, Math.round((parseFloat(e.target.value.replace(",", ".")) || 0) * 100)));
              }}
            />
          </div>
        </div>
      ) : null}

      {props.gift ? (
        giftOpen ? (
          <div>
            <label className="label" htmlFor="pay-gift">Gift card code</label>
            <input id="pay-gift" className="input uppercase" value={giftCode} onChange={(e) => setGiftCode(e.target.value.toUpperCase())} placeholder="GC-..." />
            <p className="text-xs text-neutral-500 mt-1">The gift card is used first. Anything left over is paid by card or PayPal.</p>
          </div>
        ) : (
          <button type="button" className="text-sm underline text-neutral-600 min-h-[44px]" onClick={() => setGiftOpen(true)}>
            I have a gift card
          </button>
        )
      ) : null}

      <div className="border-t border-neutral-200 pt-4 space-y-2">
        <div className="flex justify-between text-sm font-medium">
          <span>To pay now{giftCode ? " (before gift card)" : ""}</span>
          <span>{money(base + (props.tips ? tip : 0))}</span>
        </div>
        {props.card ? (
          <button type="button" onClick={() => start("card")} disabled={Boolean(busy)} className="btn-primary w-full min-h-[48px]">
            {busy === "card" ? "Opening secure payment..." : "Pay with card, Apple Pay or Google Pay"}
          </button>
        ) : null}
        {props.paypal ? (
          <button type="button" onClick={() => start("paypal")} disabled={Boolean(busy)} className="btn-secondary w-full min-h-[48px]">
            {busy === "paypal" ? "Opening PayPal..." : "Pay with PayPal"}
          </button>
        ) : null}
        {props.testMode ? <p className="text-xs text-amber-700">Test mode: no real money moves.</p> : null}
        {props.howToPay ? <p className="text-xs text-neutral-500 whitespace-pre-wrap">Or pay another way: {props.howToPay}</p> : null}
        {error ? <p className="text-sm text-red-600" role="alert">{error}</p> : null}
      </div>
    </div>
  );
}
