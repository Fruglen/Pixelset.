"use client";

import { PayQr } from "@/components/pay-qr";
import { useEffect, useMemo, useState } from "react";
import { INVOICE_TEMPLATES } from "@/lib/invoice-templates";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  INVOICE_CURRENCIES,
  PAYMENT_TERMS,
  currencySymbol,
  fmtCurrency,
  invoiceHeaderLines,
  invoiceTotals,
  offsetLabel,
  taxLabel,
  termsDueDay,
  totalTaxRate,
  type StudioInvoiceField,
  type TaxLine,
} from "@/lib/invoice-math";

interface ItemRow {
  description: string;
  qty: number;
  unitCents: number;
  taxable?: boolean;
}

interface InstRow {
  label: string;
  dueDate: string;
  amount: string;
  paid: boolean;
  remindersSent?: number[];
}

const BADGE: Record<string, string> = {
  PAID: "bg-ok-100 text-ok-700",
  CANCELLED: "bg-neutral-200 text-neutral-600",
  SENT: "bg-blue-100 text-blue-700",
  PARTIAL: "bg-amber-100 text-amber-700",
  OVERDUE: "bg-red-100 text-red-700",
  DRAFT: "bg-neutral-100 text-neutral-600",
  SCHEDULED: "bg-violet-100 text-violet-700",
};

const prettyDay = (day: string) => {
  const d = new Date(`${day}T12:00:00`);
  return isNaN(d.getTime()) ? day : d.toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" });
};

export function InvoiceEditor({
  invoice,
  contacts,
  photos = [],
  studioFields = [],
  legacyTaxId = "",
  savedRates = [],
  delivery = { emailConnected: false, schedulerConnected: false },
  timezone = "America/Chicago",
}: {
  invoice: {
    id: string;
    number: string;
    title: string;
    status: string;
    effectiveStatus: string;
    token: string;
    contactId: string;
    dueDate: string;
    items: ItemRow[];
    taxRate: number;
    discountType: string;
    discountValue: number;
    tipCents: number;
    notes: string;
    bookingTitle: string;
    quoteNumber: string;
    installments: InstRow[];
    template: string;
    reminderSchedule: number[];
    remindersSent: number[];
    featuredPhotoUrl: string;
    paymentMethods?: string[];
    currency: string;
    taxLines: TaxLine[];
    paymentTerms: string;
    scheduledSendLocal: string;
    scheduledLabel: string;
    sentLabel: string;
    headerValues: Record<string, string>;
    moneyIn: boolean;
    clientEmail: string;
  };
  contacts: { id: string; name: string; email?: string }[];
  photos?: { id: string; url: string; filename: string; thumbUrl: string; pickUrl: string }[];
  studioFields?: StudioInvoiceField[];
  legacyTaxId?: string;
  savedRates?: { id: string; name: string; ratePct: number }[];
  delivery?: { emailConnected: boolean; schedulerConnected: boolean };
  timezone?: string;
}) {
  const router = useRouter();
  // M45: a paid invoice can still be edited; a higher total reopens the difference for payment.
  const locked = invoice.status === "CANCELLED";
  const draft = invoice.status === "DRAFT";
  const [showQr, setShowQr] = useState(false);
  const [methods, setMethods] = useState<string[]>(invoice.paymentMethods ?? []);
  const [title, setTitle] = useState(invoice.title);
  const [contactId, setContactId] = useState(invoice.contactId);
  const [dueDate, setDueDate] = useState(invoice.dueDate);
  const [terms, setTerms] = useState(invoice.paymentTerms);
  const [currency, setCurrency] = useState(invoice.currency);
  const [items, setItems] = useState<{ description: string; qty: string; unit: string; taxable: boolean }[]>(
    invoice.items.length
      ? invoice.items.map((it) => ({ description: it.description, qty: String(it.qty), unit: (it.unitCents / 100).toFixed(2), taxable: it.taxable !== false }))
      : [{ description: "", qty: "1", unit: "", taxable: true }]
  );
  const [taxLines, setTaxLines] = useState<TaxLine[]>(invoice.taxLines);
  const [pickRate, setPickRate] = useState("");
  const [customTaxName, setCustomTaxName] = useState("");
  const [customTaxRate, setCustomTaxRate] = useState("");
  const [discountType, setDiscountType] = useState(invoice.discountType);
  const [discountValue, setDiscountValue] = useState(
    invoice.discountType === "FIXED" ? (invoice.discountValue / 100).toFixed(2) : String(invoice.discountValue)
  );
  const [notes, setNotes] = useState(invoice.notes);
  const [headerValues, setHeaderValues] = useState<Record<string, string>>(() => {
    const v: Record<string, string> = {};
    for (const f of studioFields) if (f.perInvoice) v[f.id] = invoice.headerValues[f.id] ?? f.value;
    return v;
  });
  const [featuredPhotoUrl, setFeaturedPhotoUrl] = useState(invoice.featuredPhotoUrl);
  const [template, setTemplate] = useState(invoice.template);
  const [schedule, setSchedule] = useState<number[]>(invoice.reminderSchedule);
  const [newOffset, setNewOffset] = useState("7");
  const [insts, setInsts] = useState<InstRow[]>(invoice.installments);
  const [sendAt, setSendAt] = useState(invoice.scheduledSendLocal);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const [error, setError] = useState("");
  const [copied, setCopied] = useState(false);
  const [origin, setOrigin] = useState("");
  useEffect(() => setOrigin(window.location.origin), []);

  const money = (cents: number) => fmtCurrency(cents, currency);
  const sym = currencySymbol(currency);
  const cleanItems = () =>
    items.map((it) => ({
      description: it.description,
      qty: parseFloat(it.qty) || 0,
      unitCents: Math.round((parseFloat(it.unit) || 0) * 100),
      taxable: it.taxable,
    }));

  const totals = useMemo(
    () =>
      invoiceTotals({
        items: cleanItems(),
        taxLines,
        discountType,
        discountValue: discountType === "FIXED" ? Math.round((parseFloat(discountValue) || 0) * 100) : parseFloat(discountValue) || 0,
        tipCents: invoice.tipCents,
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [items, taxLines, discountType, discountValue, invoice.tipCents]
  );

  const scheduledTotal = insts.reduce((n, i) => n + Math.round((parseFloat(i.amount) || 0) * 100), 0);
  const today = new Date().toISOString().slice(0, 10);
  const termsPreview = terms ? termsDueDay(terms, today) : null;
  const headerLines = invoiceHeaderLines(studioFields, headerValues, legacyTaxId);
  const perInvoiceFields = studioFields.filter((f) => f.perInvoice);
  const contact = contacts.find((c) => c.id === contactId);
  const clientEmail = contact ? contact.email ?? "" : "";

  function payload(extra: Record<string, unknown> = {}) {
    return {
      title,
      contactId: contactId || null,
      dueDate: dueDate || null,
      paymentTerms: terms,
      currency,
      items: cleanItems()
        .filter((it) => it.description.trim())
        .map((it) => ({ description: it.description, qty: it.qty, unitCents: it.unitCents, ...(it.taxable ? {} : { taxable: false }) })),
      taxLines,
      discountType,
      discountValue:
        discountType === "FIXED" ? Math.round((parseFloat(discountValue) || 0) * 100) : Math.round(parseFloat(discountValue) || 0),
      notes,
      headerFields: headerValues,
      featuredPhotoUrl,
      template,
      reminderSchedule: schedule,
      installments: insts.map((i) => ({
        label: i.label,
        dueDate: i.dueDate,
        amountCents: Math.round((parseFloat(i.amount) || 0) * 100),
        paid: i.paid,
      })),
      ...extra,
    };
  }

  async function patch(extra: Record<string, unknown> = {}): Promise<Record<string, unknown> | null> {
    setError("");
    setMsg("");
    setBusy(true);
    // A paid or cancelled invoice keeps its contents; only the action is sent.
    const res = await fetch(`/api/studio/invoices/${invoice.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(locked ? extra : payload(extra)),
    });
    const out = await res.json().catch(() => ({}));
    setBusy(false);
    if (!res.ok) {
      setError(out.error ?? "Could not save. Nothing was changed.");
      return null;
    }
    router.refresh();
    return out;
  }

  async function save() {
    const ok = await patch();
    if (ok) {
      setMsg("Saved");
      setTimeout(() => setMsg(""), 2500);
    }
  }

  async function sendNow() {
    if (!clientEmail && !confirm("This invoice has no client email, so nothing will be emailed. Mark it as sent and share the link yourself?")) return;
    const out = await patch({ action: "send" });
    if (out) setMsg(out.delivered ? "Sent to your client." : `Marked as sent. ${String(out.note ?? "")}`);
  }

  async function scheduleSend() {
    const out = await patch({ action: "schedule", scheduledSendLocal: sendAt });
    if (out) setMsg(`Scheduled for ${String(out.scheduledFor ?? "")}.`);
  }

  function addTax(line: TaxLine) {
    if (!(line.ratePct > 0) || line.ratePct > 100) return setError("Enter a tax rate between 0 and 100.");
    if (taxLines.length >= 5) return setError("An invoice can carry up to 5 tax rates.");
    if (totalTaxRate([...taxLines, line]) > 100) return setError("The tax rates add up to more than 100%.");
    setError("");
    setTaxLines([...taxLines, { name: line.name.trim() || "Tax", ratePct: line.ratePct }]);
  }

  function splitInto(n: number) {
    const total = totals.total;
    const base = Math.floor(total / n);
    const rows: InstRow[] = [];
    const start = new Date();
    for (let i = 0; i < n; i++) {
      const due = new Date(start);
      due.setMonth(due.getMonth() + i);
      rows.push({
        label: i === 0 ? "Deposit" : `Payment ${i + 1}`,
        dueDate: due.toISOString().slice(0, 10),
        amount: ((i === n - 1 ? total - base * (n - 1) : base) / 100).toFixed(2),
        paid: false,
      });
    }
    setInsts(rows);
  }

  async function remove() {
    if (!confirm("Delete this invoice?")) return;
    await fetch(`/api/studio/invoices/${invoice.id}`, { method: "DELETE" });
    router.push("/studio/invoices");
    router.refresh();
  }

  const payLink = `/pay/${invoice.token}`;
  const fullLink = `${origin}${payLink}`;
  const scheduled = draft && !!invoice.scheduledLabel;
  const badge = scheduled ? "SCHEDULED" : invoice.effectiveStatus;

  async function copyLink() {
    try {
      await navigator.clipboard.writeText(fullLink);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setError("Could not copy. Press and hold the link to copy it.");
    }
  }

  async function shareLink() {
    const data = { title: `Invoice ${invoice.number}`, text: `Invoice ${invoice.number}, ${money(totals.total)}`, url: fullLink };
    if (typeof navigator !== "undefined" && "share" in navigator) {
      try {
        await navigator.share(data);
      } catch {
        /* closed the share sheet */
      }
    } else copyLink();
  }

  return (
    <div className="space-y-6 max-w-3xl">
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <div className="flex items-center gap-3">
          <Link href="/studio/invoices" className="text-sm text-neutral-500 hover:text-neutral-900 inline-flex items-center min-h-[44px]">
            ← Invoices
          </Link>
          <h2 className="font-display text-lg">{invoice.number}</h2>
          <span className={`text-[10px] px-2 py-0.5 rounded-full font-medium ${BADGE[badge] ?? BADGE.DRAFT}`} data-invoice-status={badge}>
            {badge === "PARTIAL" ? "PARTIALLY PAID" : badge}
          </span>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          <button className="btn-danger min-h-[44px]" onClick={remove}>
            Delete
          </button>
          {!locked ? (
            <button className="btn-secondary min-h-[44px]" disabled={busy} onClick={save}>
              Save
            </button>
          ) : null}
          {invoice.status === "SENT" ? (
            <>
              <button className="btn-secondary min-h-[44px]" disabled={busy} onClick={() => patch({ action: "revertToDraft" })}>
                Revert to draft
              </button>
              <button className="btn-secondary min-h-[44px]" disabled={busy} onClick={() => setShowQr(true)}>
                Take payment in person
              </button>
              <button
                className="btn-secondary min-h-[44px]"
                disabled={busy}
                onClick={() => {
                  if (confirm("Cancel this invoice? Your client will see that nothing is due. Payments already made stay recorded.")) patch({ action: "cancel" });
                }}
              >
                Cancel invoice
              </button>
              <button className="btn-primary min-h-[44px]" disabled={busy} onClick={() => patch({ action: "markPaid" })}>
                Mark paid
              </button>
            </>
          ) : invoice.status === "CANCELLED" ? (
            <button className="btn-secondary min-h-[44px]" disabled={busy} onClick={() => patch({ action: "reopen" })}>
              Reopen invoice
            </button>
          ) : null}
        </div>
      </div>
      {msg ? <p className="text-sm text-ok-700 bg-ok-50 border border-ok-200 rounded-md px-3 py-2" role="status">{msg}</p> : null}
      {error ? <p className="text-sm text-red-700 bg-red-50 border border-red-200 rounded-md px-3 py-2" role="alert">{error}</p> : null}
      {showQr ? (
        <PayQr
          path={payLink}
          title={`Invoice ${invoice.number}`}
          note="The invoice turns paid by itself as soon as the payment goes through."
          onClose={() => {
            setShowQr(false);
            router.refresh();
          }}
        />
      ) : null}
      {invoice.status === "CANCELLED" ? (
        <p className="text-sm text-neutral-700 bg-neutral-100 border border-neutral-200 rounded-md px-3 py-2">
          This invoice is cancelled. Your client sees that nothing is due. Payments made before it was cancelled stay in your records.
        </p>
      ) : null}
      {invoice.effectiveStatus === "OVERDUE" ? (
        <p className="text-sm text-red-700 bg-red-50 border border-red-200 rounded-md px-3 py-2">
          A payment on this invoice is past its due date. Your client sees it as overdue on their payment page.
        </p>
      ) : null}

      {draft ? (
        <section className="card p-5 space-y-4" aria-labelledby="send-h">
          <div>
            <h3 id="send-h" className="font-display text-lg">Send this invoice</h3>
            <p className="text-sm text-neutral-500 mt-1">
              {clientEmail ? `It goes to ${clientEmail} with a link to view and pay.` : "Choose a client with an email address below to email it. You can also send it with no email and share the link yourself."}
            </p>
          </div>
          {scheduled ? (
            <div className="rounded-md border border-violet-200 bg-violet-50 px-3 py-3 text-sm text-violet-900 flex items-center justify-between gap-3 flex-wrap" data-scheduled="1">
              <span>
                Scheduled to send <strong>{invoice.scheduledLabel}</strong>.
              </span>
              <button className="btn-secondary min-h-[44px]" disabled={busy} onClick={() => patch({ action: "unschedule" })}>
                Cancel the schedule
              </button>
            </div>
          ) : null}
          <div className="grid sm:grid-cols-[auto_1fr] gap-4 items-end">
            <button className="btn-primary min-h-[44px]" disabled={busy} onClick={sendNow}>
              Send now
            </button>
            <div className="flex items-end gap-2 flex-wrap">
              <div className="flex-1 min-w-[200px]">
                <label className="label" htmlFor="send-at">Or send later ({timezone.replace(/_/g, " ")} time)</label>
                <input id="send-at" type="datetime-local" className="input min-h-[44px]" value={sendAt} onChange={(e) => setSendAt(e.target.value)} />
              </div>
              <button className="btn-secondary min-h-[44px]" disabled={busy || !sendAt} onClick={scheduleSend}>
                {scheduled ? "Change time" : "Schedule"}
              </button>
            </div>
          </div>
          {!delivery.emailConnected ? (
            <p className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-md px-3 py-2" data-email-state="none">
              Email is not connected yet, so the invoice will be marked as sent and written to your Studio inbox but not delivered. Copy the payment link to your client yourself.
            </p>
          ) : null}
          {!delivery.schedulerConnected ? (
            <p className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-md px-3 py-2" data-scheduler-state="none">
              The timer is not connected yet. A scheduled invoice goes out the next time you open Studio after its time, not at the exact minute.
            </p>
          ) : null}
        </section>
      ) : null}

      {!draft && invoice.status !== "CANCELLED" ? (
        <section className="card p-4 space-y-3" aria-labelledby="share-h">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <h3 id="share-h" className="text-sm font-medium">Share link</h3>
            {invoice.sentLabel ? <span className="text-xs text-neutral-500">Sent {invoice.sentLabel}</span> : null}
          </div>
          <input className="input font-mono text-xs min-h-[44px]" readOnly aria-label="Payment link" value={origin ? fullLink : payLink} onFocus={(e) => e.target.select()} />
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            <button className="btn-primary min-h-[44px]" onClick={copyLink}>
              {copied ? "Copied" : "Copy link"}
            </button>
            <button className="btn-secondary min-h-[44px]" onClick={() => setShowQr(true)}>
              Show QR code
            </button>
            <button className="btn-secondary min-h-[44px]" onClick={shareLink}>
              Share…
            </button>
            <a href={payLink} target="_blank" rel="noreferrer" className="btn-secondary min-h-[44px] text-center">
              Open ↗
            </a>
          </div>
          <p className="text-xs text-neutral-500">
            Anyone with this link can view and pay the invoice, no account needed.{" "}
            <a className="underline" href={`${payLink}/receipt`} target="_blank" rel="noreferrer">
              Receipt and print view ↗
            </a>
          </p>
        </section>
      ) : null}

      {!draft && invoice.status !== "CANCELLED" ? (
        <div className="card p-4 space-y-2">
          <p className="text-sm font-medium">Ways to pay this invoice</p>
          <div className="flex flex-wrap gap-x-5 gap-y-2 text-sm">
            {[
              { id: "card", label: "Card, Apple Pay, Google Pay" },
              { id: "paypal", label: "PayPal" },
              { id: "manual", label: "Directly to you (cash, transfer)" },
            ].map((m) => {
              const on = methods.length === 0 || methods.includes(m.id);
              return (
                <label key={m.id} className="flex items-center gap-2 min-h-[44px]">
                  <input
                    type="checkbox"
                    checked={on}
                    onChange={(e) => {
                      const all = ["card", "paypal", "manual"];
                      const cur = methods.length === 0 ? all : methods;
                      const next = e.target.checked ? Array.from(new Set([...cur, m.id])) : cur.filter((x) => x !== m.id);
                      if (next.length === 0) return;
                      const saved = next.length === all.length ? [] : next;
                      setMethods(saved);
                      patch({ paymentMethods: next.length === all.length ? [] : next });
                    }}
                  />
                  {m.label}
                </label>
              );
            })}
          </div>
          <p className="text-xs text-neutral-500">
            Only the ways you have switched on in Studio settings are offered. To refund a payment on this invoice, open{" "}
            <Link href="/studio/reports/transactions" className="underline">Transactions</Link>.
          </p>
        </div>
      ) : null}

      <section className="card p-5 space-y-4">
        <div className="grid sm:grid-cols-2 gap-3">
          <div>
            <label className="label" htmlFor="inv-title">Title</label>
            <input id="inv-title" className="input min-h-[44px]" disabled={locked} value={title} onChange={(e) => setTitle(e.target.value)} />
          </div>
          <div>
            <label className="label" htmlFor="inv-client">Client</label>
            <select id="inv-client" className="input min-h-[44px]" disabled={locked} value={contactId} onChange={(e) => setContactId(e.target.value)}>
              <option value="">None</option>
              {contacts.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="label" htmlFor="inv-terms">Due</label>
            <select id="inv-terms" className="input min-h-[44px]" disabled={locked || !draft} value={terms} onChange={(e) => setTerms(e.target.value)}>
              <option value="">On a set date</option>
              {PAYMENT_TERMS.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.label}
                </option>
              ))}
            </select>
            {terms && draft ? (
              <p className="text-xs text-neutral-500 mt-1" data-terms-preview="1">
                Counted from the day it is sent. If it went out today it would be due {termsPreview ? prettyDay(termsPreview) : ""}.
              </p>
            ) : null}
          </div>
          {!terms || !draft ? (
            <div>
              <label className="label" htmlFor="inv-due">Due date</label>
              <input id="inv-due" type="date" className="input min-h-[44px]" disabled={locked} value={dueDate} onChange={(e) => setDueDate(e.target.value)} />
              {!draft && terms ? <p className="text-xs text-neutral-500 mt-1">Set from your terms when it was sent. You can still move it.</p> : null}
            </div>
          ) : null}
          <div>
            <label className="label" htmlFor="inv-currency">Currency</label>
            <select id="inv-currency" className="input min-h-[44px]" disabled={locked || invoice.moneyIn} value={currency} onChange={(e) => setCurrency(e.target.value)}>
              {INVOICE_CURRENCIES.map((c) => (
                <option key={c.code} value={c.code}>
                  {c.code}, {c.label}
                </option>
              ))}
            </select>
            {invoice.moneyIn ? <p className="text-xs text-neutral-500 mt-1">A payment was made, so the currency is fixed.</p> : null}
          </div>
        </div>
        {invoice.bookingTitle || invoice.quoteNumber ? (
          <p className="text-xs text-neutral-400">
            {invoice.bookingTitle ? `Linked booking: ${invoice.bookingTitle}. ` : ""}
            {invoice.quoteNumber ? `Converted from quote ${invoice.quoteNumber}.` : ""}
          </p>
        ) : null}
      </section>

      {studioFields.length > 0 || legacyTaxId ? (
        <section className="card p-5 space-y-3" aria-labelledby="hdr-h">
          <div className="flex items-center justify-between gap-3 flex-wrap">
            <h3 id="hdr-h" className="font-display text-lg">Your details on this invoice</h3>
            <Link href="/studio/invoices/settings" className="text-sm underline text-neutral-500 inline-flex items-center min-h-[44px]">
              Edit fields
            </Link>
          </div>
          {perInvoiceFields.length > 0 ? (
            <div className="grid sm:grid-cols-2 gap-3">
              {perInvoiceFields.map((f) => (
                <div key={f.id}>
                  <label className="label" htmlFor={`hf-${f.id}`}>{f.label}</label>
                  <input
                    id={`hf-${f.id}`}
                    className="input min-h-[44px]"
                    disabled={locked}
                    maxLength={120}
                    value={headerValues[f.id] ?? ""}
                    onChange={(e) => setHeaderValues({ ...headerValues, [f.id]: e.target.value })}
                  />
                </div>
              ))}
            </div>
          ) : null}
          {headerLines.length > 0 ? (
            <dl className="text-sm text-neutral-600 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1" data-header-lines="1">
              {headerLines.map((l, i) => (
                <div key={i} className="contents">
                  <dt className="text-neutral-400">{l.label}</dt>
                  <dd>{l.value}</dd>
                </div>
              ))}
            </dl>
          ) : (
            <p className="text-sm text-neutral-500">Nothing is filled in yet, so no extra lines are printed.</p>
          )}
        </section>
      ) : (
        <p className="text-xs text-neutral-500">
          Need a tax ID, business number or PO number on your invoices?{" "}
          <Link href="/studio/invoices/settings" className="underline">Add your own header fields</Link>.
        </p>
      )}

      <section className="card p-5 space-y-3">
        <h3 className="font-display text-lg">Line items</h3>
        <div className="space-y-3">
          {items.map((it, i) => (
            <div key={i} className="rounded-md border border-neutral-200 p-3 space-y-2 sm:border-0 sm:p-0 sm:space-y-0 sm:grid sm:grid-cols-[1fr_70px_100px_96px_auto_auto] sm:gap-2 sm:items-center">
              <input
                className="input min-h-[44px]"
                placeholder="Description"
                aria-label={`Item ${i + 1} description`}
                disabled={locked}
                value={it.description}
                onChange={(e) => setItems(items.map((x, j) => (j === i ? { ...x, description: e.target.value } : x)))}
              />
              <div className="grid grid-cols-[72px_1fr_1fr] gap-2 items-center sm:contents">
                <input
                  className="input text-right min-h-[44px]"
                  aria-label={`Item ${i + 1} quantity`}
                  inputMode="decimal"
                  disabled={locked}
                  value={it.qty}
                  onChange={(e) => setItems(items.map((x, j) => (j === i ? { ...x, qty: e.target.value } : x)))}
                />
                <input
                  className="input text-right min-h-[44px]"
                  placeholder="0.00"
                  aria-label={`Item ${i + 1} price in ${currency}`}
                  inputMode="decimal"
                  disabled={locked}
                  value={it.unit}
                  onChange={(e) => setItems(items.map((x, j) => (j === i ? { ...x, unit: e.target.value } : x)))}
                />
                <span className="text-sm text-right text-neutral-600">
                  {money(Math.round((parseFloat(it.qty) || 0) * Math.round((parseFloat(it.unit) || 0) * 100)))}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2 sm:contents">
                <label className="flex items-center gap-2 text-xs min-h-[44px] cursor-pointer whitespace-nowrap">
                  <input
                    type="checkbox"
                    className="h-5 w-5"
                    disabled={locked}
                    checked={it.taxable}
                    onChange={(e) => setItems(items.map((x, j) => (j === i ? { ...x, taxable: e.target.checked } : x)))}
                  />
                  Taxed
                </label>
                {!locked ? (
                  <button className="text-xs text-red-600 underline min-h-[44px] min-w-[44px]" aria-label={`Remove item ${i + 1}`} onClick={() => setItems(items.filter((_, j) => j !== i))}>
                    ✕
                  </button>
                ) : (
                  <span />
                )}
              </div>
            </div>
          ))}
        </div>
        {!locked ? (
          <button className="btn-secondary min-h-[44px]" onClick={() => setItems([...items, { description: "", qty: "1", unit: "", taxable: true }])}>
            + Line item
          </button>
        ) : null}

        <div className="pt-3 border-t border-neutral-100 space-y-3">
          <div className="flex items-center justify-between gap-3 flex-wrap">
            <p className="label !mb-0">Tax</p>
            <Link href="/studio/invoices/settings" className="text-xs underline text-neutral-500 inline-flex items-center min-h-[44px]">
              Manage saved tax rates
            </Link>
          </div>
          <div className="flex flex-wrap gap-2" data-tax-lines={taxLines.length}>
            {taxLines.length === 0 ? <span className="text-sm text-neutral-500">No tax on this invoice.</span> : null}
            {taxLines.map((l, i) => (
              <span key={i} className="inline-flex items-center gap-1 text-sm border border-neutral-300 rounded-full pl-3 pr-1 min-h-[36px]">
                {taxLabel(l)}
                {!locked ? (
                  <button className="text-neutral-500 hover:text-red-600 min-h-[36px] min-w-[36px]" aria-label={`Remove ${l.name}`} onClick={() => setTaxLines(taxLines.filter((_, j) => j !== i))}>
                    ×
                  </button>
                ) : null}
              </span>
            ))}
          </div>
          {!locked ? (
            <div className="grid sm:grid-cols-2 gap-3">
              {savedRates.length > 0 ? (
                <div className="flex items-end gap-2">
                  <div className="flex-1">
                    <label className="label" htmlFor="tax-pick">Add a saved rate</label>
                    <select id="tax-pick" className="input min-h-[44px]" value={pickRate} onChange={(e) => setPickRate(e.target.value)}>
                      <option value="">Choose…</option>
                      {savedRates.map((r) => (
                        <option key={r.id} value={r.id}>
                          {r.name} ({r.ratePct}%)
                        </option>
                      ))}
                    </select>
                  </div>
                  <button
                    className="btn-secondary min-h-[44px]"
                    disabled={!pickRate}
                    onClick={() => {
                      const r = savedRates.find((x) => x.id === pickRate);
                      if (r) addTax({ name: r.name, ratePct: r.ratePct });
                      setPickRate("");
                    }}
                  >
                    Add
                  </button>
                </div>
              ) : null}
              <div className="flex items-end gap-2">
                <div className="flex-1 min-w-0">
                  <label className="label" htmlFor="tax-name">One-off tax</label>
                  <input id="tax-name" className="input min-h-[44px]" placeholder="Name" maxLength={40} value={customTaxName} onChange={(e) => setCustomTaxName(e.target.value)} />
                </div>
                <div className="w-20">
                  <label className="label" htmlFor="tax-rate">Rate %</label>
                  <input id="tax-rate" className="input text-right min-h-[44px]" inputMode="decimal" value={customTaxRate} onChange={(e) => setCustomTaxRate(e.target.value)} />
                </div>
                <button
                  className="btn-secondary min-h-[44px]"
                  disabled={!customTaxRate}
                  onClick={() => {
                    addTax({ name: customTaxName || "Tax", ratePct: Math.round((parseFloat(customTaxRate) || 0) * 10000) / 10000 });
                    setCustomTaxName("");
                    setCustomTaxRate("");
                  }}
                >
                  Add
                </button>
              </div>
            </div>
          ) : null}
        </div>

        <div className="grid sm:grid-cols-3 gap-3 pt-3 border-t border-neutral-100">
          <div>
            <label className="label" htmlFor="inv-disc">Discount</label>
            <select id="inv-disc" className="input min-h-[44px]" disabled={locked} value={discountType} onChange={(e) => setDiscountType(e.target.value)}>
              <option value="NONE">None</option>
              <option value="PERCENT">Percent off</option>
              <option value="FIXED">Amount off</option>
            </select>
          </div>
          {discountType !== "NONE" ? (
            <div>
              <label className="label" htmlFor="inv-disc-v">{discountType === "PERCENT" ? "Discount (%)" : `Discount (${sym})`}</label>
              <input id="inv-disc-v" className="input min-h-[44px]" inputMode="decimal" disabled={locked} value={discountValue} onChange={(e) => setDiscountValue(e.target.value)} />
            </div>
          ) : null}
        </div>

        <div className="flex justify-end">
          <div className="w-full sm:w-72 text-sm space-y-1" data-totals="1">
            <div className="flex justify-between text-neutral-600">
              <span>Subtotal</span>
              <span>{money(totals.subtotal)}</span>
            </div>
            {totals.discount > 0 ? (
              <div className="flex justify-between text-neutral-600">
                <span>Discount</span>
                <span>-{money(totals.discount)}</span>
              </div>
            ) : null}
            {totals.taxes.map((t, i) => (
              <div key={i} className="flex justify-between text-neutral-600">
                <span>{taxLabel(t)}</span>
                <span>{money(t.cents)}</span>
              </div>
            ))}
            {totals.taxes.length > 0 && totals.taxableBase !== totals.subtotal - totals.discount ? (
              <p className="text-xs text-neutral-400 text-right">Tax is charged on {money(totals.taxableBase)} (the taxed lines, after discount).</p>
            ) : null}
            {totals.tip > 0 ? (
              <div className="flex justify-between text-neutral-600">
                <span>Tip received</span>
                <span>{money(totals.tip)}</span>
              </div>
            ) : null}
            <div className="flex justify-between font-semibold border-t border-neutral-200 pt-1">
              <span>Total ({currency})</span>
              <span>{money(totals.total)}</span>
            </div>
          </div>
        </div>
      </section>

      <section className="card p-5 space-y-3">
        <div className="flex items-center justify-between flex-wrap gap-2">
          <h3 className="font-display text-lg">Payment schedule</h3>
          {!locked ? (
            <div className="flex items-center gap-2 text-xs flex-wrap">
              <span className="text-neutral-500">Split into</span>
              {[2, 3, 4, 6, 12].map((n) => (
                <button key={n} className="btn-secondary !px-3 min-h-[44px] text-xs" onClick={() => splitInto(n)}>
                  {n}
                </button>
              ))}
              <button className="btn-secondary !px-3 min-h-[44px] text-xs" onClick={() => setInsts([])}>
                Clear
              </button>
            </div>
          ) : null}
        </div>
        {insts.length === 0 ? (
          <p className="text-sm text-neutral-500">
            No schedule, the client pays the full balance in one payment by the due date above. Add up to 12 payments, each with its own due date.
          </p>
        ) : (
          <div className="space-y-3">
            {insts.map((inst, i) => {
              const late = !inst.paid && !draft && inst.dueDate && inst.dueDate < today;
              return (
                <div key={i} className={`rounded-md border p-3 space-y-2 sm:border-0 sm:p-0 sm:space-y-0 sm:grid sm:grid-cols-[1fr_150px_110px_auto_auto] sm:gap-2 sm:items-center ${late ? "border-red-200 bg-red-50 sm:bg-transparent" : "border-neutral-200"}`}>
                  <input
                    className="input min-h-[44px]"
                    placeholder={`Payment ${i + 1}`}
                    aria-label={`Payment ${i + 1} name`}
                    disabled={locked}
                    value={inst.label}
                    onChange={(e) => setInsts(insts.map((x, j) => (j === i ? { ...x, label: e.target.value } : x)))}
                  />
                  <div className="grid grid-cols-2 gap-2 sm:contents">
                    <input
                      type="date"
                      className="input min-h-[44px]"
                      aria-label={`Payment ${i + 1} due date`}
                      disabled={locked}
                      value={inst.dueDate}
                      onChange={(e) => setInsts(insts.map((x, j) => (j === i ? { ...x, dueDate: e.target.value } : x)))}
                    />
                    <input
                      className="input text-right min-h-[44px]"
                      aria-label={`Payment ${i + 1} amount in ${currency}`}
                      inputMode="decimal"
                      disabled={locked}
                      value={inst.amount}
                      onChange={(e) => setInsts(insts.map((x, j) => (j === i ? { ...x, amount: e.target.value } : x)))}
                    />
                  </div>
                  <div className="flex items-center justify-between gap-2 sm:contents">
                    <label className="flex items-center gap-2 text-xs cursor-pointer min-h-[44px]">
                      <input
                        type="checkbox"
                        className="h-5 w-5"
                        checked={inst.paid}
                        disabled={locked}
                        onChange={(e) => setInsts(insts.map((x, j) => (j === i ? { ...x, paid: e.target.checked } : x)))}
                      />
                      Paid
                      {late ? <span className="text-red-700 font-medium" data-overdue="1">Overdue</span> : null}
                    </label>
                    {!locked ? (
                      <button className="text-xs text-red-600 underline min-h-[44px] min-w-[44px]" aria-label={`Remove payment ${i + 1}`} onClick={() => setInsts(insts.filter((_, j) => j !== i))}>
                        ✕
                      </button>
                    ) : (
                      <span />
                    )}
                  </div>
                </div>
              );
            })}
            <div className="flex items-center justify-between text-xs pt-1 gap-3 flex-wrap">
              {!locked && insts.length < 12 ? (
                <button
                  className="btn-secondary min-h-[44px] text-xs"
                  onClick={() =>
                    setInsts([
                      ...insts,
                      { label: `Payment ${insts.length + 1}`, dueDate: new Date().toISOString().slice(0, 10), amount: "0.00", paid: false },
                    ])
                  }
                >
                  + Payment ({insts.length}/12)
                </button>
              ) : (
                <span />
              )}
              <span className={scheduledTotal === totals.total ? "text-ok-600" : "text-amber-600"}>
                Scheduled {money(scheduledTotal)} of {money(totals.total)}
                {scheduledTotal !== totals.total ? ", amounts don't match the total" : " ✓"}
              </span>
            </div>
          </div>
        )}
      </section>

      <section className="card p-5 space-y-3">
        <div>
          <h2 className="font-display text-lg">Payment reminders</h2>
          <p className="text-sm text-neutral-500 mt-1">
            Emailed at 9:00 in the morning while money is still owed, counted from{" "}
            {insts.length > 0 ? "each payment's own due date" : dueDate || terms ? "the due date" : "the due date (set one to switch reminders on)"}. A payment that is already paid is never reminded.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {schedule.length === 0 ? <span className="text-sm text-neutral-400">No reminders. Your client is not chased.</span> : null}
          {schedule.map((o) => (
            <span key={o} className="inline-flex items-center gap-1.5 text-xs border border-neutral-300 rounded-full pl-3 pr-1 min-h-[36px]">
              {offsetLabel(o)}
              {insts.length === 0 && invoice.remindersSent.includes(o) ? <span className="text-ok-600">sent</span> : null}
              <button className="text-neutral-400 hover:text-red-600 min-h-[36px] min-w-[36px]" aria-label={`Remove reminder ${offsetLabel(o)}`} disabled={locked} onClick={() => setSchedule(schedule.filter((x) => x !== o))}>
                ×
              </button>
            </span>
          ))}
        </div>
        {insts.some((i) => (i.remindersSent ?? []).length > 0) ? (
          <ul className="text-xs text-neutral-500 space-y-0.5" data-installment-reminders="1">
            {insts.map((inst, i) =>
              (inst.remindersSent ?? []).length ? (
                <li key={i}>
                  {inst.label || `Payment ${i + 1}`}: sent {(inst.remindersSent ?? []).map((o) => offsetLabel(o).toLowerCase()).join(", ")}
                </li>
              ) : null
            )}
          </ul>
        ) : null}
        <div className="flex items-center gap-2 text-sm flex-wrap">
          <input className="input w-20 min-h-[44px]" inputMode="numeric" aria-label="Number of days" value={newOffset} onChange={(e) => setNewOffset(e.target.value)} />
          <span className="text-neutral-500">days</span>
          <button
            className="btn-secondary min-h-[44px]"
            disabled={locked}
            onClick={() => {
              const n = Math.abs(parseInt(newOffset) || 0);
              setSchedule(Array.from(new Set([...schedule, -n])).sort((a, b) => a - b));
            }}
          >
            Before due
          </button>
          <button className="btn-secondary min-h-[44px]" disabled={locked} onClick={() => setSchedule(Array.from(new Set([...schedule, 0])).sort((a, b) => a - b))}>
            On due date
          </button>
          <button
            className="btn-secondary min-h-[44px]"
            disabled={locked}
            onClick={() => {
              const n = Math.abs(parseInt(newOffset) || 0);
              setSchedule(Array.from(new Set([...schedule, n])).sort((a, b) => a - b));
            }}
          >
            After due
          </button>
        </div>
        {!delivery.emailConnected ? (
          <p className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-md px-3 py-2">
            Email is not connected yet. Reminders are written to your Studio inbox when they come due, but they are not delivered to your client.
          </p>
        ) : !delivery.schedulerConnected ? (
          <p className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-md px-3 py-2">
            The timer is not connected yet, so reminders go out the next time you open Studio on or after their day.
          </p>
        ) : null}
        <p className="text-xs text-neutral-400">Save the invoice to apply changes. Edit the wording under Templates, Invoice payment reminder.</p>
      </section>

      <section className="card p-5 space-y-3">
        <h2 className="font-display text-lg">Featured photo</h2>
        <p className="text-sm text-neutral-500">
          Shown at the top of the client&apos;s invoice and pay page. Pick one of your gallery photos or paste an image address.
        </p>
        {featuredPhotoUrl ? (
          <div className="flex items-start gap-3">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={featuredPhotoUrl} alt="Featured" className="w-40 h-28 object-cover rounded-md border border-neutral-200" />
            <button className="text-sm underline text-red-500 min-h-[44px]" disabled={locked} onClick={() => setFeaturedPhotoUrl("")}>
              Remove
            </button>
          </div>
        ) : null}
        {photos.length > 0 ? (
          <div className="grid grid-cols-4 sm:grid-cols-6 gap-2">
            {photos.map((p) => (
              <button
                key={p.id}
                type="button"
                disabled={locked}
                title={p.filename}
                onClick={() => setFeaturedPhotoUrl(p.pickUrl)}
                className={`rounded-md overflow-hidden border ${
                  featuredPhotoUrl === p.pickUrl ? "border-neutral-900 ring-1 ring-neutral-900" : "border-neutral-200"
                }`}
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={p.thumbUrl} alt={p.filename} className="w-full h-16 object-cover" />
              </button>
            ))}
          </div>
        ) : null}
        <input
          className="input min-h-[44px]"
          placeholder="…or paste an image address (https://…)"
          aria-label="Featured photo address"
          disabled={locked}
          value={featuredPhotoUrl}
          onChange={(e) => setFeaturedPhotoUrl(e.target.value)}
        />
        <p className="text-xs text-neutral-400">Save the invoice to apply the change.</p>
      </section>

      <section className="card p-5 space-y-3">
        <div className="flex items-center justify-between gap-3 flex-wrap">
          <h2 className="font-display text-lg">Template</h2>
          <a className="text-sm underline text-neutral-500 inline-flex items-center min-h-[44px]" href={`/pay/${invoice.token}?template=${template}`} target="_blank" rel="noreferrer">
            Preview the client view ↗
          </a>
        </div>
        <div className="grid sm:grid-cols-3 gap-2">
          {INVOICE_TEMPLATES.map((t) => (
            <label
              key={t.id}
              className={`card p-3 cursor-pointer text-sm ${template === t.id ? "ring-1 ring-neutral-900 border-neutral-900" : ""}`}
            >
              <input type="radio" className="mr-2" disabled={locked} checked={template === t.id} onChange={() => setTemplate(t.id)} />
              <span className="font-medium">{t.name}</span>
              <span className="block text-xs text-neutral-500 mt-1">{t.description}</span>
            </label>
          ))}
        </div>
      </section>

      <section className="card p-5">
        <label className="label" htmlFor="inv-notes">Notes (shown on the invoice)</label>
        <textarea id="inv-notes" className="input min-h-[70px]" disabled={locked} value={notes} onChange={(e) => setNotes(e.target.value)} />
      </section>
    </div>
  );
}
