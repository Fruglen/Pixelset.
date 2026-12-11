"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

type Item = { id: string; label: string; qty: number; unit: string };

// Refund, change or cancel an order. Card and wallet refunds go back through
// Stripe; offline payments are recorded so your books stay right.
export default function OrderMoney(props: {
  orderId: string;
  currencySymbol: string;
  refundableCents: number;
  refundableLabel: string;
  refundedLabel: string;
  viaStripe: boolean;
  awaiting: boolean;
  cancelled: boolean;
  customerName: string;
  customerEmail: string;
  shippingAddress: string;
  items: Item[];
}) {
  const router = useRouter();
  const [open, setOpen] = useState<"" | "refund" | "edit">("");
  const [amount, setAmount] = useState("");
  const [reason, setReason] = useState("");
  const [name, setName] = useState(props.customerName);
  const [email, setEmail] = useState(props.customerEmail);
  const [address, setAddress] = useState(props.shippingAddress);
  const [qty, setQty] = useState<Record<string, number>>(() => Object.fromEntries(props.items.map((i) => [i.id, i.qty])));
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  async function send(url: string, method: string, body: unknown, okText: string) {
    setBusy(true);
    setMsg(null);
    const res = await fetch(url, { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    const data = await res.json().catch(() => ({}));
    setBusy(false);
    if (!res.ok) return setMsg({ ok: false, text: data.error || "That did not work. Nothing was changed." });
    setMsg({ ok: true, text: data.message || okText });
    setOpen("");
    router.refresh();
  }

  function refund(full: boolean) {
    const cents = full ? null : Math.round(parseFloat(amount.replace(",", ".")) * 100);
    if (!full && (!Number.isFinite(cents) || (cents as number) <= 0)) return setMsg({ ok: false, text: "Enter the amount to refund." });
    const label = full ? props.refundableLabel : `${props.currencySymbol}${((cents as number) / 100).toFixed(2)}`;
    if (!confirm(`Refund ${label}? ${props.viaStripe ? "The money goes back to the client's card." : "This payment was not taken by card here, so you return the money yourself. This records the refund."}`)) return;
    send(`/api/store/orders/${props.orderId}/refund`, "POST", { amountCents: cents, reason }, `Refunded ${label}.`);
  }

  function cancel() {
    if (props.awaiting) {
      if (!confirm("Cancel this order? It has not been paid, so nothing is refunded.")) return;
      return send(`/api/store/orders/${props.orderId}`, "PATCH", { action: "cancel" }, "Order cancelled.");
    }
    const withRefund = props.refundableCents > 0 && confirm(`Cancel this order and refund ${props.refundableLabel}? Press Cancel to choose again.`);
    if (!withRefund && !confirm("Cancel this order without a refund?")) return;
    send(`/api/store/orders/${props.orderId}`, "PATCH", { action: "cancel", refund: withRefund }, "Order cancelled.");
  }

  function saveEdit(e: React.FormEvent) {
    e.preventDefault();
    const body: Record<string, unknown> = { customerName: name, customerEmail: email, shippingAddress: address };
    if (props.awaiting) body.items = props.items.map((i) => ({ id: i.id, qty: qty[i.id] ?? i.qty }));
    send(`/api/store/orders/${props.orderId}`, "PATCH", body, "Order updated.");
  }

  return (
    <div className="card p-4 space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <p className="label !mb-0 mr-auto">Change, refund or cancel</p>
        {!props.cancelled ? (
          <button type="button" className="btn-secondary min-h-[44px]" onClick={() => setOpen(open === "edit" ? "" : "edit")}>
            Change order
          </button>
        ) : null}
        {props.refundableCents > 0 ? (
          <button type="button" className="btn-secondary min-h-[44px]" onClick={() => setOpen(open === "refund" ? "" : "refund")}>
            Refund
          </button>
        ) : null}
        {!props.cancelled ? (
          <button type="button" className="btn-danger min-h-[44px]" onClick={cancel} disabled={busy}>
            Cancel order
          </button>
        ) : null}
      </div>
      {props.refundedLabel ? <p className="text-sm text-neutral-600">Refunded so far: {props.refundedLabel}</p> : null}

      {open === "refund" ? (
        <div className="border-t border-neutral-100 pt-3 space-y-3">
          <p className="text-sm text-neutral-600">
            Up to {props.refundableLabel} can be refunded.{" "}
            {props.viaStripe ? "The refund goes back to the card the client paid with." : "This order was not paid by card here, so return the money yourself and record it here."}
          </p>
          <div className="grid sm:grid-cols-2 gap-3">
            <div>
              <label className="label" htmlFor="refund-amount">Amount for a part refund</label>
              <input id="refund-amount" className="input" inputMode="decimal" placeholder="0.00" value={amount} onChange={(e) => setAmount(e.target.value)} />
            </div>
            <div>
              <label className="label" htmlFor="refund-reason">Reason (the client sees this)</label>
              <input id="refund-reason" className="input" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Optional" />
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            <button type="button" className="btn-primary min-h-[44px]" disabled={busy} onClick={() => refund(false)}>
              {busy ? "Working..." : "Refund this amount"}
            </button>
            <button type="button" className="btn-secondary min-h-[44px]" disabled={busy} onClick={() => refund(true)}>
              Refund everything ({props.refundableLabel})
            </button>
          </div>
        </div>
      ) : null}

      {open === "edit" ? (
        <form onSubmit={saveEdit} className="border-t border-neutral-100 pt-3 space-y-3">
          <div className="grid sm:grid-cols-2 gap-3">
            <div>
              <label className="label" htmlFor="order-name">Client name</label>
              <input id="order-name" className="input" value={name} onChange={(e) => setName(e.target.value)} />
            </div>
            <div>
              <label className="label" htmlFor="order-email">Client email</label>
              <input id="order-email" className="input" type="email" value={email} onChange={(e) => setEmail(e.target.value)} />
            </div>
          </div>
          <div>
            <label className="label" htmlFor="order-address">Ship to</label>
            <textarea id="order-address" className="input" rows={3} value={address} onChange={(e) => setAddress(e.target.value)} />
          </div>
          {props.awaiting ? (
            <div>
              <p className="label">Items (set to 0 to take one off)</p>
              <ul className="space-y-2">
                {props.items.map((i) => (
                  <li key={i.id} className="flex items-center gap-3 text-sm">
                    <input
                      aria-label={`Quantity for ${i.label}`}
                      className="input !w-20"
                      type="number"
                      min={0}
                      max={50}
                      value={qty[i.id] ?? i.qty}
                      onChange={(e) => setQty({ ...qty, [i.id]: Math.max(0, Math.min(50, Math.round(Number(e.target.value) || 0))) })}
                    />
                    <span className="min-w-0 truncate">{i.label}</span>
                    <span className="ml-auto shrink-0 text-neutral-500">{i.unit} each</span>
                  </li>
                ))}
              </ul>
              <p className="text-xs text-neutral-500 mt-2">The total, discount and tax are worked out again when you save.</p>
            </div>
          ) : (
            <p className="text-xs text-neutral-500">This order is paid, so the items are fixed. To take something off, refund that amount.</p>
          )}
          <button className="btn-primary min-h-[44px]" disabled={busy}>{busy ? "Saving..." : "Save changes"}</button>
        </form>
      ) : null}

      {msg ? <p className={`text-sm ${msg.ok ? "text-emerald-600" : "text-red-600"}`} role="status">{msg.text}</p> : null}
    </div>
  );
}
