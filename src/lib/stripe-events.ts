import { db } from "./db";
import { cancelUnpaidOrder } from "./order-checkout";
import { applyInvoicePayment } from "./invoice-pay";
import { processorTag, readStripeSession } from "./processors";
import { recordLedgerRefund, settleBookingPayment, settlePayLinkPayment } from "./pay-settle";
import { completeOrderPayment, recordOrderRefund } from "./store-orders";
import { activateStripeCheckout, recordSubscriptionInvoice, syncSubscriptionEvent } from "./billing";
import { fmtMoney, logStudioMessage } from "./studio";
import { notify } from "./notify";

// Every Stripe webhook event is handled here. The route verifies the
// signature and remembers event ids; this file decides what each event means.
//
// Payments are matched by the metadata Pixora puts on the Checkout session
// and (the same values) on its payment intent:
//   kind=order    orderId
//   kind=invoice  invoiceToken, installmentId, tipCents, giftCardId, giftCents
//   kind=booking  bookingId, baseCents, tipCents, giftCardId, giftCents
//   kind=paylink  linkId, amountCents, tipCents, payerName
//   kind=plan     userId, cycle          (subscription checkout)

export interface StripeEvent {
  id: string;
  type: string;
  account?: string;
  data: { object: Record<string, unknown> };
}

type Meta = Record<string, string>;
const num = (v: unknown) => Math.max(0, Math.round(Number(v) || 0));

/** Settle whatever a paid Checkout session or payment intent was for. `ref` is the payment intent id when known. */
export async function settleFromMetadata(md: Meta, ref: string, info: { sessionId?: string; method?: string; email?: string; amountCents?: number; account?: string; processor?: string }): Promise<string> {
  // Stripe sends both checkout.session.completed and payment_intent.succeeded
  // for one payment, sometimes at the same moment. Only one of them settles.
  const lockId = `settle_${ref}`;
  if (ref) {
    try {
      await db.stripeEvent.create({ data: { id: lockId, type: "settle", status: "DONE" } });
    } catch {
      return "already settled";
    }
  }
  try {
    const out = await settleOnce(md, ref, info);
    // Nothing was settled: let a later event for the same payment try again.
    if (ref && (out === "nothing to settle" || out.includes(": "))) await db.stripeEvent.delete({ where: { id: lockId } }).catch(() => undefined);
    return out;
  } catch (e) {
    if (ref) await db.stripeEvent.delete({ where: { id: lockId } }).catch(() => undefined);
    throw e;
  }
}

async function settleOnce(md: Meta, ref: string, info: { sessionId?: string; method?: string; email?: string; amountCents?: number; account?: string; processor?: string }): Promise<string> {
  const method = info.method || "card";
  const processor = info.processor || processorTag(info.account);
  const kind = md.kind || (md.invoiceToken ? "invoice" : "");
  if (kind === "order" && md.orderId) {
    const out = await completeOrderPayment(md.orderId, { method, processor, ref, sessionId: info.sessionId });
    return "error" in out && out.error ? `order: ${out.error}` : "order paid";
  }
  if (kind === "invoice" && md.invoiceToken) {
    const out = await applyInvoicePayment(md.invoiceToken, {
      installmentId: md.installmentId || undefined,
      method,
      tipCents: num(md.tipCents),
      live: true,
      processor,
      processorRef: ref,
      giftCardId: md.giftCardId || undefined,
      giftCents: num(md.giftCents),
    });
    return "error" in out ? `invoice: ${out.error}` : "invoice paid";
  }
  if (kind === "booking" && md.bookingId) {
    const out = await settleBookingPayment(md.bookingId, {
      method,
      processor,
      ref,
      baseCents: num(md.baseCents),
      tipCents: num(md.tipCents),
      giftCardId: md.giftCardId || undefined,
      giftCents: num(md.giftCents),
    });
    return "error" in out ? `booking: ${out.error}` : "booking paid";
  }
  if (kind === "paylink" && md.linkId) {
    const out = await settlePayLinkPayment(md.linkId, {
      method,
      processor,
      ref,
      amountCents: num(md.amountCents),
      tipCents: num(md.tipCents),
      payerName: md.payerName || "",
      payerEmail: info.email || md.payerEmail || "",
    });
    return "error" in out ? `payment link: ${out.error}` : "payment link paid";
  }
  return "nothing to settle";
}

/** Who a payment intent belongs to, from our own records. */
async function ownerOfPayment(paymentIntent: string, account?: string) {
  if (paymentIntent) {
    const order = await db.order.findFirst({ where: { paymentRef: paymentIntent } });
    if (order) return { userId: order.userId, label: `Order ${order.number}`, order, payment: null };
    const payment = await db.studioPayment.findFirst({ where: { processorRef: paymentIntent, amountCents: { gt: 0 } } });
    if (payment) return { userId: payment.userId, label: payment.label, order: null, payment };
  }
  if (account) {
    const profile = await db.studioProfile.findFirst({ where: { stripeAccount: account } });
    if (profile) return { userId: profile.userId, label: "Payment", order: null, payment: null };
  }
  return null;
}

export async function handleStripeEvent(event: StripeEvent): Promise<string> {
  const o = event.data.object;
  const md = (o.metadata ?? {}) as Meta;

  switch (event.type) {
    case "checkout.session.completed":
    case "checkout.session.async_payment_succeeded": {
      const s = readStripeSession(o);
      if (o.mode === "subscription") {
        const userId = md.userId || (typeof o.client_reference_id === "string" ? o.client_reference_id : "");
        if (!userId) return "subscription checkout without an account";
        return (await activateStripeCheckout(userId, s.id, o)) ? "plan active" : "plan not activated";
      }
      if (!s.paid) return "checkout not paid yet";
      return settleFromMetadata(md, s.paymentIntent || s.id, { sessionId: s.id, email: s.email, amountCents: s.amountTotal, account: event.account });
    }

    case "checkout.session.expired": {
      // The client opened the payment page for a store order and never paid.
      // Free the order (and any gift card balance it was holding) unless a
      // newer payment page has been opened for it since.
      if (md.kind !== "order" || !md.orderId) return "nothing to release";
      const order = await db.order.findUnique({ where: { id: md.orderId }, select: { stripeSessionId: true } });
      if (!order || order.stripeSessionId !== String(o.id ?? "")) return "a newer payment page exists";
      return (await cancelUnpaidOrder(md.orderId, "The client opened the payment page but did not pay before it expired.")) ? "unpaid order cancelled" : "order already settled";
    }

    case "payment_intent.succeeded": {
      // Checkout payments are settled by checkout.session.completed too; the
      // reference guard makes the second one a no-op. Tap to Pay payments
      // (card_present) only arrive here.
      const types = Array.isArray(o.payment_method_types) ? (o.payment_method_types as string[]) : [];
      return settleFromMetadata(md, String(o.id ?? ""), { method: types.includes("card_present") ? "tap to pay" : "card", email: typeof o.receipt_email === "string" ? o.receipt_email : "", account: event.account });
    }

    case "payment_intent.payment_failed": {
      const err = (o.last_payment_error ?? {}) as { message?: string };
      const why = err.message || "The card was declined.";
      let userId = "";
      let what = "";
      if (md.kind === "order" && md.orderId) {
        const order = await db.order.findUnique({ where: { id: md.orderId } });
        if (order) {
          userId = order.userId;
          what = `order ${order.number}`;
        }
      } else if (md.kind === "booking" && md.bookingId) {
        const b = await db.booking.findUnique({ where: { id: md.bookingId } });
        if (b) {
          userId = b.userId;
          what = `the booking ${b.title}`;
        }
      } else if ((md.kind === "invoice" || md.invoiceToken) && md.invoiceToken) {
        const inv = await db.invoice.findUnique({ where: { token: md.invoiceToken } });
        if (inv) {
          userId = inv.userId;
          what = `invoice ${inv.number}`;
        }
      } else if (md.kind === "paylink" && md.linkId) {
        const link = await db.paymentLink.findUnique({ where: { id: md.linkId } });
        if (link) {
          userId = link.userId;
          what = `the payment link ${link.title}`;
        }
      }
      if (!userId) return "failed payment for an unknown item";
      await logStudioMessage(userId, {
        kind: "PAYMENT",
        subject: `A card payment failed for ${what}`,
        body: `A client tried to pay for ${what} and the payment did not go through. Nothing was charged and nothing was marked paid. Stripe said: ${why}`,
        meta: `Stripe · ${String(o.id ?? "")}`,
        read: false,
      });
      return "failed payment noted";
    }

    case "charge.refunded": {
      const pi = typeof o.payment_intent === "string" ? o.payment_intent : "";
      const refunded = num(o.amount_refunded);
      const owner = await ownerOfPayment(pi);
      if (!owner) return "refund for an unknown payment";
      if (owner.order) {
        await recordOrderRefund(owner.order.id, refunded, "", "stripe");
        return "order refund synced";
      }
      if (owner.payment) {
        const delta = refunded - owner.payment.refundedCents;
        if (delta > 0) await recordLedgerRefund(owner.payment.id, delta, "Refunded in Stripe", "stripe");
        return delta > 0 ? "payment refund synced" : "refund already recorded";
      }
      return "refund noted";
    }

    case "charge.dispute.created": {
      const pi = typeof o.payment_intent === "string" ? o.payment_intent : "";
      const owner = await ownerOfPayment(pi, event.account);
      if (!owner) return "dispute for an unknown payment";
      const disputeId = String(o.id ?? "");
      const existing = await db.studioMessage.findFirst({ where: { userId: owner.userId, kind: "DISPUTE", meta: { contains: disputeId } } });
      if (existing) return "dispute already recorded";
      const amount = num(o.amount);
      const reason = typeof o.reason === "string" ? o.reason.replace(/_/g, " ") : "";
      if (owner.payment) await db.studioPayment.update({ where: { id: owner.payment.id }, data: { status: "DISPUTED" } });
      await logStudioMessage(owner.userId, {
        kind: "DISPUTE",
        subject: `Dispute opened: ${owner.label}`,
        body: `A client's bank opened a dispute for ${fmtMoney(amount)}${reason ? ` (reason given: ${reason})` : ""}. Stripe holds the money until it is decided. Reply with your evidence in your Stripe dashboard before the deadline.`,
        meta: JSON.stringify({ paymentLabel: owner.label, amountCents: amount, reason: reason || "Disputed with the bank", status: "OPEN", processor: "Stripe", stripeDisputeId: disputeId, paymentIntent: pi }),
        read: false,
      });
      await notify(owner.userId, "SYSTEM", `Dispute opened: ${fmtMoney(amount)}`, owner.label, "/studio/reports/transactions");
      return "dispute recorded";
    }

    case "customer.subscription.created":
    case "customer.subscription.updated":
      return syncSubscriptionEvent(o);
    case "customer.subscription.deleted":
      return syncSubscriptionEvent(o, true);
    case "invoice.paid":
      return recordSubscriptionInvoice(o, true);
    case "invoice.payment_failed":
      return recordSubscriptionInvoice(o, false);
    default:
      return "ignored";
  }
}

/**
 * Handle one verified event exactly once. A repeat delivery of an event that
 * finished is skipped; an event that failed part way is released so Stripe's
 * retry runs it again (each settle step is itself safe to repeat).
 */
export async function processStripeEvent(event: StripeEvent): Promise<{ duplicate: boolean; result: string }> {
  try {
    await db.stripeEvent.create({ data: { id: event.id, type: event.type, status: "PROCESSING" } });
  } catch {
    const seen = await db.stripeEvent.findUnique({ where: { id: event.id } });
    // Still marked as running after two minutes means an earlier try died: run it again.
    if (seen && (seen.status === "DONE" || Date.now() - seen.createdAt.getTime() < 120_000)) return { duplicate: true, result: "already handled" };
  }
  try {
    const result = await handleStripeEvent(event);
    await db.stripeEvent.update({ where: { id: event.id }, data: { status: "DONE" } }).catch(() => undefined);
    return { duplicate: false, result };
  } catch (e) {
    await db.stripeEvent.delete({ where: { id: event.id } }).catch(() => undefined);
    throw e;
  }
}
