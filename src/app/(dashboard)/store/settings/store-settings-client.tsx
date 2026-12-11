"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

import { STORE_CURRENCIES, STORE_ROUNDINGS } from "@/lib/store-rates";

type Profile = {
  storeOpen: boolean;
  closedMessage: string;
  currency: string;
  cardPayments: boolean;
  offlinePayments: boolean;
  paypalPayments: boolean;
  minOrderCents: number;
  offlineInstructions: string;
  digitalLicense: string;
  termsOfSale: string;
  labEnabled: boolean;
  labName: string;
  labEmail: string;
  labEndpoint: string;
  whiteLabelPackaging: boolean;
  orderDelayHours: number;
  maintainMarkup: boolean;
  rounding: string;
  giftCardSharing: string;
};

export default function StoreSettingsClient({
  profile,
  labKeyPresent,
  webhookPresent,
  payments,
}: {
  profile: Profile;
  payments: { label: string; mode: "test" | "live" | null; cardReady: boolean; paypalReady: boolean };
  labKeyPresent: boolean;
  webhookPresent: boolean;
}) {
  const router = useRouter();
  const [storeOpen, setStoreOpen] = useState(profile.storeOpen);
  const [closedMessage, setClosedMessage] = useState(profile.closedMessage);
  const [currency, setCurrency] = useState(profile.currency);
  const [cardPayments, setCardPayments] = useState(profile.cardPayments);
  const [offlinePayments, setOfflinePayments] = useState(profile.offlinePayments);
  const [paypalPayments, setPaypalPayments] = useState(profile.paypalPayments);
  const [minOrder, setMinOrder] = useState(profile.minOrderCents ? (profile.minOrderCents / 100).toFixed(2) : "");
  const [offlineInstructions, setOfflineInstructions] = useState(profile.offlineInstructions);
  const [digitalLicense, setDigitalLicense] = useState(profile.digitalLicense);
  const [termsOfSale, setTermsOfSale] = useState(profile.termsOfSale);
  const [labEnabled, setLabEnabled] = useState(profile.labEnabled);
  const [labName, setLabName] = useState(profile.labName);
  const [labEmail, setLabEmail] = useState(profile.labEmail);
  const [labEndpoint, setLabEndpoint] = useState(profile.labEndpoint);
  const [whiteLabelPackaging, setWhiteLabelPackaging] = useState(profile.whiteLabelPackaging);
  const [orderDelayHours, setOrderDelayHours] = useState(profile.orderDelayHours);
  const [maintainMarkup, setMaintainMarkup] = useState(profile.maintainMarkup);
  const [rounding, setRounding] = useState(profile.rounding);
  const [giftCardSharing, setGiftCardSharing] = useState(profile.giftCardSharing);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState("");


  async function save(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    setSaved(false);
    const res = await fetch("/api/store/settings", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        storeOpen,
        closedMessage,
        currency,
        cardPayments,
        offlinePayments,
        paypalPayments,
        minOrderCents: Math.round((parseFloat(minOrder.replace(",", ".")) || 0) * 100),
        offlineInstructions,
        digitalLicense,
        termsOfSale,
        labEnabled,
        labName,
        labEmail,
        labEndpoint,
        whiteLabelPackaging,
        orderDelayHours,
        maintainMarkup,
        rounding,
        giftCardSharing,
      }),
    });
    if (!res.ok) {
      const json = await res.json().catch(() => ({}));
      return setError(json.error || "Could not save");
    }
    setSaved(true);
    router.refresh();
  }

  return (
    <form onSubmit={save} className="max-w-2xl space-y-6">
      <div>
        <h1 className="text-2xl font-semibold text-neutral-900">Store Settings</h1>
      </div>
      {/* Run 3 wave C: honest status banner in place of the "test mode" one.
          Pixora takes manual payments only, so say exactly that. */}
      <div className="rounded-md border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
        Your store takes manual payments. Orders stay Awaiting payment until you mark them paid, then digital downloads are
        released. Set up how clients pay you in Payment Methods below.
      </div>

      <div className="card p-5 space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-xs font-semibold uppercase tracking-wider text-neutral-500">Global Status</h2>
          <span className={`text-xs px-2 py-1 rounded-full ${storeOpen ? "bg-emerald-50 text-emerald-700" : "bg-neutral-100 text-neutral-500"}`}>
            {storeOpen ? "Open" : "Closed"}
          </span>
        </div>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={storeOpen} onChange={(e) => setStoreOpen(e.target.checked)} />
          Store is open, clients can buy from galleries with a price sheet
        </label>
        {!storeOpen && (
          <div>
            <label className="label">Message shown in galleries while closed</label>
            <input className="input" value={closedMessage} onChange={(e) => setClosedMessage(e.target.value)} placeholder="The store is closed for the holidays, back January 5." />
          </div>
        )}
      </div>

      <div id="payment-methods" className="card p-5 space-y-3 scroll-mt-32">
        <h2 className="text-xs font-semibold uppercase tracking-wider text-neutral-500">Payment Methods</h2>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={cardPayments} onChange={(e) => setCardPayments(e.target.checked)} />
          Card, Apple Pay and Google Pay at checkout
          <span
            className={`text-xs px-2 py-0.5 rounded-full ${payments.cardReady ? (payments.mode === "live" ? "bg-emerald-50 text-emerald-700" : "bg-amber-50 text-amber-700") : "bg-neutral-100 text-neutral-600"}`}
          >
            {payments.cardReady ? payments.label : "Payments not connected yet"}
          </span>
        </label>
        <p className="text-xs text-neutral-500 -mt-1 ml-6">
          {payments.cardReady
            ? "Clients pay on a secure Stripe page. The order turns Paid by itself, download links are emailed and lab orders are sent."
            : "Clients can't pay by card yet. Orders wait as Awaiting payment until you mark them paid. "}
          {!payments.cardReady ? <a className="underline" href="/studio/settings#payments">Set up payments</a> : null}
        </p>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={paypalPayments} onChange={(e) => setPaypalPayments(e.target.checked)} />
          PayPal at checkout
          <span className={`text-xs px-2 py-0.5 rounded-full ${payments.paypalReady ? "bg-emerald-50 text-emerald-700" : "bg-neutral-100 text-neutral-600"}`}>
            {payments.paypalReady ? "Connected" : "Not connected yet"}
          </span>
        </label>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={offlinePayments} onChange={(e) => setOfflinePayments(e.target.checked)} />
          Offline payment (cash, bank transfer, check)
        </label>
        {offlinePayments && (
          <div className="ml-6">
            <label className="label">Payment instructions shown at checkout and in the confirmation email</label>
            <textarea className="input h-20" value={offlineInstructions} onChange={(e) => setOfflineInstructions(e.target.value)} placeholder="Send an e-transfer to studio@example.com with your order number." />
            <p className="text-xs text-neutral-400 mt-1">
              Offline orders wait as Awaiting payment. Download links and lab orders are released when you mark the order paid.
            </p>
          </div>
        )}
      </div>

      <div id="minimum-order" className="card p-5 space-y-3 scroll-mt-32">
        <h2 className="text-xs font-semibold uppercase tracking-wider text-neutral-500">Minimum order</h2>
        <div className="max-w-48">
          <label className="label" htmlFor="min-order">Smallest order you accept</label>
          <input id="min-order" className="input" inputMode="decimal" placeholder="0.00" value={minOrder} onChange={(e) => setMinOrder(e.target.value)} />
        </div>
        <p className="text-xs text-neutral-500">
          Counts the products in the cart after any coupon, before shipping and tax. Leave empty for no minimum. Clients see how much more to add.
        </p>
      </div>

      <div className="card p-5 space-y-3">
        <h2 className="text-xs font-semibold uppercase tracking-wider text-neutral-500">Currency</h2>
        <div className="max-w-48">
          <select className="input" value={currency} onChange={(e) => setCurrency(e.target.value)}>
            {STORE_CURRENCIES.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
        </div>
        <p className="text-xs text-neutral-400">Prices in the gallery storefront, checkout, and client emails are shown in this currency.</p>
      </div>

      <div className="card p-5 space-y-3">
        <h2 className="text-xs font-semibold uppercase tracking-wider text-neutral-500">
          Order Delay — {orderDelayHours} {orderDelayHours === 1 ? "Hour" : "Hours"}
        </h2>
        <div className="flex items-center gap-2 max-w-48">
          <input
            type="number"
            min={0}
            max={168}
            className="input"
            value={orderDelayHours}
            onChange={(e) => setOrderDelayHours(Math.min(168, Math.max(0, Math.round(Number(e.target.value) || 0))))}
          />
          <span className="text-sm text-neutral-500">hours</span>
        </div>
        <p className="text-xs text-neutral-400">
          How long a new paid order waits before you start fulfilling it, so clients have time to ask for changes.
        </p>
      </div>

      <div className="card p-5 space-y-3">
        <h2 className="text-xs font-semibold uppercase tracking-wider text-neutral-500">Maintain Markup</h2>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={maintainMarkup} onChange={(e) => setMaintainMarkup(e.target.checked)} />
          Keep my markup when lab prices change
        </label>
        <p className="text-xs text-neutral-400">
          Products priced by markup are recalculated from the lab cost plus your markup percent.
        </p>
      </div>

      <div className="card p-5 space-y-3">
        <h2 className="text-xs font-semibold uppercase tracking-wider text-neutral-500">Rounding</h2>
        <div className="max-w-48">
          <select className="input" value={rounding} onChange={(e) => setRounding(e.target.value)}>
            {STORE_ROUNDINGS.map((r) => (
              <option key={r} value={r}>
                {r}
              </option>
            ))}
          </select>
        </div>
        <p className="text-xs text-neutral-400">
          Markup-calculated prices are rounded up to end in {rounding} in the gallery store and at checkout.
        </p>
      </div>

      <div className="card p-5 space-y-3">
        <h2 className="text-xs font-semibold uppercase tracking-wider text-neutral-500">Gift Card Sharing</h2>
        <div className="max-w-48">
          <select className="input" value={giftCardSharing} onChange={(e) => setGiftCardSharing(e.target.value)}>
            <option value="Email">Email</option>
            <option value="Link">Link</option>
          </select>
        </div>
        <p className="text-xs text-neutral-400">How purchased gift cards are delivered to their recipient.</p>
      </div>

      <div className="card p-5 space-y-3">
        <h2 className="text-xs font-semibold uppercase tracking-wider text-neutral-500">Terms of Sale</h2>
        <textarea className="input h-20" value={termsOfSale} onChange={(e) => setTermsOfSale(e.target.value)} placeholder="Shown in the checkout footer…" />
      </div>

      <div className="card p-5 space-y-3">
        <h2 className="text-xs font-semibold uppercase tracking-wider text-neutral-500">Digital Image License</h2>
        <p className="text-xs text-neutral-400">Attached to every digital-download sale and shown at checkout.</p>
        <textarea className="input h-28" value={digitalLicense} onChange={(e) => setDigitalLicense(e.target.value)} />
      </div>

      <div className="card p-5 space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-xs font-semibold uppercase tracking-wider text-neutral-500">Lab Fulfillment</h2>
          <span className="text-xs px-2 py-1 rounded-full bg-neutral-100 text-neutral-600">Planned</span>
        </div>
        <p className="text-sm text-neutral-500">
          Automatic print lab fulfillment is planned but not yet available. The lab connection settings
          below are saved with your store. For now, fulfill print orders yourself using the order details
          and Lightroom copy list.
        </p>
        <fieldset disabled className="space-y-3 opacity-60">
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={labEnabled} onChange={(e) => setLabEnabled(e.target.checked)} />
          Enable sending lab orders to the lab API
        </label>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="label">Lab name</label>
            <input className="input" value={labName} onChange={(e) => setLabName(e.target.value)} placeholder="WHCC" />
          </div>
          <div>
            <label className="label">Lab account email</label>
            <input className="input" value={labEmail} onChange={(e) => setLabEmail(e.target.value)} placeholder="account@yourstudio.com" />
          </div>
        </div>
        <div>
          <label className="label">Lab API endpoint</label>
          <input className="input" value={labEndpoint} onChange={(e) => setLabEndpoint(e.target.value)} placeholder="https://api.whcc.com/orders" />
        </div>
        <p className="text-xs text-neutral-400">
          Orders with lab products always generate a complete lab order payload. It is POSTed to the endpoint
          only when the toggle is on, an endpoint is set, and the LAB_API_KEY environment variable exists
          {labKeyPresent ? " (key detected)" : " (key not set)"}. Otherwise payloads stay queued on the order,
          clearly marked as not sent.
        </p>
        <p className="text-xs text-neutral-400">
          Lab status updates: the lab POSTs to <span className="font-mono">/api/store/lab-webhook</span> with the
          LAB_WEBHOOK_SECRET bearer token{webhookPresent ? " (secret detected)" : ", which is not set, so the webhook is Not connected"}.
          Until then, move lab orders through the timeline by hand on the order page.
        </p>
        <div className="border-t border-neutral-100 pt-3">
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={whiteLabelPackaging} onChange={(e) => setWhiteLabelPackaging(e.target.checked)} />
            White label packaging
          </label>
          <p className="text-xs text-neutral-400 mt-1">
            Lab shipments carry no Pixora or lab branding, only your studio name on the packing label. The
            choice is written into every lab order payload.
          </p>
        </div>
        </fieldset>
      </div>

      {error && <p className="text-sm text-red-600">{error}</p>}
      <div className="flex items-center gap-3">
        <button className="btn-primary">Save settings</button>
        {saved && <span className="text-sm text-green-600">Saved.</span>}
      </div>
    </form>
  );
}
