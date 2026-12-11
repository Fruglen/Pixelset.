import { notFound } from "next/navigation";
import { brandFor } from "@/lib/brand";
import { documentTheme, docVars } from "@/lib/doc-theme";
import { DocThemeHead } from "@/components/doc-theme-head";
import { BrandMark } from "@/components/brand-mark";
import type { Metadata } from "next";
import { db } from "@/lib/db";
import { calcTotals, defaultQuoteSelection, fmtMoney, selectedQuoteItems } from "@/lib/studio";
import { applyQuantities, parseQuantities, parseQuoteItemsWithQty, parseSelection } from "@/lib/quote-qty";
import { formatDate } from "@/lib/utils";
import { QuoteClient } from "./quote-client";

export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "Quote" };

export default async function QuotePage(props: { params: Promise<{ token: string }> }) {
  const params = await props.params;
  const quote = await db.quote.findUnique({
    where: { token: params.token },
    include: { contact: true, user: true },
  });
  if (!quote || quote.status === "DRAFT") notFound();

  const quoteItems = parseQuoteItemsWithQty(quote.items);
  const chosen: number[] = parseSelection(quote.selection) ?? defaultQuoteSelection(quoteItems);
  const quantities = parseQuantities(quote.quantities);
  const finalItems = applyQuantities(quoteItems, quantities);
  const business = quote.user.businessName || quote.user.name;
  const expired = !!quote.validUntil && quote.validUntil.getTime() < Date.now() && quote.status === "SENT";
  // M50: anything the client can change (packages, extras, quantities) is handled by QuoteClient.
  const hasChoices = quoteItems.some((it) => it.kind !== "fixed" || it.qtyAdjustable);
  const open = quote.status === "SENT" && !expired;
  const cancelled = quote.status === "CANCELLED";
  // Accepted quotes show exactly what the client chose (with their quantities); open quotes show the fixed items, choices are made below.
  const items = open && hasChoices ? finalItems.filter((it) => it.kind === "fixed" && !it.qtyAdjustable) : selectedQuoteItems(finalItems, chosen);
  const totals = calcTotals(selectedQuoteItems(finalItems, chosen), quote.taxRate, quote.discountType, quote.discountValue);

  const brand = await brandFor(quote.userId);
  // Fix batch 2026-11-20: site palette + font theme for the document
  const theme = await documentTheme(quote.userId);
  return (
    <div className="min-h-screen bg-neutral-50 text-ink py-10 px-4 branded doc-themed" style={docVars(theme)} data-doc-palette={theme.paletteId} data-doc-font={theme.fontThemeId}>
      <DocThemeHead theme={theme} />
      <div className="max-w-2xl mx-auto">
        <div className="mb-3"><BrandMark brand={brand} /></div>
        {brand.logoUrl ? <p className="text-center text-xs uppercase tracking-[0.25em] text-neutral-400 mb-2">{business}</p> : null}
        <h1 className="font-display text-2xl text-center mb-8">Quote {quote.number}</h1>

        {cancelled ? (
          <div className="mb-6 text-sm text-red-800 bg-red-50 border border-red-200 rounded-md px-4 py-3" role="status">
            <p className="font-medium">This quote was cancelled{quote.cancelledAt ? ` on ${formatDate(quote.cancelledAt)}` : ""} and can no longer be accepted.</p>
            {quote.cancelReason ? <p className="mt-1">Reason: {quote.cancelReason}</p> : null}
            <p className="mt-1 text-red-700">Contact {business} if you have questions or would like a new quote.</p>
          </div>
        ) : null}

        <div className={`bg-white border border-neutral-200 shadow-sm rounded-sm px-5 sm:px-8 py-8 sm:py-10 text-sm ${cancelled ? "opacity-60" : ""}`}>
          <div className="flex flex-col sm:flex-row justify-between gap-4 sm:gap-6 mb-8">
            <div>
              <p className="text-xs uppercase tracking-wide text-neutral-400 mb-1">Prepared for</p>
              <p className="font-medium">{quote.contact?.name ?? "-"}</p>
              {quote.contact?.email ? <p className="text-neutral-500">{quote.contact.email}</p> : null}
            </div>
            <div className="sm:text-right">
              {quote.title ? <p className="font-medium">{quote.title}</p> : null}
              {quote.validUntil ? (
                <p className="text-neutral-500">Valid until {formatDate(quote.validUntil)}</p>
              ) : null}
            </div>
          </div>

          {items.length ? (
          <div className="overflow-x-auto">
          <table className="w-full">
            <thead>
              <tr className="text-xs uppercase tracking-wide text-neutral-400 border-b border-neutral-200">
                <th className="text-left py-2 font-medium">Item</th>
                <th className="text-right py-2 font-medium">Qty</th>
                <th className="text-right py-2 font-medium">Price</th>
                <th className="text-right py-2 font-medium">Amount</th>
              </tr>
            </thead>
            <tbody>
              {items.map((it, i) => (
                <tr key={i} className="border-b border-neutral-100">
                  <td className="py-2.5">{it.description}</td>
                  <td className="py-2.5 text-right">{it.qty}</td>
                  <td className="py-2.5 text-right">{fmtMoney(it.unitCents)}</td>
                  <td className="py-2.5 text-right">{fmtMoney(Math.round(it.qty * it.unitCents))}</td>
                </tr>
              ))}
            </tbody>
          </table>
          </div>
          ) : null}

          <div className={`flex justify-end mt-4 ${open && hasChoices ? "hidden" : ""}`}>
            <div className="w-56 space-y-1.5">
              <div className="flex justify-between text-neutral-600">
                <span>Subtotal</span>
                <span>{fmtMoney(totals.subtotal)}</span>
              </div>
              {totals.discount > 0 ? (
                <div className="flex justify-between text-neutral-600">
                  <span>Discount</span>
                  <span>-{fmtMoney(totals.discount)}</span>
                </div>
              ) : null}
              {totals.tax > 0 ? (
                <div className="flex justify-between text-neutral-600">
                  <span>Tax ({quote.taxRate}%)</span>
                  <span>{fmtMoney(totals.tax)}</span>
                </div>
              ) : null}
              <div className="flex justify-between font-semibold border-t border-neutral-200 pt-1.5">
                <span>Total</span>
                <span>{fmtMoney(totals.total)}</span>
              </div>
            </div>
          </div>

          {quote.notes ? (
            <p className="mt-8 text-neutral-500 whitespace-pre-wrap border-t border-neutral-100 pt-4">{quote.notes}</p>
          ) : null}
        </div>

        <div className="mt-8">
          {quote.status === "ACCEPTED" ? (
            <p className="text-center text-sm text-ok-700 bg-ok-50 border border-ok-200 rounded-md px-4 py-3">
              You accepted this quote{quote.acceptedAt ? ` on ${formatDate(quote.acceptedAt)}` : ""}. {business} will
              send an invoice shortly.
            </p>
          ) : quote.status === "DECLINED" ? (
            <p className="text-center text-sm text-neutral-600 bg-neutral-100 border border-neutral-200 rounded-md px-4 py-3">
              You declined this quote{quote.declinedAt ? ` on ${formatDate(quote.declinedAt)}` : ""}.
            </p>
          ) : cancelled ? null : expired ? (
            <p className="text-center text-sm text-amber-700 bg-amber-50 border border-amber-200 rounded-md px-4 py-3">
              This quote has expired, contact {business} for a fresh one.
            </p>
          ) : (
            <QuoteClient
              token={params.token}
              items={quoteItems.map((it, i) => ({ ...it, index: i }))}
              initial={chosen}
              initialQuantities={Object.fromEntries(quoteItems.map((it, i) => [i, it.qty]))}
              taxRate={quote.taxRate}
              discountType={quote.discountType}
              discountValue={quote.discountValue}
            />
          )}
        </div>
        <p className="text-center text-xs text-neutral-400 mt-8">{business} · powered by Pixora</p>
      </div>
    </div>
  );
}
