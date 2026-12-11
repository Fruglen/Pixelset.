"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { OPTIONAL_PAY_METHODS } from "@/lib/pay-methods";
import { PaymentsStatusPanel, type PaymentsStatusLite } from "@/components/payments-badge";

interface Profile {
  bookingSlug: string;
  welcomeText: string;
  businessEmail: string;
  businessPhone: string;
  businessAddress: string;
  taxId: string;
  defaultTaxRate: number;
  pixoraPaymentsConnected: boolean;
  stripeConnected: boolean;
  stripeAccount: string;
  paypalConnected: boolean;
  paypalEmail: string;
  manualEnabled: boolean;
  manualInstructions: string;
  showStripe: boolean;
  showPaypal: boolean;
  showManual: boolean;
  payMethodsOff?: string;
  tipsEnabled?: boolean;
  terminalLocationId?: string;
  googleCalendarSync: boolean;
  googleEmail: string;
  googleSyncAt: string | null;
  googleConnected: boolean;
  googleConfigured: boolean;
}

interface Processors {
  stripe: boolean;
  stripeConnect: boolean;
  paypal: boolean;
  paypalSandbox: boolean;
}

export function StudioSettings({
  profile,
  processors,
  payments,
  googleNote = "",
}: {
  profile: Profile;
  processors?: Processors;
  payments?: PaymentsStatusLite;
  googleNote?: string;
}) {
  const router = useRouter();
  const [form, setForm] = useState({ ...profile, defaultTaxRate: String(profile.defaultTaxRate) });
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const [error, setError] = useState("");
  const [googleBusy, setGoogleBusy] = useState(false);
  const [googleMsg, setGoogleMsg] = useState("");

  async function googleSyncNow() {
    setGoogleBusy(true);
    setGoogleMsg("");
    const res = await fetch("/api/studio/google/sync", { method: "POST" });
    const out = await res.json().catch(() => ({}));
    setGoogleBusy(false);
    setGoogleMsg(out.detail ?? (res.ok ? "Synced" : "Sync failed"));
    router.refresh();
  }

  async function googleDisconnect() {
    if (!confirm("Disconnect Google Calendar? Bookings stop syncing and your personal events stop blocking availability. Events already on your Google calendar stay there.")) return;
    setGoogleBusy(true);
    await fetch("/api/studio/google/disconnect", { method: "POST" });
    setGoogleBusy(false);
    setGoogleMsg("Disconnected");
    router.refresh();
  }

  async function patch(data: Record<string, unknown>, feedback = false) {
    setError("");
    const res = await fetch("/api/studio/profile", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(data),
    });
    const out = await res.json().catch(() => ({}));
    if (!res.ok) {
      setError(out.error ?? "Save failed");
      return false;
    }
    if (feedback) {
      setMsg("Saved");
      setTimeout(() => setMsg(""), 2000);
    }
    router.refresh();
    return true;
  }

  const [switchMsg, setSwitchMsg] = useState("");
  async function switchProcessor(to: string) {
    setSwitchMsg("");
    const res = await fetch("/api/studio/payments/switch", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ to }) });
    const out = await res.json().catch(() => ({}));
    setSwitchMsg(res.ok ? out.message || "Saved" : out.error || "Could not switch");
    if (res.ok) router.refresh();
  }

  async function save() {
    setBusy(true);
    await patch(
      {
        bookingSlug: form.bookingSlug,
        welcomeText: form.welcomeText,
        businessEmail: form.businessEmail,
        businessPhone: form.businessPhone,
        businessAddress: form.businessAddress,
        taxId: form.taxId,
        defaultTaxRate: parseFloat(form.defaultTaxRate) || 0,
        stripeAccount: form.stripeAccount,
        paypalEmail: form.paypalEmail,
        manualInstructions: form.manualInstructions,
      },
      true
    );
    setBusy(false);
  }

  function Toggle({
    on,
    onChange,
    label,
  }: {
    on: boolean;
    onChange: (v: boolean) => void;
    label: string;
  }) {
    return (
      <label className="flex items-center gap-2 text-sm cursor-pointer">
        <input type="checkbox" checked={on} onChange={(e) => onChange(e.target.checked)} />
        {label}
      </label>
    );
  }

  return (
    <div className="space-y-6 max-w-3xl">
      <div className="flex items-center justify-end gap-2">
        {msg ? <span className="text-sm text-ok-600">{msg}</span> : null}
        {error ? <span className="text-sm text-red-600">{error}</span> : null}
        <button className="btn-primary" disabled={busy} onClick={save}>
          {busy ? "Saving…" : "Save"}
        </button>
      </div>

      <section className="card p-5 space-y-4">
        <h2 className="font-display text-lg">Booking site</h2>
        <div>
          <label className="label">Booking link</label>
          <div className="flex items-center gap-2">
            <span className="text-sm text-neutral-500">/book/</span>
            <input
              className="input max-w-xs"
              value={form.bookingSlug}
              onChange={(e) => setForm({ ...form, bookingSlug: e.target.value })}
            />
          </div>
        </div>
        <div>
          <label className="label">Welcome text</label>
          <textarea
            className="input min-h-[60px]"
            value={form.welcomeText}
            onChange={(e) => setForm({ ...form, welcomeText: e.target.value })}
          />
        </div>
      </section>

      <section className="card p-5 space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="font-display text-lg">Google Calendar</h2>
          <span
            className={`text-xs px-2 py-1 rounded ${
              profile.googleConnected ? "bg-ok-50 text-ok-700" : "bg-neutral-100 text-neutral-500"
            }`}
          >
            {profile.googleConnected ? "Connected" : "Not connected"}
          </span>
        </div>
        {googleNote === "connected" ? (
          <p className="text-sm text-ok-600">Google Calendar connected. Your bookings and personal events are syncing.</p>
        ) : null}
        {googleNote === "not-configured" ? (
          <p className="text-sm text-neutral-500">
            Google Calendar integration is not available.
          </p>
        ) : null}
        {googleNote === "error" ? (
          <p className="text-sm text-red-600">Google did not complete the connection. Try again.</p>
        ) : null}
        {!profile.googleConfigured && !profile.googleConnected ? (
          <p className="text-sm text-neutral-500">
            Google Calendar integration is not available.
          </p>
        ) : profile.googleConnected ? (
          <>
            <p className="text-sm text-neutral-600">
              Connected{profile.googleEmail ? ` as ${profile.googleEmail}` : ""}. Bookings are pushed to your
              Google calendar, and your personal events block your booking availability so clients cannot book
              over them.
              {profile.googleSyncAt
                ? ` Last synced ${new Date(profile.googleSyncAt).toLocaleString("en-US")}.`
                : " Not synced yet."}
            </p>
            <Toggle
              on={form.googleCalendarSync}
              label="Two way sync on (push bookings, block availability with personal events)"
              onChange={(v) => {
                setForm({ ...form, googleCalendarSync: v });
                patch({ googleCalendarSync: v });
              }}
            />
            <div className="flex gap-2">
              <button className="btn-secondary" disabled={googleBusy} onClick={googleSyncNow}>
                {googleBusy ? "Syncing…" : "Sync now"}
              </button>
              <button className="btn-secondary" disabled={googleBusy} onClick={googleDisconnect}>
                Disconnect
              </button>
            </div>
          </>
        ) : (
          <>
            <p className="text-sm text-neutral-600">
              Connect your Google calendar and Pixora will push every booking onto it, and read your personal
              events back as busy time so a client can never book over them.
            </p>
            <a className="btn-primary inline-block" href="/api/studio/google/connect">
              Connect Google Calendar
            </a>
          </>
        )}
        {googleMsg ? <p className="text-sm text-neutral-500">{googleMsg}</p> : null}
      </section>

      <section className="card p-5 space-y-4">
        <h2 className="font-display text-lg">Business details</h2>
        <div className="grid sm:grid-cols-2 gap-3">
          <div>
            <label className="label">Business email</label>
            <input className="input" value={form.businessEmail} onChange={(e) => setForm({ ...form, businessEmail: e.target.value })} />
          </div>
          <div>
            <label className="label">Phone</label>
            <input className="input" value={form.businessPhone} onChange={(e) => setForm({ ...form, businessPhone: e.target.value })} />
          </div>
          <div>
            <label className="label">Tax ID</label>
            <input className="input" value={form.taxId} onChange={(e) => setForm({ ...form, taxId: e.target.value })} />
          </div>
          <div>
            <label className="label">Default tax rate (%)</label>
            <input className="input" value={form.defaultTaxRate} onChange={(e) => setForm({ ...form, defaultTaxRate: e.target.value })} />
          </div>
          <p className="text-xs text-neutral-500 sm:col-span-2">
            Named tax rates, invoice currency, payment terms and your own invoice header fields are in{" "}
            <a href="/studio/invoices/settings" className="underline">Invoice settings</a>.
          </p>
        </div>
        <div>
          <label className="label">Address</label>
          <input className="input" value={form.businessAddress} onChange={(e) => setForm({ ...form, businessAddress: e.target.value })} />
        </div>
      </section>

      <section className="card p-5 space-y-5">
        <h2 className="font-display text-lg">Payments</h2>

        {payments ? <PaymentsStatusPanel status={payments} /> : null}

        <div className="border border-neutral-200 rounded-md p-4 space-y-3">
          <div>
            <p className="text-sm font-medium">Who takes your card payments</p>
            <p className="text-xs text-neutral-500 mt-0.5">
              Cards, Apple Pay and Google Pay through Stripe Checkout · {`2.9% + $0.30`} per payment. Pick one; you can switch at any time.
            </p>
          </div>
          <div className="grid gap-2 sm:grid-cols-3">
            {[
              { id: "pixora", title: "Pixora Payments", text: "Pixora's Stripe account takes the payment. Nothing to set up.", on: profile.pixoraPaymentsConnected && !profile.stripeConnected },
              { id: "stripe", title: "Your own Stripe account", text: "Payments go straight into your Stripe account.", on: profile.stripeConnected },
              { id: "off", title: "Off", text: "No card payments. Clients pay you another way.", on: !profile.pixoraPaymentsConnected && !profile.stripeConnected },
            ].map((o) => (
              <button
                key={o.id}
                type="button"
                aria-pressed={o.on}
                onClick={() => switchProcessor(o.id)}
                className={`text-left rounded-md border p-3 min-h-[44px] ${o.on ? "border-neutral-900 bg-neutral-50" : "border-neutral-200 hover:border-neutral-400"}`}
              >
                <span className="block text-sm font-medium">
                  {o.title}
                  {o.on ? <span className="ml-2 text-xs font-normal text-ok-700">In use</span> : null}
                </span>
                <span className="block text-xs text-neutral-500 mt-0.5">{o.text}</span>
              </button>
            ))}
          </div>
          {switchMsg ? <p className="text-xs text-neutral-600" role="status">{switchMsg}</p> : null}
          {profile.stripeConnected ? (
            <div className="space-y-2">
              <div>
                <label className="label">Stripe account ID</label>
                <input
                  className="input max-w-xs"
                  placeholder="acct_…"
                  value={form.stripeAccount}
                  onChange={(e) => setForm({ ...form, stripeAccount: e.target.value })}
                />
                {!form.stripeAccount ? <p className="text-xs text-amber-700 mt-1">Add your account ID and press Save, or card payments stay off.</p> : null}
              </div>
              {processors?.stripeConnect ? (
                <a className="text-xs underline text-neutral-600" href="/api/studio/payments/connect">
                  Connect or reconnect with Stripe
                </a>
              ) : (
                <p className="text-xs text-neutral-400">One-click Stripe connect is not set up on this server, so paste your account ID instead.</p>
              )}
            </div>
          ) : null}
          {(profile.pixoraPaymentsConnected || profile.stripeConnected) && payments && !payments.connected ? (
            <p className="text-xs text-amber-700">Your choice is saved. Payments start as soon as the Stripe keys are on the server.</p>
          ) : null}
        </div>

        <div className="border border-neutral-200 rounded-md p-4 flex items-center justify-between gap-3">
          <div>
            <p className="text-sm font-medium">Tips</p>
            <p className="text-xs text-neutral-500 mt-0.5">Let clients add a tip when they book, pay an invoice or use a payment link.</p>
          </div>
          <button className={profile.tipsEnabled !== false ? "btn-secondary" : "btn-primary"} onClick={() => patch({ tipsEnabled: profile.tipsEnabled === false })}>
            {profile.tipsEnabled !== false ? "Turn off" : "Turn on"}
          </button>
        </div>

        <div className="flex flex-wrap gap-x-5 gap-y-2 text-sm">
          <Link className="underline" href="/studio/reports/payouts">Payouts, instant payouts and tax forms</Link>
          <Link className="underline" href="/studio/reports/transactions">Transactions, refunds and disputes</Link>
          <Link className="underline" href="/studio/reports/links">Payment links and QR codes</Link>
        </div>

        <div className="border border-neutral-200 rounded-md p-4 space-y-3">
          <div className="flex items-center justify-between gap-3">
            <div>
              <p className="text-sm font-medium">PayPal</p>
              <p className="text-xs text-neutral-500 mt-0.5">Let clients pay with PayPal.</p>
            </div>
            <button
              className={profile.paypalConnected ? "btn-secondary" : "btn-primary"}
              onClick={() => patch({ paypalConnected: !profile.paypalConnected })}
            >
              {profile.paypalConnected ? "Disconnect" : "Connect"}
            </button>
          </div>
          {profile.paypalConnected ? (
            <div className="space-y-2">
              <div>
                <label className="label">PayPal email</label>
                <input
                  className="input max-w-xs"
                  value={form.paypalEmail}
                  onChange={(e) => setForm({ ...form, paypalEmail: e.target.value })}
                />
              </div>
              {processors?.paypal ? (
                <p className="text-xs text-ok-600">
                  PayPal is connected ({processors.paypalSandbox ? "sandbox" : "live"}), clients pay through PayPal checkout.
                </p>
              ) : null}
            </div>
          ) : null}
        </div>

        <div className="border border-neutral-200 rounded-md p-4 space-y-3">
          <div className="flex items-center justify-between gap-3">
            <div>
              <p className="text-sm font-medium">Manual payments</p>
              <p className="text-xs text-neutral-500 mt-0.5">Cash, check, bank transfer, with instructions for the client.</p>
            </div>
            <button
              className={profile.manualEnabled ? "btn-secondary" : "btn-primary"}
              onClick={() => patch({ manualEnabled: !profile.manualEnabled })}
            >
              {profile.manualEnabled ? "Disable" : "Enable"}
            </button>
          </div>
          {profile.manualEnabled ? (
            <div>
              <label className="label">Instructions shown to clients</label>
              <textarea
                className="input min-h-[50px]"
                value={form.manualInstructions}
                onChange={(e) => setForm({ ...form, manualInstructions: e.target.value })}
              />
            </div>
          ) : null}
        </div>

        <div>
          <p className="label">Shown on client pay pages</p>
          <div className="flex flex-wrap gap-5">
            <Toggle
              on={profile.showStripe}
              label="Card (Stripe)"
              onChange={(v) => patch({ showStripe: v })}
            />
            <Toggle on={profile.showPaypal} label="PayPal" onChange={(v) => patch({ showPaypal: v })} />
            <Toggle on={profile.showManual} label="Manual / pay another way" onChange={(v) => patch({ showManual: v })} />
          </div>
          <p className="text-xs text-neutral-400 mt-2">
            Clients are only charged when payments are connected (see the badge above). Until then pay pages say &ldquo;Payments not
            connected yet&rdquo; and nothing is charged. You can always record a payment you took in person from an invoice.
          </p>
        </div>

        <div>
          <p className="label">Card checkout options</p>
          <p className="text-xs text-neutral-500 mb-2">
            Cards, Apple Pay and Google Pay are always on. Untick anything you don&rsquo;t want clients to see. Each one also has
            to be switched on in your Stripe account to appear.
          </p>
          <div className="flex flex-wrap gap-5" data-testid="pay-methods">
            {OPTIONAL_PAY_METHODS.map((m) => {
              const off = (profile.payMethodsOff ?? "").split(",").filter(Boolean);
              return (
                <Toggle
                  key={m.id}
                  on={!off.includes(m.id)}
                  label={m.label}
                  onChange={(v) => patch({ payMethodsOff: v ? off.filter((x) => x !== m.id) : [...off, m.id] })}
                />
              );
            })}
          </div>
        </div>
      </section>
    </div>
  );
}
