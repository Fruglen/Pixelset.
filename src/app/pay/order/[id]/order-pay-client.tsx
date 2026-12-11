"use client";

import { useEffect, useState } from "react";

// Pay buttons for an order that is still waiting for payment. Nothing here
// marks the order paid: Stripe or PayPal does that on the server.
export function OrderPayClient(props: {
  orderId: string;
  total: string;
  card: boolean;
  paypal: boolean;
  offline: boolean;
  offlineInstructions: string;
  notConnectedText: string;
  testMode: boolean;
  justPaid: boolean;
}) {
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [checking, setChecking] = useState(props.justPaid);

  // Back from the payment page but the confirmation has not landed yet: check a few times.
  useEffect(() => {
    if (!props.justPaid) return;
    let tries = 0;
    const sid = new URLSearchParams(window.location.search).get("session_id") || "";
    const t = setInterval(async () => {
      tries += 1;
      const res = await fetch(`/api/pay-order/${props.orderId}?session_id=${encodeURIComponent(sid)}`).then((r) => r.json()).catch(() => null);
      if (res && res.paymentStatus && res.paymentStatus !== "AWAITING_PAYMENT") {
        clearInterval(t);
        window.location.replace(`/pay/order/${props.orderId}`);
      } else if (tries >= 8) {
        clearInterval(t);
        setChecking(false);
      }
    }, 2000);
    return () => clearInterval(t);
  }, [props.justPaid, props.orderId]);

  async function start(method: "card" | "paypal") {
    setBusy(method);
    setError("");
    const res = await fetch(`/api/pay-order/${props.orderId}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ method }),
    });
    const data = await res.json().catch(() => ({}));
    if (res.ok && data.url) {
      window.location.href = data.url;
      return;
    }
    setBusy("");
    setError(data.error || "We could not open the payment page. You have not been charged.");
  }

  if (checking) {
    return <p className="text-sm text-neutral-600 text-center" role="status">Checking your payment. This takes a few seconds.</p>;
  }
  const online = props.card || props.paypal;
  return (
    <div>
      {online ? (
        <>
          <h2 className="font-medium">Pay {props.total}</h2>
          <p className="text-sm text-neutral-500 mb-4">You pay on a secure page and come straight back here.</p>
          <div className="space-y-2">
            {props.card ? (
              <button
                type="button"
                onClick={() => start("card")}
                disabled={Boolean(busy)}
                className="w-full min-h-[48px] rounded-lg bg-ink text-white text-sm font-medium disabled:opacity-60"
              >
                {busy === "card" ? "Opening secure payment..." : "Pay with card, Apple Pay or Google Pay"}
              </button>
            ) : null}
            {props.paypal ? (
              <button
                type="button"
                onClick={() => start("paypal")}
                disabled={Boolean(busy)}
                className="w-full min-h-[48px] rounded-lg border border-neutral-300 bg-white text-sm font-medium disabled:opacity-60"
              >
                {busy === "paypal" ? "Opening PayPal..." : "Pay with PayPal"}
              </button>
            ) : null}
          </div>
          {props.testMode ? <p className="text-xs text-amber-700 mt-3">Test mode: no real money moves.</p> : null}
        </>
      ) : (
        <div data-payments="not-connected">
          <h2 className="font-medium">Payments not connected yet</h2>
          <p className="text-sm text-neutral-600 mt-1">{props.notConnectedText}</p>
        </div>
      )}
      {props.offline && props.offlineInstructions ? (
        <div className={`text-sm text-neutral-600 ${online ? "mt-4 pt-4 border-t border-neutral-200" : "mt-3"}`}>
          <p className="font-medium text-ink">{online ? "Or pay another way" : "How to pay"}</p>
          <p className="whitespace-pre-line mt-1">{props.offlineInstructions}</p>
        </div>
      ) : null}
      {error ? <p className="text-sm text-red-600 mt-3" role="alert">{error}</p> : null}
    </div>
  );
}
