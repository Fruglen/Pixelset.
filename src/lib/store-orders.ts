import { db } from "./db";
import { absoluteUrl, deliveryNote, sendMail } from "./mailer";
import { downloadExpiry, newDownloadToken } from "./store";
import { sendLabOrder } from "./lab";
import { formatStoreMoney } from "./store-rates";
import { settleOrderMaths } from "./order-maths";
import { logStudioMessage } from "./studio";
import { notify } from "./notify";
import { createStripeRefund, isStripeTag, processorName, stripeAccountOf } from "./processors";
import { checkRefund } from "./pay-math";

// Phase 5B store order helpers: payout records (paid to the photographer
// directly, mocked per the owner's payments exclusion) and the offline payment
// flow (mark paid, then release download links and lab orders).

/** Share of the order total that belongs to self fulfilled and digital items. */
export function selfShareCents(order: { totalCents: number; subtotalCents: number }, items: { category: string; qty: number; unitCents: number; selfFulfilled: boolean }[]) {
  const own = items.filter((i) => i.category === "DIGITAL" || i.selfFulfilled).reduce((s, i) => s + i.qty * i.unitCents, 0);
  if (order.subtotalCents <= 0) return own > 0 ? order.totalCents : 0;
  if (own >= order.subtotalCents) return order.totalCents;
  return Math.round((order.totalCents * own) / order.subtotalCents);
}

export async function createPayout(opts: {
  userId: string;
  orderId: string;
  amountCents: number;
  method: string;
  awaiting: boolean;
  note: string;
}) {
  if (opts.amountCents <= 0) return null;
  return db.storePayout.create({
    data: {
      userId: opts.userId,
      orderId: opts.orderId,
      amountCents: opts.amountCents,
      method: opts.method,
      status: opts.awaiting ? "AWAITING_PAYMENT" : "PAID",
      paidAt: opts.awaiting ? null : new Date(),
      note: opts.note,
    },
  });
}

/** Give every digital item on the order a fresh 7 day link when it has none. */
export async function issueDownloadLinks(orderId: string) {
  const items = await db.orderItem.findMany({ where: { orderId, category: "DIGITAL" } });
  const out: { photoName: string; productName: string; token: string; expires: Date }[] = [];
  for (const i of items) {
    let token = i.downloadToken;
    let expires = i.downloadExpires;
    if (!token) {
      token = newDownloadToken();
      expires = downloadExpiry();
      await db.orderItem.update({ where: { id: i.id }, data: { downloadToken: token, downloadExpires: expires } });
    }
    out.push({ photoName: i.photoName, productName: i.productName, token, expires: expires ?? downloadExpiry() });
  }
  return out;
}

/**
 * An order's payment has landed (card or wallet through Stripe, PayPal, or
 * an offline payment the photographer marked received). Marks it paid, then
 * does everything that waits on payment: download links are created and
 * emailed with the receipt, queued lab orders are sent, the payout settles.
 * Safe to call twice: the second call finds the order already paid.
 */
export async function completeOrderPayment(
  orderId: string,
  pay: { method?: string; processor?: string; ref?: string; sessionId?: string } = {}
) {
  const order = await db.order.findUnique({ where: { id: orderId }, include: { user: true, collection: true, labOrders: true } });
  if (!order) return { error: "Not found" };
  if (order.status === "CANCELLED") return { error: "This order was cancelled" };
  // Only one caller wins the move from awaiting to paid.
  const won = await db.order.updateMany({
    where: { id: order.id, paymentStatus: "AWAITING_PAYMENT" },
    data: {
      paymentStatus: "PAID",
      paidAt: new Date(),
      ...(pay.method ? { paymentMethod: pay.method } : {}),
      ...(pay.processor ? { processor: pay.processor } : {}),
      ...(pay.ref ? { paymentRef: pay.ref } : {}),
      ...(pay.sessionId ? { stripeSessionId: pay.sessionId } : {}),
    },
  });
  if (won.count === 0) return { ok: true, already: true, links: 0, mail: "", delivered: false, lab: [] as string[] };
  await db.storePayout.updateMany({ where: { orderId: order.id }, data: { status: "PAID", paidAt: new Date(), ...(pay.method ? { method: pay.method } : {}) } });
  await settleOrderMaths(order.id).catch(() => undefined);

  // Store build (S49): file the tax Stripe worked out, now that the order is paid.
  await import("./store-tax").then((m) => m.recordStripeTax(order.id)).catch(() => "");

  const links = await issueDownloadLinks(order.id);
  const profile = await db.storeProfile.findUnique({ where: { userId: order.userId } });
  const currency = profile?.currency || "USD";
  const brand = order.user.businessName || order.user.name;
  const paidWith = pay.method ? ` by ${pay.method}` : "";
  const mail = await sendMail({
    userId: order.userId,
    to: order.customerEmail,
    subject: `Receipt for order ${order.number}`,
    text: `Hi ${order.customerName || "there"},\n\nThank you, your payment of ${formatStoreMoney(order.totalCents, currency)}${paidWith} for order ${order.number} has been received.\n\nYour receipt: ${absoluteUrl(`/pay/order/${order.id}`)}${
      links.length
        ? `\n\nYour digital downloads (links expire in 7 days):\n${links.map((l) => `- ${l.photoName || l.productName}: ${absoluteUrl(`/api/store/download/${l.token}`)}`).join("\n")}`
        : ""
    }\n\n${brand}`,
  });

  const labResults: string[] = [];
  for (const lo of order.labOrders.filter((l) => l.status === "QUEUED")) {
    labResults.push((await sendLabOrder(lo.id)).detail);
  }
  if (pay.processor) {
    await logStudioMessage(order.userId, {
      kind: "PAYMENT",
      name: order.customerName,
      email: order.customerEmail,
      subject: `Order ${order.number} paid: ${formatStoreMoney(order.totalCents, currency)}`,
      body: `${order.customerName || "The client"} paid for order ${order.number}${paidWith}.${links.length ? ` ${links.length} download link${links.length === 1 ? " was" : "s were"} sent automatically.` : ""}${labResults.length ? ` Lab: ${labResults.join("; ")}.` : ""}`,
      meta: `Paid via ${processorName(pay.processor)} · ${pay.ref ?? ""} · receipt ${deliveryNote(mail)}`,
      read: false,
    });
    await notify(order.userId, "ORDER", `Order ${order.number} paid`, formatStoreMoney(order.totalCents, currency), `/store/orders/${order.id}`);
  }
  return { ok: true, links: links.length, mail: deliveryNote(mail), delivered: mail.sent, lab: labResults };
}

/** Offline payment received: release downloads (emailed), send lab orders, settle the payout. */
export async function markOrderPaid(orderId: string, userId: string) {
  const order = await db.order.findFirst({ where: { id: orderId, userId } });
  if (!order) return { error: "Not found" };
  if (order.paymentStatus !== "AWAITING_PAYMENT") return { error: "This order is not awaiting payment" };
  return completeOrderPayment(order.id, { method: order.paymentMethod === "card" || order.paymentMethod === "paypal" ? "offline" : undefined });
}

/** What can still be refunded on an order, and through which route. */
export function orderRefundable(order: { totalCents: number; refundedCents: number; paymentStatus: string }): number {
  if (order.paymentStatus === "AWAITING_PAYMENT") return 0;
  return Math.max(0, order.totalCents - order.refundedCents);
}

/**
 * Refund a store order in full or in part. Card and wallet payments go back
 * through the Stripe refund API first; nothing is recorded if Stripe refuses.
 * Offline payments are recorded so the books are right, and the photographer
 * returns the money themselves.
 */
export async function refundOrder(
  orderId: string,
  userId: string,
  amountCents?: number | null,
  reason = ""
): Promise<{ ok: true; amountCents: number; full: boolean; viaProcessor: boolean; refundId: string } | { error: string }> {
  const order = await db.order.findFirst({ where: { id: orderId, userId } });
  if (!order) return { error: "Not found" };
  if (order.paymentStatus === "AWAITING_PAYMENT") return { error: "This order has not been paid, so there is nothing to refund." };
  const check = checkRefund({ paidCents: order.totalCents, refundedCents: order.refundedCents, amountCents });
  if ("error" in check) return check;
  let refundId = "";
  const viaStripe = isStripeTag(order.processor) && order.paymentRef.startsWith("pi_");
  if (viaStripe) {
    const out = await createStripeRefund({ paymentIntent: order.paymentRef, amountCents: check.amountCents, stripeAccount: stripeAccountOf(order.processor), reason, metadata: { orderId: order.id } });
    if ("error" in out) return { error: `Stripe could not refund this order: ${out.error}` };
    refundId = out.id;
  }
  await recordOrderRefund(order.id, order.refundedCents + check.amountCents, reason, refundId);
  return { ok: true, amountCents: check.amountCents, full: check.full, viaProcessor: viaStripe, refundId };
}

/** Set an order's refunded total (dashboard refund or the charge.refunded webhook) and tell the client. */
export async function recordOrderRefund(orderId: string, refundedTotalCents: number, reason = "", refundId = "") {
  const order = await db.order.findUnique({ where: { id: orderId }, include: { user: true } });
  if (!order) return;
  const refunded = Math.min(order.totalCents, Math.max(0, refundedTotalCents));
  const delta = refunded - order.refundedCents;
  if (delta <= 0) return;
  const full = refunded >= order.totalCents;
  await db.order.update({ where: { id: order.id }, data: { refundedCents: refunded, paymentStatus: full ? "REFUNDED" : "PARTIALLY_REFUNDED" } });
  if (full) await db.storePayout.updateMany({ where: { orderId: order.id }, data: { status: "CANCELLED" } });
  else await db.storePayout.updateMany({ where: { orderId: order.id }, data: { amountCents: { decrement: Math.min(delta, order.payoutCents) } } }).catch(() => undefined);
  const profile = await db.storeProfile.findUnique({ where: { userId: order.userId } });
  const money = (c: number) => formatStoreMoney(c, profile?.currency || "USD");
  const brand = order.user.businessName || order.user.name;
  const mail = await sendMail({
    userId: order.userId,
    to: order.customerEmail,
    subject: `Refund for order ${order.number}`,
    text: `Hi ${order.customerName || "there"},\n\nWe have refunded ${money(delta)} on order ${order.number}${full ? " (the full amount)" : ""}.${refundId ? " It can take 5 to 10 business days to show on your card statement." : ""}${reason ? `\n\nNote: ${reason}` : ""}\n\n${brand}`,
  });
  await logStudioMessage(order.userId, {
    kind: "PAYMENT",
    name: order.customerName,
    email: order.customerEmail,
    subject: `Refund issued: ${money(delta)} on order ${order.number}`,
    body: `${money(delta)} was refunded on order ${order.number}${full ? " (the full amount)" : ` (${money(refunded)} refunded in total)`}.${reason ? ` Reason: ${reason}` : ""}${refundId ? " The money goes back to the client's card through Stripe." : isStripeTag(order.processor) ? "" : " This order was not paid through Stripe, so return the money to the client yourself."}`,
    meta: `${refundId ? `Stripe refund · ${refundId}` : "Recorded refund"} · email ${deliveryNote(mail)}`,
  });
}
