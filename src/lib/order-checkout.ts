import { db } from "./db";
import { chargeSetup, restoreGiftCard } from "./pay-settle";
import { capturePayPalOrder, createPayPalOrder, createStripeCheckout, getStripeCheckout, processorTag } from "./processors";
import { completeOrderPayment } from "./store-orders";
import { getStoreProfile } from "./store";
import { logStudioMessage } from "./studio";

// Online payment for store orders. The order is saved first (awaiting
// payment), then the client pays on Stripe Checkout (cards, Apple Pay, Google
// Pay) or PayPal. The order only turns Paid when Stripe's webhook, a check of
// the Checkout session with Stripe, or a PayPal capture confirms the money.

export interface OrderPayOptions {
  card: boolean;
  paypal: boolean;
  offline: boolean;
  offlineInstructions: string;
  mode: "test" | "live" | null;
}

/** Ways a client can pay this photographer's store orders right now. */
export async function orderPayOptions(userId: string): Promise<OrderPayOptions> {
  const [setup, store] = await Promise.all([chargeSetup(userId), getStoreProfile(userId)]);
  const card = setup.stripeLive && store.cardPayments;
  const paypal = setup.paypalLive && store.paypalPayments;
  return {
    card,
    paypal,
    // With nothing else available the photographer arranges payment directly.
    offline: store.offlinePayments || (!card && !paypal),
    offlineInstructions: store.offlineInstructions,
    mode: card ? setup.mode : null,
  };
}

export async function startOrderCardCheckout(orderId: string, origin: string): Promise<{ url: string } | { error: string }> {
  const order = await db.order.findUnique({ where: { id: orderId } });
  if (!order) return { error: "Order not found" };
  if (order.status === "CANCELLED") return { error: "This order was cancelled." };
  if (order.paymentStatus !== "AWAITING_PAYMENT") return { error: "This order is already paid." };
  const [setup, store] = await Promise.all([chargeSetup(order.userId), getStoreProfile(order.userId)]);
  if (!setup.stripeLive || !store.cardPayments) return { error: "Payments not connected yet. You have not been charged." };
  // The commission can only be kept on a payment to a connected account.
  const platformFee = setup.stripeAccount && !order.atCost ? Math.min(order.commissionCents, Math.max(0, order.totalCents - 1)) : 0;
  const out = await createStripeCheckout({
    amountCents: order.totalCents,
    currency: store.currency,
    description: `Order ${order.number}`,
    successUrl: `${origin}/pay/order/${order.id}?session_id={CHECKOUT_SESSION_ID}`,
    cancelUrl: `${origin}/pay/order/${order.id}?cancelled=1`,
    customerEmail: order.customerEmail || undefined,
    stripeAccount: setup.stripeAccount,
    payMethodsOff: setup.payMethodsOff,
    // Free plan commission: Stripe moves it to Pixora as part of this same
    // payment, so the photographer never has to send it separately.
    applicationFeeCents: platformFee,
    metadata: { kind: "order", orderId: order.id, orderNumber: order.number },
  });
  if ("error" in out) return out;
  await db.order.update({ where: { id: order.id }, data: { stripeSessionId: out.id, paymentMethod: "card", processor: processorTag(setup.stripeAccount), platformFeeCents: platformFee } });
  await db.storePayout.updateMany({ where: { orderId: order.id }, data: { method: "card", note: "Card payment through Stripe" } });
  return { url: out.url };
}

export async function startOrderPayPal(orderId: string, origin: string): Promise<{ url: string } | { error: string }> {
  const order = await db.order.findUnique({ where: { id: orderId } });
  if (!order) return { error: "Order not found" };
  if (order.status === "CANCELLED") return { error: "This order was cancelled." };
  if (order.paymentStatus !== "AWAITING_PAYMENT") return { error: "This order is already paid." };
  const opts = await orderPayOptions(order.userId);
  if (!opts.paypal) return { error: "PayPal is not connected for this store yet. You have not been charged." };
  const store = await getStoreProfile(order.userId);
  const out = await createPayPalOrder({
    amountCents: order.totalCents,
    currency: store.currency,
    description: `Order ${order.number}`,
    returnUrl: `${origin}/api/pay-order/${order.id}/paypal-return`,
    cancelUrl: `${origin}/pay/order/${order.id}?cancelled=1`,
    customId: order.id,
  });
  if ("error" in out) return out;
  await db.order.update({ where: { id: order.id }, data: { paymentMethod: "paypal" } });
  return { url: out.approveUrl };
}

/** PayPal sent the client back: capture the money, then mark the order paid. */
export async function captureOrderPayPal(orderId: string, paypalOrderId: string): Promise<{ ok: true } | { error: string }> {
  const order = await db.order.findUnique({ where: { id: orderId } });
  if (!order) return { error: "Order not found" };
  if (order.paymentStatus !== "AWAITING_PAYMENT") return { ok: true };
  const cap = await capturePayPalOrder(paypalOrderId);
  if ("error" in cap) return cap;
  if (cap.status !== "COMPLETED") return { error: "PayPal did not complete the payment." };
  // The capture must be for this order, not another one's approval reused here.
  if (cap.customId && cap.customId !== order.id) return { error: "That PayPal payment belongs to a different order." };
  await completeOrderPayment(order.id, { method: "paypal", processor: "paypal", ref: cap.captureId || paypalOrderId });
  return { ok: true };
}

/**
 * The client came back from Stripe before the webhook arrived (or the webhook
 * secret is not set): ask Stripe about the session and settle if it is paid.
 */
export async function confirmOrderCheckout(orderId: string, sessionId?: string): Promise<boolean> {
  const order = await db.order.findUnique({ where: { id: orderId } });
  if (!order || order.paymentStatus !== "AWAITING_PAYMENT" || order.status === "CANCELLED") return false;
  const id = order.stripeSessionId;
  // Only the session Pixora itself created for this order counts.
  if (!id || (sessionId && sessionId !== id)) return false;
  const setup = await chargeSetup(order.userId);
  const s = await getStripeCheckout(id, setup.stripeAccount);
  if ("error" in s || !s.paid || s.metadata.orderId !== order.id || s.amountTotal !== order.totalCents) return false;
  await completeOrderPayment(order.id, { method: "card", processor: processorTag(setup.stripeAccount), ref: s.paymentIntent || s.id, sessionId: s.id });
  return true;
}

/** Cancel an order that was never paid and give back any gift card balance it used. */
export async function cancelUnpaidOrder(orderId: string, why: string): Promise<boolean> {
  const won = await db.order.updateMany({ where: { id: orderId, paymentStatus: "AWAITING_PAYMENT", status: { not: "CANCELLED" } }, data: { status: "CANCELLED" } });
  if (won.count === 0) return false;
  const order = await db.order.findUnique({ where: { id: orderId } });
  if (!order) return false;
  await db.storePayout.updateMany({ where: { orderId }, data: { status: "CANCELLED" } });
  if (order.giftCardCents > 0 && order.giftCardCode) await restoreGiftCard(order.userId, order.giftCardCode, order.giftCardCents);
  await db.labOrder.updateMany({ where: { orderId, status: "QUEUED" }, data: { status: "CANCELLED" } }).catch(() => undefined);
  await logStudioMessage(order.userId, {
    kind: "PAYMENT",
    name: order.customerName,
    email: order.customerEmail,
    subject: `Order ${order.number} cancelled, not paid`,
    body: `${why}${order.giftCardCents > 0 ? ` The gift card balance it used was put back.` : ""}`,
  });
  return true;
}
