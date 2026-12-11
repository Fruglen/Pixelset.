import { notFound } from "next/navigation";
import { brandFor } from "@/lib/brand";
import { documentTheme, docVars } from "@/lib/doc-theme";
import { DocThemeHead } from "@/components/doc-theme-head";
import { BrandMark } from "@/components/brand-mark";
import type { Metadata } from "next";
import { db } from "@/lib/db";
import {
  fmtMoney,
  getStudioProfile,
  invoiceEffectiveStatus,
  parseItems,
} from "@/lib/studio";
import { formatDate } from "@/lib/utils";
import { PayClient } from "./pay-client";
import { invoiceTemplate } from "@/lib/invoice-templates";
import { clientPaymentMethods } from "@/lib/processors";
import { taxLabel } from "@/lib/invoice-math";
import { headerLinesFor, invoiceMoney } from "@/lib/invoices";
import { PrintButton } from "@/app/sign/[token]/print-button";

export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "Invoice" };

export default async function PayPage(
  props: { params: Promise<{ token: string }>; searchParams?: Promise<{ template?: string }> }
) {
  const searchParams = await props.searchParams;
  const params = await props.params;
  const invoice = await db.invoice.findUnique({
    where: { token: params.token },
    include: { contact: true, user: true, installments: { orderBy: { order: "asc" } } },
  });
  if (!invoice) notFound();
  // Drafts are visible only as a template preview (the editor links here with ?template=).
  if (invoice.status === "DRAFT" && !searchParams?.template) notFound();
  const tpl = invoiceTemplate(searchParams?.template || invoice.template);
  const w = tpl.words;
  const modern = tpl.id === "MODERN";
  const minimal = tpl.id === "MINIMAL";

  const profile = await getStudioProfile(invoice.userId);
  const items = parseItems(invoice.items);
  const totals = invoiceMoney(invoice);
  const currency = totals.currency;
  const money = (cents: number) => fmtMoney(cents, currency);
  const headerLines = await headerLinesFor(invoice);
  const anyUntaxed = totals.taxes.length > 0 && items.some((it) => it.taxable === false);
  const status = invoiceEffectiveStatus(invoice.status, invoice.installments, invoice.dueDate);
  const business = invoice.user.businessName || invoice.user.name;
  // Payment methods the photographer allowed on this invoice (empty = all that are on).
  const allowedMethods = invoice.paymentMethods.split(",").map((m) => m.trim()).filter(Boolean);
  const allow = (m: string) => allowedMethods.length === 0 || allowedMethods.includes(m);

  const brand = await brandFor(invoice.userId);
  // Fix batch 2026-11-20: site palette + font theme for the document
  const theme = await documentTheme(invoice.userId);
  return (
    <div className="min-h-screen bg-neutral-50 text-ink py-10 px-4 branded doc-themed print-area print-page-number" style={docVars(theme)} data-doc-palette={theme.paletteId} data-doc-font={theme.fontThemeId}>
      <DocThemeHead theme={theme} />
      <div className="max-w-2xl mx-auto">
        {/* Night build (Extras): repeated studio header on printed invoices */}
        <div className="print-header hidden">
          <p className="font-display text-xl">{brand.name}</p>
          <p className="text-xs text-neutral-500">
            Invoice {invoice.number} · {invoice.title} · Printed {new Date().toLocaleDateString()}
          </p>
          {headerLines.length ? <p className="text-xs text-neutral-500">{headerLines.map((l) => `${l.label}: ${l.value}`).join(" · ")}</p> : null}
        </div>
        {!modern ? <div className={`mb-3 ${minimal ? "[&>div]:items-start" : ""}`}><BrandMark brand={brand} align={minimal ? "left" : "center"} /></div> : null}
        {invoice.status === "DRAFT" ? (
          <p className="text-center text-xs text-amber-700 bg-amber-50 border border-amber-200 rounded-md px-3 py-2 mb-6">
            Template preview, this invoice is still a draft and cannot be paid yet.
          </p>
        ) : null}
        {!modern ? (
          <>
            <p className={`text-xs uppercase tracking-[0.25em] text-neutral-400 mb-2 ${minimal ? "" : "text-center"}`}>{business}</p>
            <h1 className={`${minimal ? "text-xl font-semibold" : "font-display text-2xl text-center"}`}>
              {w.heading} {invoice.number}
            </h1>
          </>
        ) : null}
        <p className={`text-sm mt-2 mb-8 ${minimal ? "" : "text-center"} ${modern ? "hidden" : ""}`}>
          <span
            className={`inline-block px-2.5 py-0.5 rounded text-xs font-medium ${
              status === "PAID"
                ? "bg-ok-100 text-ok-700"
                : status === "OVERDUE"
                  ? "bg-red-100 text-red-700"
                  : status === "PARTIAL"
                    ? "bg-amber-100 text-amber-700"
                    : "bg-neutral-200 text-neutral-700"
            }`}
          >
            {status === "PARTIAL" ? "PARTIALLY PAID" : status}
          </span>
        </p>

        {invoice.featuredPhotoUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={invoice.featuredPhotoUrl}
            alt={invoice.title || `Invoice ${invoice.number}`}
            className="w-full max-h-72 object-cover rounded-md border border-neutral-200 shadow-sm mb-6"
          />
        ) : null}
        <div
          className={`text-sm ${
            minimal ? "bg-white px-2 py-6" : modern ? "bg-white border border-neutral-200 shadow-sm rounded-md overflow-hidden" : "bg-white border border-neutral-200 shadow-sm rounded-sm px-4 py-8 sm:px-8 sm:py-10"
          }`}
        >
          {modern ? (
            <div className="doc-on-accent bg-neutral-900 text-white px-4 py-6 sm:px-8 sm:py-8 flex items-end justify-between gap-6" style={{ background: theme.accent }}>
              <div>
                {brand.logoUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={brand.logoUrl} alt={`${business} logo`} className="max-h-10 max-w-[180px] object-contain mb-2 bg-white/90 rounded p-1" />
                ) : null}
                <p className="text-xs uppercase tracking-[0.25em] text-neutral-400">{business}</p>
                <h1 className="font-display text-3xl mt-1">{w.heading}</h1>
                <p className="text-neutral-400 text-xs mt-1">
                  {invoice.number} · {status === "PARTIAL" ? "PARTIALLY PAID" : status}
                </p>
              </div>
              <div className="text-right">
                <p className="text-xs uppercase tracking-wide text-neutral-400">{w.total}</p>
                <p className="text-3xl font-display">{money(totals.total)}</p>
              </div>
            </div>
          ) : null}
          <div className={modern ? "px-4 py-6 sm:px-8 sm:py-8" : ""}>
          <div className="flex justify-between gap-6 mb-8">
            <div>
              <p className="text-xs uppercase tracking-wide text-neutral-400 mb-1">{w.billedTo}</p>
              <p className="font-medium">{invoice.contact?.name ?? "-"}</p>
              {invoice.contact?.email ? <p className="text-neutral-500 break-all">{invoice.contact.email}</p> : null}
              {headerLines.length ? (
                <dl className="mt-3 text-xs text-neutral-500 space-y-0.5" data-header-lines={headerLines.length}>
                  <dt className="uppercase tracking-wide text-neutral-400">{business}</dt>
                  {headerLines.map((l, i) => (
                    <dd key={i}>
                      {l.label}: <span className="text-neutral-700">{l.value}</span>
                    </dd>
                  ))}
                </dl>
              ) : null}
            </div>
            <div className="text-right">
              {invoice.title ? <p className="font-medium">{invoice.title}</p> : null}
              <p className="text-neutral-500">
                {w.issued} {formatDate(invoice.issueDate)}
              </p>
              {invoice.dueDate ? (
                <p className="text-neutral-500">
                  {w.due} {formatDate(invoice.dueDate)}
                </p>
              ) : null}
            </div>
          </div>

          <div className="overflow-x-auto">
          <table className="w-full">
            <thead>
              <tr className={`text-xs uppercase tracking-wide text-neutral-400 ${minimal ? "" : "border-b border-neutral-200"}`}>
                <th className="text-left py-2 font-medium">{w.item}</th>
                <th className="text-right py-2 font-medium">Qty</th>
                <th className="text-right py-2 font-medium">Price</th>
                <th className="text-right py-2 font-medium">Amount</th>
              </tr>
            </thead>
            <tbody>
              {items.map((it, i) => (
                <tr key={i} className={minimal ? "" : modern ? "border-b border-neutral-100 even:bg-neutral-50" : "border-b border-neutral-100"}>
                  <td className="py-2.5">
                    {it.description}
                    {anyUntaxed && it.taxable === false ? <span className="block text-xs text-neutral-400">Not taxed</span> : null}
                  </td>
                  <td className="py-2.5 text-right">{it.qty}</td>
                  <td className="py-2.5 text-right">{money(it.unitCents)}</td>
                  <td className="py-2.5 text-right">{money(Math.round(it.qty * it.unitCents))}</td>
                </tr>
              ))}
            </tbody>
          </table>
          </div>

          <div className="flex justify-end mt-4">
            <div className="w-full max-w-[18rem] space-y-1.5">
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
              <div className={`flex justify-between font-semibold pt-1.5 ${minimal ? "" : "border-t border-neutral-200"}`}>
                <span>{w.total} ({currency})</span>
                <span data-invoice-total={totals.total}>{money(totals.total)}</span>
              </div>
            </div>
          </div>

          {invoice.notes ? (
            <div className="mt-8 border-t border-neutral-100 pt-4">
              <p className="text-xs uppercase tracking-wide text-neutral-400 mb-1">{w.notes}</p>
              <p className="text-neutral-500 whitespace-pre-wrap">{invoice.notes}</p>
            </div>
          ) : null}
          </div>
        </div>

        <div className={`mt-8 ${invoice.status === "DRAFT" ? "hidden" : ""}`}>
          <div className="flex justify-center gap-2 mb-4 no-print">
            <PrintButton />
            {invoice.installments.some((i) => i.paidAt) || invoice.status === "PAID" ? (
              <a href={`/pay/${params.token}/receipt`} className="btn-secondary min-h-[44px] inline-flex items-center">
                View receipt
              </a>
            ) : null}
          </div>
          <PayClient
            currency={currency}
            token={params.token}
            status={status}
            totalCents={totals.total}
            installments={invoice.installments.map((i) => ({
              id: i.id,
              label: i.label || `Payment ${i.order + 1}`,
              dueDate: formatDate(i.dueDate),
              overdue: !i.paidAt && i.dueDate.getTime() < Date.now(),
              amountCents: i.amountCents,
              paid: !!i.paidAt,
              paidAt: i.paidAt ? formatDate(i.paidAt) : "",
              method: i.paymentMethod,
            }))}
            tipsEnabled={profile.tipsEnabled}
            payMethods={{
              stripe: profile.showStripe && allow("card"),
              paypal: profile.showPaypal && allow("paypal"),
              manual: profile.showManual && profile.manualEnabled && allow("manual"),
              manualInstructions: profile.manualInstructions,
              live: clientPaymentMethods(profile),
            }}
          />
        </div>
        <p className="text-center text-xs text-neutral-400 mt-8">
          {business} · powered by Pixora ·{" "}
          {(profile.showStripe && clientPaymentMethods(profile).stripeLive) || (profile.showPaypal && clientPaymentMethods(profile).paypalLive)
            ? "payments are processed securely by the connected payment provider"
            : "online payment is not enabled yet"}
        </p>
      </div>
    </div>
  );
}
