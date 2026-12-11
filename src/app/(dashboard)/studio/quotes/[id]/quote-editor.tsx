"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";

function money(cents: number) {
  return `$${(cents / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

const BADGE: Record<string, string> = {
  ACCEPTED: "bg-emerald-100 text-emerald-700",
  SENT: "bg-blue-100 text-blue-700",
  DECLINED: "bg-red-100 text-red-700",
  CANCELLED: "bg-neutral-200 text-neutral-700 line-through",
  DRAFT: "bg-neutral-100 text-neutral-600",
};

const STATUS_LABEL: Record<string, string> = {
  DRAFT: "Draft",
  SENT: "Sent, awaiting client",
  ACCEPTED: "Accepted",
  DECLINED: "Declined by client",
  CANCELLED: "Cancelled",
};

// M51: one tap reasons; the photographer can still type their own.
const CANCEL_REASONS = ["Client chose another option", "Date no longer available", "Details changed, new quote coming", "Sent by mistake"];

interface EditItem {
  description: string;
  qty: string;
  unit: string;
  kind: string;
  group: string;
  preselected: boolean;
  qtyAdjustable: boolean;
  minQty: string;
  maxQty: string;
}

const blankItem = (): EditItem => ({ description: "", qty: "1", unit: "", kind: "fixed", group: "", preselected: false, qtyAdjustable: false, minQty: "1", maxQty: "10" });

export function QuoteEditor({
  quote,
  contacts,
}: {
  quote: {
    id: string;
    number: string;
    title: string;
    status: string;
    token: string;
    contactId: string;
    validUntil: string;
    items: {
      description: string;
      qty: number;
      unitCents: number;
      kind: string;
      group: string;
      preselected: boolean;
      qtyAdjustable: boolean;
      minQty: number;
      maxQty: number;
    }[];
    selection: number[] | null;
    quantities: Record<number, number>;
    cancelledAt: string;
    cancelReason: string;
    contactEmail: string;
    taxRate: number;
    discountType: string;
    discountValue: number;
    notes: string;
    invoiceId: string;
    invoiceNumber: string;
  };
  contacts: { id: string; name: string }[];
}) {
  const router = useRouter();
  const locked = quote.status === "ACCEPTED" || quote.status === "DECLINED" || quote.status === "CANCELLED";
  const cancellable = quote.status === "DRAFT" || quote.status === "SENT" || quote.status === "DECLINED";
  const [cancelOpen, setCancelOpen] = useState(false);
  const [cancelReason, setCancelReason] = useState("");
  const [notifyClient, setNotifyClient] = useState(true);
  const [title, setTitle] = useState(quote.title);
  const [contactId, setContactId] = useState(quote.contactId);
  const [validUntil, setValidUntil] = useState(quote.validUntil);
  const [items, setItems] = useState<EditItem[]>(
    quote.items.length
      ? quote.items.map((it) => ({
          description: it.description,
          qty: String(it.qty),
          unit: (it.unitCents / 100).toFixed(2),
          kind: it.kind,
          group: it.group,
          preselected: it.preselected,
          qtyAdjustable: it.qtyAdjustable,
          minQty: String(it.minQty),
          maxQty: String(it.maxQty),
        }))
      : [blankItem()]
  );
  const updItem = (i: number, patch: Partial<EditItem>) => setItems(items.map((x, j) => (j === i ? { ...x, ...patch } : x)));
  const [taxRate, setTaxRate] = useState(String(quote.taxRate));
  const [discountType, setDiscountType] = useState(quote.discountType);
  const [discountValue, setDiscountValue] = useState(
    quote.discountType === "FIXED" ? (quote.discountValue / 100).toFixed(2) : String(quote.discountValue)
  );
  const [notes, setNotes] = useState(quote.notes);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const [error, setError] = useState("");

  const total = useMemo(() => {
    // Default client selection: fixed items, preselected extras, first or preselected package per group.
    const groups = new Set<string>();
    for (const it of items) if (it.kind === "package" && it.preselected) groups.add(it.group || "Package");
    const subtotal = items.reduce((n, it) => {
      const g = it.group || "Package";
      let on = it.kind === "fixed" || (it.kind === "optional" && it.preselected);
      if (it.kind === "package") {
        on = it.preselected || !groups.has(g);
        if (on) groups.add(g);
      }
      return on ? n + Math.round((parseFloat(it.qty) || 0) * Math.round((parseFloat(it.unit) || 0) * 100)) : n;
    }, 0);
    let discount = 0;
    if (discountType === "PERCENT") discount = Math.round((subtotal * (parseFloat(discountValue) || 0)) / 100);
    else if (discountType === "FIXED") discount = Math.round((parseFloat(discountValue) || 0) * 100);
    discount = Math.min(discount, subtotal);
    const taxable = subtotal - discount;
    return taxable + Math.round((taxable * (parseFloat(taxRate) || 0)) / 100);
  }, [items, taxRate, discountType, discountValue]);

  async function patch(extra: Record<string, unknown> = {}) {
    setError("");
    const res = await fetch(`/api/studio/quotes/${quote.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        title,
        contactId: contactId || null,
        validUntil: validUntil || null,
        items: items
          .filter((it) => it.description.trim())
          .map((it) => ({
            description: it.description,
            qty: parseFloat(it.qty) || 0,
            unitCents: Math.round((parseFloat(it.unit) || 0) * 100),
            kind: it.kind,
            group: it.group,
            preselected: it.preselected,
            qtyAdjustable: it.qtyAdjustable,
            minQty: parseInt(it.minQty) || 1,
            maxQty: parseInt(it.maxQty) || 1,
          })),
        taxRate: parseFloat(taxRate) || 0,
        discountType,
        discountValue:
          discountType === "FIXED" ? Math.round((parseFloat(discountValue) || 0) * 100) : Math.round(parseFloat(discountValue) || 0),
        notes,
        ...extra,
      }),
    });
    const out = await res.json().catch(() => ({}));
    if (!res.ok) {
      setError(out.error ?? "Save failed");
      return false;
    }
    router.refresh();
    return true;
  }

  async function save() {
    setBusy(true);
    const ok = await patch();
    setBusy(false);
    if (ok) {
      setMsg("Saved");
      setTimeout(() => setMsg(""), 2000);
    }
  }

  async function convert() {
    const res = await fetch(`/api/studio/quotes/${quote.id}/convert`, { method: "POST" });
    const data = await res.json().catch(() => ({}));
    if (res.ok) {
      router.push(`/studio/invoices/${data.invoiceId}`);
      router.refresh();
    } else setError(data.error ?? "Could not convert");
  }

  async function statusAction(body: Record<string, unknown>) {
    setError("");
    setBusy(true);
    const res = await fetch(`/api/studio/quotes/${quote.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    const out = await res.json().catch(() => ({}));
    setBusy(false);
    if (!res.ok) return setError(out.error ?? "Could not update the quote");
    setCancelOpen(false);
    router.refresh();
  }

  async function remove() {
    if (!confirm("Delete this quote?")) return;
    await fetch(`/api/studio/quotes/${quote.id}`, { method: "DELETE" });
    router.push("/studio/invoices");
    router.refresh();
  }

  const link = `/quote/${quote.token}`;

  return (
    <div className="space-y-6 max-w-3xl">
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <div className="flex items-center gap-3">
          <Link href="/studio/invoices" className="text-sm text-neutral-500 hover:text-neutral-900">
            ← Invoices & quotes
          </Link>
          <h2 className="font-display text-lg">{quote.number}</h2>
          <span className={`text-[10px] px-2 py-0.5 rounded-full font-medium ${BADGE[quote.status] ?? BADGE.DRAFT}`}>
            {STATUS_LABEL[quote.status] ?? quote.status}
          </span>
        </div>
        <div className="flex items-center gap-2 flex-wrap [&_button]:min-h-[44px] [&_a]:min-h-[44px]">
          {msg ? <span className="text-sm text-emerald-600">{msg}</span> : null}
          {error ? <span className="text-sm text-red-600">{error}</span> : null}
          <button className="btn-danger" onClick={remove}>
            Delete
          </button>
          {!locked ? (
            <button className="btn-secondary" disabled={busy} onClick={save}>
              Save
            </button>
          ) : null}
          {quote.status === "DRAFT" ? (
            <button className="btn-primary" disabled={busy} onClick={() => patch({ action: "send" })}>
              Send
            </button>
          ) : quote.status === "SENT" ? (
            <button className="btn-secondary" disabled={busy} onClick={() => patch({ action: "revertToDraft" })}>
              Revert to draft
            </button>
          ) : null}
          {cancellable ? (
            <button className="btn-danger" disabled={busy} onClick={() => setCancelOpen(!cancelOpen)}>
              Cancel quote
            </button>
          ) : null}
          {quote.status === "CANCELLED" ? (
            <button className="btn-primary" disabled={busy} onClick={() => statusAction({ action: "reopen" })}>
              Reopen as draft
            </button>
          ) : !quote.invoiceId ? (
            <button className="btn-primary" onClick={convert}>
              Convert to invoice
            </button>
          ) : (
            <Link href={`/studio/invoices/${quote.invoiceId}`} className="btn-secondary">
              Invoice {quote.invoiceNumber} →
            </Link>
          )}
        </div>
      </div>

      {quote.status === "CANCELLED" ? (
        <div className="card p-4 border-red-200 bg-red-50/60 text-sm" role="status">
          <p className="font-medium text-red-800">
            Cancelled{quote.cancelledAt ? ` on ${new Date(quote.cancelledAt).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })}` : ""}
          </p>
          <p className="text-red-700 mt-0.5">{quote.cancelReason ? `Reason: ${quote.cancelReason}` : "No reason given."}</p>
          <p className="text-xs text-neutral-600 mt-2">The client&apos;s quote page shows it as cancelled and can&apos;t be accepted. Reopen it to edit and send again.</p>
        </div>
      ) : null}

      {cancelOpen ? (
        <div className="card p-5 space-y-3 border-red-200">
          <h3 className="font-display text-lg">Cancel {quote.number}?</h3>
          <p className="text-sm text-neutral-600">The client will see it as cancelled and won&apos;t be able to accept it. You can reopen it later.</p>
          <div className="flex flex-wrap gap-2">
            {CANCEL_REASONS.map((r) => (
              <button
                key={r}
                type="button"
                className={`text-xs border rounded-full px-3 min-h-[44px] ${cancelReason === r ? "border-neutral-900 bg-neutral-900 text-white" : "border-neutral-300 hover:bg-neutral-100"}`}
                onClick={() => setCancelReason(r)}
              >
                {r}
              </button>
            ))}
          </div>
          <div>
            <label className="label" htmlFor="cancel-reason">
              Reason (shown to the client)
            </label>
            <textarea id="cancel-reason" className="input min-h-[70px]" maxLength={500} value={cancelReason} onChange={(e) => setCancelReason(e.target.value)} />
          </div>
          {quote.status === "SENT" && quote.contactEmail ? (
            <label className="flex items-center gap-2 text-sm min-h-[44px] cursor-pointer">
              <input type="checkbox" className="h-4 w-4" checked={notifyClient} onChange={(e) => setNotifyClient(e.target.checked)} />
              Email {quote.contactEmail} that it was cancelled
            </label>
          ) : null}
          <div className="flex flex-col sm:flex-row gap-2">
            <button
              className="btn-danger min-h-[44px]"
              disabled={busy}
              onClick={() => statusAction({ action: "cancel", reason: cancelReason, notifyClient: quote.status === "SENT" && notifyClient })}
            >
              {busy ? "Cancelling…" : "Cancel quote"}
            </button>
            <button className="btn-secondary min-h-[44px]" disabled={busy} onClick={() => setCancelOpen(false)}>
              Keep it
            </button>
          </div>
        </div>
      ) : null}

      {quote.status !== "DRAFT" ? (
        <div className="card p-4 flex flex-wrap items-center gap-2">
          <span className="text-sm text-neutral-500 whitespace-nowrap">Client link:</span>
          <input className="input font-mono text-xs" readOnly value={link} onFocus={(e) => e.target.select()} />
          <button
            className="btn-secondary whitespace-nowrap"
            onClick={() => navigator.clipboard.writeText(`${window.location.origin}${link}`)}
          >
            Copy
          </button>
          <a href={link} target="_blank" rel="noreferrer" className="btn-secondary whitespace-nowrap">
            Open ↗
          </a>
        </div>
      ) : null}

      <section className="card p-5 space-y-4">
        <div className="grid sm:grid-cols-3 gap-3">
          <div>
            <label className="label">Title</label>
            <input className="input" disabled={locked} value={title} onChange={(e) => setTitle(e.target.value)} />
          </div>
          <div>
            <label className="label">Client</label>
            <select className="input" disabled={locked} value={contactId} onChange={(e) => setContactId(e.target.value)}>
              <option value="">None</option>
              {contacts.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="label">Valid until</label>
            <input type="date" className="input" disabled={locked} value={validUntil} onChange={(e) => setValidUntil(e.target.value)} />
          </div>
        </div>
      </section>

      <section className="card p-5 space-y-3">
        <h3 className="font-display text-lg">Line items</h3>
        <div className="space-y-2">
          {items.map((it, i) => (
            <div key={i} className="border border-neutral-100 rounded-md p-2 sm:border-0 sm:p-0 space-y-2">
              <div className="grid grid-cols-[1fr_1fr] sm:grid-cols-[1fr_70px_100px_150px_44px] gap-2 items-center">
                <input
                  className="input col-span-2 sm:col-span-1"
                  placeholder="Description"
                  aria-label="Description"
                  disabled={locked}
                  value={it.description}
                  onChange={(e) => updItem(i, { description: e.target.value })}
                />
                <input
                  className="input text-right"
                  aria-label={it.qtyAdjustable ? "Default quantity" : "Quantity"}
                  title={it.qtyAdjustable ? "Default quantity" : "Quantity"}
                  inputMode="decimal"
                  disabled={locked}
                  value={it.qty}
                  onChange={(e) => updItem(i, { qty: e.target.value })}
                />
                <input
                  className="input text-right"
                  placeholder="0.00"
                  aria-label="Unit price"
                  inputMode="decimal"
                  disabled={locked}
                  value={it.unit}
                  onChange={(e) => updItem(i, { unit: e.target.value })}
                />
                <select className="input text-xs" aria-label="Item type" disabled={locked} value={it.kind} onChange={(e) => updItem(i, { kind: e.target.value })}>
                  <option value="fixed">Included</option>
                  <option value="optional">Optional extra</option>
                  <option value="package">Package choice</option>
                </select>
                {!locked ? (
                  <button className="min-h-[44px] text-sm text-red-600" aria-label="Remove line" onClick={() => setItems(items.filter((_, j) => j !== i))}>
                    ✕
                  </button>
                ) : (
                  <span />
                )}
              </div>
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-neutral-500 pl-1">
                {it.kind === "package" ? (
                  <label className="flex items-center gap-1.5">
                    Choice group
                    <input
                      className="input !py-1 !w-36 text-xs"
                      placeholder="Coverage"
                      disabled={locked}
                      value={it.group}
                      onChange={(e) => updItem(i, { group: e.target.value })}
                    />
                  </label>
                ) : null}
                {it.kind !== "fixed" ? (
                  <label className="flex items-center gap-1.5 min-h-[44px]">
                    <input type="checkbox" className="h-4 w-4" disabled={locked} checked={it.preselected} onChange={(e) => updItem(i, { preselected: e.target.checked })} />
                    Selected by default
                  </label>
                ) : null}
                <label className="flex items-center gap-1.5 min-h-[44px]">
                  <input
                    type="checkbox"
                    className="h-4 w-4"
                    disabled={locked}
                    checked={it.qtyAdjustable}
                    onChange={(e) => updItem(i, { qtyAdjustable: e.target.checked })}
                  />
                  Client can change quantity
                </label>
                {it.qtyAdjustable ? (
                  <span className="flex items-center gap-1.5">
                    from
                    <input className="input !py-1 !w-16 text-xs text-right" inputMode="numeric" aria-label="Minimum quantity" disabled={locked} value={it.minQty} onChange={(e) => updItem(i, { minQty: e.target.value })} />
                    to
                    <input className="input !py-1 !w-16 text-xs text-right" inputMode="numeric" aria-label="Maximum quantity" disabled={locked} value={it.maxQty} onChange={(e) => updItem(i, { maxQty: e.target.value })} />
                  </span>
                ) : null}
                {quote.selection && quote.items[i]?.qtyAdjustable && quote.quantities[i] !== undefined ? (
                  <span className="text-emerald-700 font-medium">Client chose {quote.quantities[i]}</span>
                ) : null}
              </div>
            </div>
          ))}
        </div>
        {!locked ? (
          <button className="btn-secondary min-h-[44px] text-xs" onClick={() => setItems([...items, blankItem()])}>
            + Line item
          </button>
        ) : null}
        <div className="grid sm:grid-cols-3 gap-3 pt-3 border-t border-neutral-100">
          <div>
            <label className="label">Tax rate (%)</label>
            <input className="input" disabled={locked} value={taxRate} onChange={(e) => setTaxRate(e.target.value)} />
          </div>
          <div>
            <label className="label">Discount</label>
            <select className="input" disabled={locked} value={discountType} onChange={(e) => setDiscountType(e.target.value)}>
              <option value="NONE">None</option>
              <option value="PERCENT">Percent off</option>
              <option value="FIXED">Amount off</option>
            </select>
          </div>
          {discountType !== "NONE" ? (
            <div>
              <label className="label">{discountType === "PERCENT" ? "Discount (%)" : "Discount ($)"}</label>
              <input className="input" disabled={locked} value={discountValue} onChange={(e) => setDiscountValue(e.target.value)} />
            </div>
          ) : null}
        </div>
        <p className="text-xs text-neutral-400">
          Package choices: the client picks exactly one item from each choice group. Optional extras: the client ticks the ones they
          want. Client can change quantity: they pick how many (within your range) with + and − buttons. The total recomputes on their
          screen before they accept, and only their selection and quantities go onto the invoice.
        </p>
        {quote.selection ? (
          <p className="text-xs text-emerald-700">
            Client selected:{" "}
            {quote.selection
              .filter((i) => quote.items[i])
              .map((i) => {
                const n = quote.items[i].qtyAdjustable ? quote.quantities[i] ?? quote.items[i].qty : quote.items[i].qty;
                return n !== 1 ? `${n} × ${quote.items[i].description}` : quote.items[i].description;
              })
              .join(", ")}
          </p>
        ) : null}
        <div className="flex justify-end text-sm font-semibold">Total with default selection {money(total)}</div>
      </section>

      <section className="card p-5">
        <label className="label">Notes</label>
        <textarea className="input min-h-[70px]" disabled={locked} value={notes} onChange={(e) => setNotes(e.target.value)} />
        <p className="text-xs text-neutral-400 mt-2">
          When the client accepts this quote online, it converts into a draft invoice automatically.
        </p>
      </section>
    </div>
  );
}
