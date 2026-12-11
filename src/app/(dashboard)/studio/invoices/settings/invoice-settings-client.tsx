"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { INVOICE_CURRENCIES, MAX_INVOICE_FIELDS, PAYMENT_TERMS, fmtCurrency, type StudioInvoiceField } from "@/lib/invoice-math";

interface RateRow {
  id: string;
  name: string;
  rate: string;
  isDefault: boolean;
}

export function InvoiceSettingsClient({
  initial,
  legacyTaxId,
  timezone,
  delivery,
}: {
  initial: {
    currency: string;
    terms: string;
    fields: StudioInvoiceField[];
    taxRates: { id: string; name: string; ratePct: number; isDefault: boolean }[];
  };
  legacyTaxId: string;
  timezone: string;
  delivery: { emailConnected: boolean; schedulerConnected: boolean };
}) {
  const router = useRouter();
  const [currency, setCurrency] = useState(initial.currency);
  const [terms, setTerms] = useState(initial.terms);
  const [rates, setRates] = useState<RateRow[]>(initial.taxRates.map((r) => ({ id: r.id, name: r.name, rate: String(r.ratePct), isDefault: r.isDefault })));
  const [fields, setFields] = useState<StudioInvoiceField[]>(initial.fields);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const [error, setError] = useState("");

  const setRate = (i: number, patch: Partial<RateRow>) => setRates(rates.map((r, j) => (j === i ? { ...r, ...patch } : r)));
  const setField = (i: number, patch: Partial<StudioInvoiceField>) => setFields(fields.map((f, j) => (j === i ? { ...f, ...patch } : f)));

  async function save() {
    setBusy(true);
    setError("");
    setMsg("");
    const res = await fetch("/api/studio/invoice-settings", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        currency,
        terms,
        fields,
        taxRates: rates.map((r) => ({ id: r.id, name: r.name, ratePct: parseFloat(r.rate), isDefault: r.isDefault })),
      }),
    });
    const out = await res.json().catch(() => ({}));
    setBusy(false);
    if (!res.ok) return setError(out.error ?? "Could not save. Nothing was changed.");
    setRates((out.taxRates as { id: string; name: string; ratePct: number; isDefault: boolean }[]).map((r) => ({ id: r.id, name: r.name, rate: String(r.ratePct), isDefault: r.isDefault })));
    setFields(out.fields);
    setMsg("Saved");
    router.refresh();
  }

  const defaultTotal = rates.filter((r) => r.isDefault).reduce((s, r) => s + (parseFloat(r.rate) || 0), 0);

  return (
    <div className="space-y-6 max-w-3xl pb-24 sm:pb-0">
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <div>
          <Link href="/studio/invoices" className="text-sm text-neutral-500 hover:text-neutral-900 inline-flex items-center min-h-[44px]">
            ← Invoices
          </Link>
          <h2 className="font-display text-xl">Invoice settings</h2>
          <p className="text-sm text-neutral-500 mt-1">What every new invoice starts with. You can still change any of it on a single invoice.</p>
        </div>
        <div className="hidden sm:flex items-center gap-3">
          {msg ? <span className="text-sm text-ok-600" role="status">{msg}</span> : null}
          <button className="btn-primary min-h-[44px]" disabled={busy} onClick={save}>
            {busy ? "Saving…" : "Save settings"}
          </button>
        </div>
      </div>
      {error ? <p className="text-sm text-red-700 bg-red-50 border border-red-200 rounded-md px-3 py-2" role="alert">{error}</p> : null}

      <section className="card p-5 space-y-4" aria-labelledby="inv-money">
        <h3 id="inv-money" className="font-display text-lg">Currency and due date</h3>
        <div className="grid sm:grid-cols-2 gap-4">
          <div>
            <label className="label" htmlFor="set-currency">Currency for new invoices</label>
            <select id="set-currency" className="input min-h-[44px]" value={currency} onChange={(e) => setCurrency(e.target.value)}>
              {INVOICE_CURRENCIES.map((c) => (
                <option key={c.code} value={c.code}>
                  {c.code}, {c.label}
                </option>
              ))}
            </select>
            <p className="text-xs text-neutral-500 mt-1">Amounts will read like {fmtCurrency(125000, currency)}. Each invoice can use a different currency.</p>
          </div>
          <div>
            <label className="label" htmlFor="set-terms">New invoices are due</label>
            <select id="set-terms" className="input min-h-[44px]" value={terms} onChange={(e) => setTerms(e.target.value)}>
              <option value="">14 days after I make them (a set date)</option>
              {PAYMENT_TERMS.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.label}
                </option>
              ))}
            </select>
            <p className="text-xs text-neutral-500 mt-1">With "after sending", the due date is counted from the day the invoice actually goes out.</p>
          </div>
        </div>
      </section>

      <section className="card p-5 space-y-4" aria-labelledby="inv-tax">
        <div>
          <h3 id="inv-tax" className="font-display text-lg">Tax rates</h3>
          <p className="text-sm text-neutral-500 mt-1">
            Save the taxes you charge once, then add them to an invoice with one tap. An invoice can carry more than one, and any line can be marked as not taxed.
          </p>
        </div>
        {rates.length === 0 ? <p className="text-sm text-neutral-500">No tax rates yet. Invoices start with no tax.</p> : null}
        <div className="space-y-3">
          {rates.map((r, i) => (
            <div key={r.id || `new-${i}`} className="rounded-md border border-neutral-200 p-3 grid grid-cols-[1fr_96px] sm:grid-cols-[1fr_110px_auto_auto] gap-3 items-end">
              <div>
                <label className="label" htmlFor={`rate-name-${i}`}>Name</label>
                <input id={`rate-name-${i}`} className="input min-h-[44px]" placeholder="Sales tax, GST, VAT…" value={r.name} maxLength={40} onChange={(e) => setRate(i, { name: e.target.value })} />
              </div>
              <div>
                <label className="label" htmlFor={`rate-pct-${i}`}>Rate %</label>
                <input id={`rate-pct-${i}`} className="input min-h-[44px] text-right" inputMode="decimal" placeholder="8.25" value={r.rate} onChange={(e) => setRate(i, { rate: e.target.value })} />
              </div>
              <label className="flex items-center gap-2 text-sm min-h-[44px] cursor-pointer">
                <input type="checkbox" className="h-5 w-5" checked={r.isDefault} onChange={(e) => setRate(i, { isDefault: e.target.checked })} />
                On every new invoice
              </label>
              <button type="button" className="text-sm text-red-600 underline min-h-[44px] justify-self-end px-2" onClick={() => setRates(rates.filter((_, j) => j !== i))} aria-label={`Remove ${r.name || "this tax rate"}`}>
                Remove
              </button>
            </div>
          ))}
        </div>
        <div className="flex items-center justify-between gap-3 flex-wrap">
          <button type="button" className="btn-secondary min-h-[44px]" disabled={rates.length >= 20} onClick={() => setRates([...rates, { id: "", name: "", rate: "", isDefault: rates.length === 0 }])}>
            + Add a tax rate
          </button>
          {defaultTotal > 0 ? <span className="text-xs text-neutral-500">New invoices start with {Math.round(defaultTotal * 10000) / 10000}% tax.</span> : null}
        </div>
        <p className="text-xs text-neutral-500">Removing a rate here never changes invoices you already made. Pixora works the tax out for you, but which taxes you must charge is your call or your accountant&apos;s.</p>
      </section>

      <section className="card p-5 space-y-4" aria-labelledby="inv-fields">
        <div>
          <h3 id="inv-fields" className="font-display text-lg">Your details on every invoice</h3>
          <p className="text-sm text-neutral-500 mt-1">
            Business numbers and references printed under your name on invoices, receipts and the printed or PDF copy. Make as many as {MAX_INVOICE_FIELDS}.
          </p>
        </div>
        {legacyTaxId && !fields.some((f) => /tax\s*(id|number|no)/i.test(f.label)) ? (
          <p className="text-sm text-neutral-600 bg-neutral-50 border border-neutral-200 rounded-md px-3 py-2">
            Your Tax ID from Studio settings ({legacyTaxId}) is already printed on invoices. Add your own tax field here to replace it.
          </p>
        ) : null}
        <div className="space-y-3">
          {fields.map((f, i) => (
            <div key={f.id || `nf-${i}`} className="rounded-md border border-neutral-200 p-3 space-y-3">
              <div className="grid sm:grid-cols-2 gap-3">
                <div>
                  <label className="label" htmlFor={`fld-label-${i}`}>What it is called</label>
                  <input id={`fld-label-${i}`} className="input min-h-[44px]" placeholder="VAT number, ABN, PO number…" maxLength={40} value={f.label} onChange={(e) => setField(i, { label: e.target.value })} />
                </div>
                <div>
                  <label className="label" htmlFor={`fld-value-${i}`}>{f.perInvoice ? "Starting value (optional)" : "Value"}</label>
                  <input id={`fld-value-${i}`} className="input min-h-[44px]" maxLength={120} value={f.value} onChange={(e) => setField(i, { value: e.target.value })} />
                </div>
              </div>
              <div className="flex items-center justify-between gap-3 flex-wrap">
                <label className="flex items-center gap-2 text-sm min-h-[44px] cursor-pointer">
                  <input type="checkbox" className="h-5 w-5" checked={f.perInvoice} onChange={(e) => setField(i, { perInvoice: e.target.checked })} />
                  I fill this in on each invoice
                </label>
                <button type="button" className="text-sm text-red-600 underline min-h-[44px] px-2" onClick={() => setFields(fields.filter((_, j) => j !== i))} aria-label={`Remove ${f.label || "this field"}`}>
                  Remove
                </button>
              </div>
            </div>
          ))}
        </div>
        <button type="button" className="btn-secondary min-h-[44px]" disabled={fields.length >= MAX_INVOICE_FIELDS} onClick={() => setFields([...fields, { id: "", label: "", value: "", perInvoice: false }])}>
          + Add a field ({fields.length}/{MAX_INVOICE_FIELDS})
        </button>
      </section>

      <section className="card p-5 space-y-3" aria-labelledby="inv-delivery">
        <h3 id="inv-delivery" className="font-display text-lg">Sending and reminders</h3>
        <ul className="space-y-2 text-sm">
          <li className="flex items-start gap-2" data-email-state={delivery.emailConnected ? "connected" : "none"}>
            <span className={`mt-1 inline-block h-2.5 w-2.5 rounded-full shrink-0 ${delivery.emailConnected ? "bg-ok-600" : "bg-amber-500"}`} aria-hidden />
            <span>
              {delivery.emailConnected
                ? "Email is connected. Invoices, reminders and receipts are delivered to your clients."
                : "Email is not connected yet. Invoices, reminders and receipts are written to your Studio inbox but not delivered, so share the payment link yourself for now. (Needs RESEND_API_KEY on the server.)"}
            </span>
          </li>
          <li className="flex items-start gap-2" data-scheduler-state={delivery.schedulerConnected ? "connected" : "none"}>
            <span className={`mt-1 inline-block h-2.5 w-2.5 rounded-full shrink-0 ${delivery.schedulerConnected ? "bg-ok-600" : "bg-amber-500"}`} aria-hidden />
            <span>
              {delivery.schedulerConnected
                ? "The timer is connected. Scheduled invoices and reminders go out on time, even when you are away."
                : "The timer is not connected yet. Scheduled invoices and reminders go out the next time you open Studio after their time has come, not at the exact minute. (Needs CRON_SECRET on the server.)"}
            </span>
          </li>
        </ul>
        <p className="text-xs text-neutral-500">
          Times use your studio time zone, {timezone.replace(/_/g, " ")}. Reminders for a due date go out at 9:00 in the morning. Change the reminder wording under{" "}
          <Link href="/studio/templates" className="underline">Templates</Link>.
        </p>
      </section>

      {/* Phone: the save button stays in reach at the bottom of the screen. */}
      <div className="sm:hidden fixed bottom-0 inset-x-0 z-30 bg-white border-t border-neutral-200 px-4 py-3 flex items-center gap-3">
        {msg ? <span className="text-sm text-ok-600" role="status">{msg}</span> : null}
        <button className="btn-primary flex-1 min-h-[44px]" disabled={busy} onClick={save}>
          {busy ? "Saving…" : "Save settings"}
        </button>
      </div>
    </div>
  );
}
