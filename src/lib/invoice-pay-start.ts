import { NextRequest, NextResponse } from "next/server";
import { applyInvoicePayment, invoiceAmountDue } from "./invoice-pay";
import { startClientPayment } from "./pay-start";
import { cleanCurrency, currencyInfo } from "./invoice-math";
import { db } from "./db";

// Start a client's invoice payment (shared by the three invoice pay routes).
export async function startInvoicePayment(req: NextRequest, token: string, body: Record<string, unknown>) {
  const due = await invoiceAmountDue(token, typeof body.installmentId === "string" ? body.installmentId : undefined);
  if ("error" in due) return NextResponse.json({ error: due.error }, { status: 400 });
  const origin = process.env.NEXT_PUBLIC_APP_URL || new URL(req.url).origin;
  const currency = cleanCurrency(due.invoice.currency);
  const giftCardCode = typeof body.giftCardCode === "string" ? body.giftCardCode.trim() : "";
  if (giftCardCode) {
    // Gift card balances are kept in the store's currency, so they can only
    // pay an invoice in that same currency.
    const store = await db.storeProfile.findUnique({ where: { userId: due.invoice.userId }, select: { currency: true } });
    const giftCurrency = cleanCurrency(store?.currency);
    if (giftCurrency !== currency) {
      return NextResponse.json({ error: `Gift cards are in ${giftCurrency} and this invoice is in ${currency}, so a gift card can't be used here. You have not been charged.` }, { status: 400 });
    }
  }
  const out = await startClientPayment({
    userId: due.invoice.userId,
    kind: "invoice",
    dueCents: due.dueCents,
    tipCents: body.tipCents,
    giftCardCode,
    currency,
    minChargeCents: currencyInfo(currency).minChargeCents,
    method: typeof body.method === "string" ? body.method : "",
    allowed: due.invoice.paymentMethods.split(",").map((m) => m.trim()).filter(Boolean),
    description: `Invoice ${due.invoice.number}${due.invoice.title ? `, ${due.invoice.title}` : ""}`,
    origin,
    successPath: `/pay/${token}?paid=1`,
    cancelPath: `/pay/${token}?cancelled=1`,
    email: due.invoice.contact?.email || undefined,
    metadata: { invoiceToken: token, installmentId: due.installmentId, currency },
  });
  if ("error" in out) {
    return NextResponse.json({ error: out.error, onlinePaymentEnabled: !out.notConnected }, { status: out.status });
  }
  if ("covered" in out) {
    const done = await applyInvoicePayment(token, {
      installmentId: due.installmentId || undefined,
      method: "gift card",
      giftCardId: out.giftCardId,
      giftCents: out.giftCents,
    });
    if ("error" in done) return NextResponse.json({ error: done.error }, { status: done.status ?? 400 });
    return NextResponse.json({ ok: true, paid: true, status: done.status });
  }
  return NextResponse.json({ url: out.url });
}
