import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { db } from "@/lib/db";
import { brandFor } from "@/lib/brand";
import { documentTheme, docVars } from "@/lib/doc-theme";
import { DocThemeHead } from "@/components/doc-theme-head";
import { BrandMark } from "@/components/brand-mark";
import { fmtMoney, invoiceEffectiveStatus, parseItems } from "@/lib/studio";
import { formatDate } from "@/lib/utils";
import { taxLabel } from "@/lib/invoice-math";
import { headerLinesFor, invoiceMoney } from "@/lib/invoices";
import { PrintButton } from "@/app/sign/[token]/print-button";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Receipt" };

// A client's receipt for an invoice: what was charged (with each tax shown),
// what has been paid and how, and what is still owed. Prints as a clean page
// and saves as a PDF from the browser's print dialog.
export default async function ReceiptPage(props: { params: Promise<{ token: string }> }) {
  const params = await props.params;
  const invoice = await db.invoice.findUnique({
    where: { token: params.token },
    include: { contact: true, user: true, installments: { orderBy: { order: "asc" } } },
  });
  if (!invoice || invoice.status === "DRAFT") notFound();

  const totals = invoiceMoney(invoice);
  const money = (cents: number) => fmtMoney(cents, totals.currency);
  const items = parseItems(invoice.items);
  const headerLines = await headerLinesFor(invoice);
  const business = invoice.user.businessName || invoice.user.name;
  const brand = await brandFor(invoice.userId);
  const theme = await documentTheme(invoice.userId);
  const status = invoiceEffectiveStatus(invoice.status, invoice.installments, invoice.dueDate);

  const payments: { label: string; date: Date; method: string; cents: number }[] = [];
  for (const i of invoice.installments) {
    if (i.paidAt) payments.push({ label: i.label || `Payment ${i.order + 1}`, date: i.paidAt, method: i.paymentMethod || "card", cents: i.amountCents });
  }
  if (invoice.installments.length === 0 && invoice.status === "PAID" && invoice.paidAt) {
    payments.push({ label: "Full balance", date: invoice.paidAt, method: "", cents: totals.total - totals.tip });
  }
  const paid = payments.reduce((s, p) => s + p.cents, 0) + totals.tip;
  const refunded = invoice.refundedCents + invoice.installments.reduce((s, i) => s + i.refundedCents, 0);
  const owed = invoice.status === "CANCELLED" ? 0 : Math.max(0, totals.total - paid);

  return (
    <div className="min-h-screen bg-[#faf9f7] text-ink py-10 px-4 branded doc-themed print-area print-page-number" style={docVars(theme)} data-doc-palette={theme.paletteId} data-doc-font={theme.fontThemeId}>
      <DocThemeHead theme={theme} />
      <div className="max-w-xl mx-auto">
        <div className="mb-3">
          <BrandMark brand={brand} align="center" />
        </div>
        <p className="text-xs uppercase tracking-[0.25em] text-neutral-400 mb-2 text-center">{business}</p>
        <h1 className="font-display text-2xl text-center">Receipt for invoice {invoice.number}</h1>
        <p className="text-center text-sm text-neutral-500 mt-1 mb-6">
          {payments.length === 0 ? "No payment has been made on this invoice yet." : owed === 0 ? "Paid in full. Thank you." : `${money(owed)} is still to pay.`}
        </p>

        <div className="bg-white border border-neutral-200 shadow-sm rounded-sm px-4 py-6 sm:px-8 sm:py-8 text-sm space-y-6">
          <div className="grid grid-cols-2 gap-4">
            <div>
              <p className="text-xs uppercase tracking-wide text-neutral-400 mb-1">Paid by</p>
              <p className="font-medium">{invoice.contact?.name ?? "-"}</p>
              {invoice.contact?.email ? <p className="text-neutral-500 break-all">{invoice.contact.email}</p> : null}
            </div>
            <div className="text-right">
              <p className="text-xs uppercase tracking-wide text-neutral-400 mb-1">Paid to</p>
              <p className="font-medium">{business}</p>
              {headerLines.map((l, i) => (
                <p key={i} className="text-neutral-500" data-header-line={l.label}>
                  {l.label}: {l.value}
                </p>
              ))}
            </div>
          </div>

          <div>
            <p className="text-xs uppercase tracking-wide text-neutral-400 mb-1">What it was for</p>
            <ul className="divide-y divide-neutral-100">
              {items.map((it, i) => (
                <li key={i} className="flex justify-between gap-4 py-2">
                  <span>
                    {it.description}
                    {it.qty !== 1 ? <span className="text-neutral-400"> × {it.qty}</span> : null}
                    {totals.taxes.length > 0 && it.taxable === false ? <span className="block text-xs text-neutral-400">Not taxed</span> : null}
                  </span>
                  <span className="whitespace-nowrap">{money(Math.round(it.qty * it.unitCents))}</span>
                </li>
              ))}
            </ul>
            <div className="mt-3 space-y-1.5 border-t border-neutral-200 pt-3">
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
                <div key={i} className="flex justify-between text-neutral-600" data-tax-row={t.name}>
                  <span>{taxLabel(t)}</span>
                  <span>{money(t.cents)}</span>
                </div>
              ))}
              {totals.tip > 0 ? (
                <div className="flex justify-between text-neutral-600">
                  <span>Tip</span>
                  <span>{money(totals.tip)}</span>
                </div>
              ) : null}
              <div className="flex justify-between font-semibold">
                <span>Total ({totals.currency})</span>
                <span>{money(totals.total)}</span>
              </div>
            </div>
          </div>

          <div>
            <p className="text-xs uppercase tracking-wide text-neutral-400 mb-1">Payments</p>
            {payments.length === 0 ? (
              <p className="text-neutral-500">Nothing paid yet{status === "OVERDUE" ? ", and a payment is overdue" : ""}.</p>
            ) : (
              <ul className="divide-y divide-neutral-100" data-payments={payments.length}>
                {payments.map((p, i) => (
                  <li key={i} className="flex justify-between gap-4 py-2">
                    <span>
                      {p.label}
                      <span className="block text-xs text-neutral-500">
                        {formatDate(p.date)}
                        {p.method ? ` · ${p.method}` : ""}
                      </span>
                    </span>
                    <span className="whitespace-nowrap">{money(p.cents)}</span>
                  </li>
                ))}
              </ul>
            )}
            <div className="mt-3 space-y-1.5 border-t border-neutral-200 pt-3">
              <div className="flex justify-between font-semibold">
                <span>Paid so far</span>
                <span data-paid-cents={paid}>{money(paid)}</span>
              </div>
              {refunded > 0 ? (
                <div className="flex justify-between text-neutral-600">
                  <span>Refunded</span>
                  <span>-{money(refunded)}</span>
                </div>
              ) : null}
              <div className="flex justify-between text-neutral-600">
                <span>Still to pay</span>
                <span>{money(owed)}</span>
              </div>
            </div>
          </div>
        </div>

        <div className="flex justify-center gap-2 mt-6 no-print">
          <PrintButton />
          <a href={`/pay/${params.token}`} className="btn-secondary min-h-[44px] inline-flex items-center">
            Back to the invoice
          </a>
        </div>
        <p className="text-center text-xs text-neutral-400 mt-8">{business} · powered by Pixora</p>
      </div>
    </div>
  );
}
