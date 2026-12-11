import { db } from "./db";
import { legacyPaid } from "./pay-math";
import { fmtMoney, getStudioProfile, logStudioMessage } from "./studio";
import { notify } from "./notify";
import { clientPaymentMethods, parsePayMethodsOff, createStripeRefund, isStripeTag, processorFeeCents, processorName, stripeAccountOf, stripeMode } from "./processors";
import { checkRefund } from "./pay-math";
import { sendMail } from "./mailer";
import { sendBookingConfirmation } from "./studio-flow";

// One place that turns a confirmed payment into saved records. Every function
// here is safe to call twice for the same payment (Stripe can deliver the same
// webhook more than once, and the client may also land on the return page
// before the webhook): the processor reference is the guard.

/** What this studio can charge with right now. */
export async function chargeSetup(userId: string) {
  const profile = await getStudioProfile(userId);
  const methods = clientPaymentMethods(profile);
  return {
    profile,
    stripeLive: methods.stripeLive,
    paypalLive: methods.paypalLive,
    mode: methods.stripeLive ? stripeMode() : null,
    stripeAccount: profile.stripeConnected && profile.stripeAccount ? profile.stripeAccount : undefined,
    payMethodsOff: parsePayMethodsOff(profile.payMethodsOff),
  };
}

/** Take an amount off a gift card, never below zero. Returns what was taken. */
export async function redeemGiftCard(giftCardId: string, cents: number): Promise<number> {
  if (!giftCardId || cents <= 0) return 0;
  const gc = await db.giftCard.findUnique({ where: { id: giftCardId } });
  if (!gc) return 0;
  const take = Math.min(gc.balanceCents, cents);
  if (take > 0) await db.giftCard.update({ where: { id: gc.id }, data: { balanceCents: { decrement: take } } });
  return take;
}

export async function restoreGiftCard(userId: string, code: string, cents: number) {
  if (!code || cents <= 0) return;
  await db.giftCard.updateMany({ where: { userId, code }, data: { balanceCents: { increment: cents } } });
}

export interface PaidInfo {
  method: string; // card | paypal | gift card | tap to pay
  processor: string; // stripe | paypal | ""
  ref: string; // Stripe payment intent / session id, or PayPal capture id
}

export async function ledger(row: {
  userId: string;
  source: "INVOICE" | "BOOKING" | "PAYMENT_LINK" | "REFUND";
  sourceId: string;
  label: string;
  payerName?: string | null;
  payerEmail?: string | null;
  amountCents: number;
  tipCents?: number;
  method: string;
  processor?: string;
  processorRef?: string;
  status?: string;
  currency?: string;
}) {
  return db.studioPayment.create({
    data: {
      currency: (row.currency || "USD").toUpperCase(),
      userId: row.userId,
      source: row.source,
      sourceId: row.sourceId,
      label: row.label,
      payerName: row.payerName ?? "",
      payerEmail: row.payerEmail ?? "",
      amountCents: row.amountCents,
      tipCents: row.tipCents ?? 0,
      method: row.method,
      processor: row.processor ?? "",
      processorRef: row.processorRef ?? "",
      status: row.status ?? "SUCCEEDED",
      feeCents: row.amountCents > 0 ? processorFeeCents(row.amountCents + (row.tipCents ?? 0), row.method) : 0,
    },
  });
}

// ---------------------------------------------------------------- bookings

/**
 * A booking payment landed (retainer, full payment, with or without a tip
 * and gift card). baseCents is the part that counts toward the session price
 * (card + gift card), tips are tracked on top.
 */
export async function settleBookingPayment(
  bookingId: string,
  pay: PaidInfo & { baseCents: number; tipCents?: number; giftCents?: number; giftCardId?: string }
): Promise<{ ok: true; paymentStatus: string; already?: boolean } | { error: string }> {
  const b = await db.booking.findUnique({ where: { id: bookingId }, include: { contact: true } });
  if (!b) return { error: "Booking not found" };
  if (pay.ref && b.processorRef.split(",").includes(pay.ref)) return { ok: true, paymentStatus: b.paymentStatus, already: true };
  const tip = Math.max(0, pay.tipCents ?? 0);
  const gift = pay.giftCardId ? await redeemGiftCard(pay.giftCardId, Math.max(0, pay.giftCents ?? 0)) : 0;
  const base = Math.max(0, pay.baseCents - Math.max(0, pay.giftCents ?? 0) + gift);
  const paidCents = b.paidCents + legacyPaid(b) + base;
  const paymentStatus = paidCents >= b.totalCents ? "PAID" : paidCents > 0 ? "RETAINER_PAID" : b.paymentStatus;
  await db.booking.update({
    where: { id: b.id },
    data: {
      paidCents,
      tipCents: b.tipCents + tip,
      giftCardCents: b.giftCardCents + gift,
      paymentStatus,
      processorRef: [b.processorRef, pay.ref].filter(Boolean).join(","),
    },
  });
  const who = b.contact?.name ?? "A client";
  const what = paymentStatus === "PAID" ? "Paid in full" : "Retainer";
  if (base - gift > 0 || tip > 0) {
    await ledger({
      userId: b.userId,
      source: "BOOKING",
      sourceId: b.id,
      label: `${b.title}, ${what.toLowerCase()}`,
      payerName: b.contact?.name,
      payerEmail: b.contact?.email,
      amountCents: base - gift,
      tipCents: tip,
      method: pay.method,
      processor: pay.processor,
      processorRef: pay.ref,
    });
  }
  if (gift > 0) {
    await ledger({ userId: b.userId, source: "BOOKING", sourceId: b.id, label: `${b.title}, gift card`, payerName: b.contact?.name, payerEmail: b.contact?.email, amountCents: gift, method: "gift card" });
  }
  await logStudioMessage(b.userId, {
    kind: "PAYMENT",
    name: b.contact?.name ?? "",
    email: b.contact?.email ?? "",
    subject: `Booking payment received: ${fmtMoney(base + tip)} for ${b.title}`,
    body: `${who} paid ${fmtMoney(base)} toward ${b.title}${gift ? ` (${fmtMoney(gift)} of it by gift card)` : ""}${tip ? `, plus a ${fmtMoney(tip)} tip` : ""}. ${paymentStatus === "PAID" ? "The session is paid in full." : `${fmtMoney(Math.max(0, b.totalCents - paidCents))} is still to pay.`}`,
    meta: pay.processor ? `Paid via ${processorName(pay.processor)} · ${pay.method} · ${pay.ref}` : `Paid by ${pay.method}`,
  });
  await notify(b.userId, "INVOICE_PAID", `${who} paid ${fmtMoney(base + tip)}`, `${b.title}: ${what}`, "/studio/calendar");
  // A booking that was only waiting for its payment is now confirmed.
  if (b.status === "PENDING" && b.approvalState !== "REQUESTED") {
    await db.booking.update({ where: { id: b.id }, data: { status: "CONFIRMED" } });
    await sendBookingConfirmation(b.id).catch(() => undefined);
  }
  return { ok: true, paymentStatus };
}

// ---------------------------------------------------------------- payment links

export async function settlePayLinkPayment(
  linkId: string,
  pay: PaidInfo & { amountCents: number; tipCents?: number; payerName?: string; payerEmail?: string }
): Promise<{ ok: true; already?: boolean } | { error: string }> {
  const link = await db.paymentLink.findUnique({ where: { id: linkId } });
  if (!link) return { error: "Payment link not found" };
  if (pay.ref) {
    const seen = await db.studioPayment.findFirst({ where: { userId: link.userId, source: "PAYMENT_LINK", processorRef: pay.ref } });
    if (seen) return { ok: true, already: true };
  }
  const tip = Math.max(0, pay.tipCents ?? 0);
  await ledger({
    userId: link.userId,
    source: "PAYMENT_LINK",
    sourceId: link.id,
    label: link.title,
    payerName: pay.payerName,
    payerEmail: pay.payerEmail,
    amountCents: pay.amountCents,
    tipCents: tip,
    method: pay.method,
    processor: pay.processor,
    processorRef: pay.ref,
  });
  const who = pay.payerName || pay.payerEmail || "A client";
  await logStudioMessage(link.userId, {
    kind: "PAYMENT",
    name: pay.payerName ?? "",
    email: pay.payerEmail ?? "",
    subject: `Payment link paid: ${fmtMoney(pay.amountCents + tip)} for ${link.title}`,
    body: `${who} paid ${fmtMoney(pay.amountCents)} through your payment link "${link.title}"${tip ? `, plus a ${fmtMoney(tip)} tip` : ""}.`,
    meta: pay.processor ? `Paid via ${processorName(pay.processor)} · ${pay.method} · ${pay.ref}` : `Paid by ${pay.method}`,
  });
  await notify(link.userId, "INVOICE_PAID", `${who} paid ${fmtMoney(pay.amountCents + tip)}`, link.title, "/studio/reports/links");
  if (pay.payerEmail) {
    await sendMail({
      userId: link.userId,
      to: pay.payerEmail,
      subject: `Receipt: ${link.title}`,
      text: `Thank you. We received your payment of ${fmtMoney(pay.amountCents + tip)} for ${link.title}${tip ? ` (includes a ${fmtMoney(tip)} tip)` : ""}.\n\nReference: ${pay.ref || "recorded"}`,
    }).catch(() => undefined);
  }
  return { ok: true };
}

// ---------------------------------------------------------------- refunds

/**
 * Refund a ledger payment (booking, payment link or invoice row), in full or
 * in part. When Stripe took the payment the money is sent back through the
 * Stripe refund API first; nothing is recorded if Stripe refuses.
 */
export async function refundLedgerPayment(
  userId: string,
  paymentId: string,
  amountCents?: number | null,
  reason = ""
): Promise<{ ok: true; amountCents: number; full: boolean; viaProcessor: boolean; refundId: string } | { error: string }> {
  const p = await db.studioPayment.findFirst({ where: { id: paymentId, userId } });
  if (!p) return { error: "Payment not found" };
  if (p.amountCents <= 0 || p.source === "REFUND") return { error: "That entry cannot be refunded" };
  const check = checkRefund({ paidCents: p.amountCents + p.tipCents, refundedCents: p.refundedCents, amountCents });
  if ("error" in check) return check;
  let refundId = "";
  const viaStripe = isStripeTag(p.processor) && p.processorRef.startsWith("pi_");
  if (viaStripe) {
    const out = await createStripeRefund({ paymentIntent: p.processorRef, amountCents: check.amountCents, stripeAccount: stripeAccountOf(p.processor), reason, metadata: { studioPaymentId: p.id } });
    if ("error" in out) return { error: `Stripe could not refund this payment: ${out.error}` };
    refundId = out.id;
  }
  await recordLedgerRefund(p.id, check.amountCents, reason, refundId);
  return { ok: true, amountCents: check.amountCents, full: check.full, viaProcessor: viaStripe, refundId };
}

/** Write a refund against a ledger payment (used by the dashboard and by the charge.refunded webhook). */
export async function recordLedgerRefund(paymentId: string, amountCents: number, reason = "", refundId = "") {
  const p = await db.studioPayment.findUnique({ where: { id: paymentId } });
  if (!p || amountCents <= 0) return;
  const refunded = Math.min(p.amountCents + p.tipCents, p.refundedCents + amountCents);
  const full = refunded >= p.amountCents + p.tipCents;
  await db.studioPayment.update({ where: { id: p.id }, data: { refundedCents: refunded, status: full ? "REFUNDED" : "PARTIALLY_REFUNDED" } });
  await ledger({
    userId: p.userId,
    source: "REFUND",
    sourceId: p.sourceId,
    label: `Refund: ${p.label}`,
    payerName: p.payerName,
    payerEmail: p.payerEmail,
    amountCents: -amountCents,
    method: p.method,
    processor: p.processor,
    processorRef: refundId,
    currency: p.currency,
  });
  // Keep the thing that was paid for in step.
  if (p.source === "BOOKING") {
    const b = await db.booking.findUnique({ where: { id: p.sourceId } });
    if (b) {
      const paidCents = Math.max(0, b.paidCents - amountCents);
      await db.booking.update({ where: { id: b.id }, data: { paidCents, paymentStatus: paidCents >= b.totalCents && b.totalCents > 0 ? "PAID" : paidCents > 0 ? "RETAINER_PAID" : "UNPAID" } });
    }
  }
  if (p.source === "INVOICE") {
    const inv = await db.invoice.findUnique({ where: { id: p.sourceId }, include: { installments: true } });
    if (inv) {
      const inst =
        inv.installments.find((i) => i.paidAt && i.processorRef && i.processorRef === p.processorRef) ??
        inv.installments.find((i) => i.paidAt && p.label === `${inv.number}, ${i.label || `Payment ${i.order + 1}`}`) ??
        null;
      if (inst) {
        await db.invoiceInstallment.update({
          where: { id: inst.id },
          data: full ? { paidAt: null, paymentMethod: "", refundedCents: 0, processorRef: "" } : { refundedCents: inst.refundedCents + amountCents },
        });
      }
      await db.invoice.update({
        where: { id: inv.id },
        data: full ? { status: "SENT", paidAt: null, refundedCents: inv.refundedCents + amountCents } : { refundedCents: inv.refundedCents + amountCents },
      });
    }
  }
  await logStudioMessage(p.userId, {
    kind: "PAYMENT",
    name: p.payerName,
    email: p.payerEmail,
    subject: `Refund issued: ${fmtMoney(amountCents)}`,
    body: `You refunded ${fmtMoney(amountCents)} for ${p.label}${full ? " (the whole payment)" : " (part of the payment)"}.${reason ? ` Reason: ${reason}` : ""}${refundId ? " The money is on its way back to the client's card through Stripe." : " This payment was not taken through Stripe, so return the money to the client yourself; this entry keeps your books right."}`,
    meta: refundId ? `Stripe refund · ${refundId}` : "Recorded refund",
  });
  await notify(p.userId, "INVOICE_PAID", `Refund issued: ${fmtMoney(amountCents)}`, p.label, "/studio/reports/transactions");
}
