import { db } from "./db";
import { calcTotals, fmtMoney, logStudioMessage, parseItems } from "./studio";
import { ledger, redeemGiftCard } from "./pay-settle";
import { processorName } from "./processors";
import { notify } from "./notify";
import { cleanCurrency } from "./invoice-math";

// One code path for settling an invoice payment: the Stripe webhook when a
// Checkout session completes, the PayPal capture return, and a payment fully
// covered by a gift card. Safe to call twice for the same processor
// reference (the second call changes nothing).
export async function applyInvoicePayment(
  token: string,
  opts: {
    installmentId?: string;
    method: string;
    tipCents?: number;
    live?: boolean;
    processor?: string;
    processorRef?: string;
    giftCents?: number;
    giftCardId?: string;
  }
): Promise<{ ok: true; status: string; paidCents: number } | { error: string; status?: number }> {
  const invoice = await db.invoice.findUnique({
    where: { token },
    include: { contact: true, installments: { orderBy: { order: "asc" } } },
  });
  if (!invoice) return { error: "Invoice not found", status: 404 };
  if (invoice.status === "DRAFT") return { error: "This invoice isn't open for payment yet.", status: 400 };
  if (invoice.status === "CANCELLED") return { error: "This invoice was cancelled.", status: 400 };
  if (opts.processorRef) {
    const seen = await db.studioPayment.findFirst({ where: { userId: invoice.userId, source: "INVOICE", sourceId: invoice.id, processorRef: opts.processorRef } });
    if (seen) return { ok: true, status: invoice.status === "PAID" ? "PAID" : "PARTIAL", paidCents: 0 };
  }
  if (invoice.status === "PAID") return { ok: true, status: "PAID", paidCents: 0 };

  const method = opts.method;
  const currency = cleanCurrency(invoice.currency);
  const tip = Math.max(0, Math.round(opts.tipCents || 0));
  const now = new Date();
  let paidCents = 0;
  let label = "";

  if (invoice.installments.length > 0) {
    const inst = invoice.installments.find((i) => i.id === String(opts.installmentId ?? ""));
    if (!inst) return { error: "Pick a payment to make", status: 400 };
    if (inst.paidAt) return { error: "That instalment is already paid.", status: 400 };
    await db.invoiceInstallment.update({ where: { id: inst.id }, data: { paidAt: now, paymentMethod: method, processorRef: opts.processorRef ?? "", refundedCents: 0 } });
    paidCents = inst.amountCents;
    label = inst.label || `Payment ${inst.order + 1}`;
  } else {
    const totals = calcTotals(parseItems(invoice.items), invoice.taxRate, invoice.discountType, invoice.discountValue, invoice.tipCents);
    paidCents = totals.total;
    label = "Full balance";
  }

  const gift = opts.giftCardId ? await redeemGiftCard(opts.giftCardId, Math.min(paidCents, Math.max(0, opts.giftCents ?? 0))) : 0;
  const data: Record<string, unknown> = {};
  if (tip > 0) data.tipCents = invoice.tipCents + tip;
  if (gift > 0) data.creditCents = invoice.creditCents + gift;
  if (opts.processorRef) data.processorRef = opts.processorRef;
  const fresh = await db.invoice.findUnique({ where: { id: invoice.id }, include: { installments: true } });
  const allPaid = !fresh || fresh.installments.length === 0 || fresh.installments.every((i) => i.paidAt);
  if (allPaid) {
    data.status = "PAID";
    data.paidAt = now;
  }
  await db.invoice.update({ where: { id: invoice.id }, data });

  await logStudioMessage(invoice.userId, {
    kind: "PAYMENT",
    name: invoice.contact?.name ?? "",
    email: invoice.contact?.email ?? "",
    subject: `Payment received: ${fmtMoney(paidCents + tip, currency)} on ${invoice.number}`,
    body: `${invoice.contact?.name ?? "The client"} paid ${fmtMoney(paidCents, currency)} (${label}) by ${method} on invoice ${invoice.number}${gift ? ` (${fmtMoney(gift, currency)} of it by gift card)` : ""}${tip ? ` plus a ${fmtMoney(tip, currency)} tip` : ""}.${allPaid ? " The invoice is now fully paid." : ""}`,
    meta: opts.live ? `Paid via ${processorName(opts.processor) || "processor"} · ${method}${opts.processorRef ? ` · ${opts.processorRef}` : ""}` : `Recorded payment · ${method}`,
  });

  if (paidCents - gift > 0 || tip > 0) {
    await ledger({
      userId: invoice.userId,
      source: "INVOICE",
      sourceId: invoice.id,
      label: `${invoice.number}, ${label}`,
      payerName: invoice.contact?.name,
      payerEmail: invoice.contact?.email,
      amountCents: paidCents - gift,
      tipCents: tip,
      method,
      processor: opts.processor,
      processorRef: opts.processorRef,
      currency,
    }).catch(() => undefined);
  }
  if (gift > 0) {
    await ledger({
      userId: invoice.userId,
      source: "INVOICE",
      sourceId: invoice.id,
      label: `${invoice.number}, ${label} (gift card)`,
      payerName: invoice.contact?.name,
      payerEmail: invoice.contact?.email,
      amountCents: gift,
      method: "gift card",
      currency,
    }).catch(() => undefined);
  }
  await notify(
    invoice.userId,
    "INVOICE_PAID",
    `${invoice.contact?.name ?? "A client"} paid ${fmtMoney(paidCents + tip, currency)}`,
    `${invoice.number}${allPaid ? ", now fully paid" : `, ${label}`}`,
    `/studio/invoices/${invoice.id}`
  );
  // The client gets a receipt with the tax shown (delivered only when email is connected).
  const { sendInvoiceReceipt } = await import("./invoices");
  await sendInvoiceReceipt(invoice.id, { label, amountCents: paidCents, tipCents: tip, method }).catch(() => undefined);
  return { ok: true, status: allPaid ? "PAID" : "PARTIAL", paidCents };
}

/** Amount currently due for a pay page action (one instalment or full balance). */
export async function invoiceAmountDue(token: string, installmentId?: string): Promise<{ invoice: NonNullable<Awaited<ReturnType<typeof loadInvoice>>>; dueCents: number; installmentId: string } | { error: string }> {
  const invoice = await loadInvoice(token);
  if (!invoice) return { error: "Invoice not found" };
  if (invoice.status === "DRAFT") return { error: "This invoice isn't open for payment yet." };
  if (invoice.status === "CANCELLED") return { error: "This invoice was cancelled. Nothing is due." };
  if (invoice.status === "PAID") return { error: "This invoice is already paid." };
  if (invoice.installments.length > 0) {
    const inst = invoice.installments.find((i) => i.id === String(installmentId ?? "") && !i.paidAt) ?? invoice.installments.find((i) => !i.paidAt);
    if (!inst) return { error: "Nothing left to pay on this invoice" };
    return { invoice, dueCents: inst.amountCents, installmentId: inst.id };
  }
  const totals = calcTotals(parseItems(invoice.items), invoice.taxRate, invoice.discountType, invoice.discountValue, invoice.tipCents);
  return { invoice, dueCents: totals.total, installmentId: "" };
}

function loadInvoice(token: string) {
  return db.invoice.findUnique({ where: { token }, include: { contact: true, installments: { orderBy: { order: "asc" } } } });
}
