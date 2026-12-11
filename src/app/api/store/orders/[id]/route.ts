import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth";
import { permissionError } from "@/lib/team";
import { ORDER_STATUSES } from "@/lib/store";
import { retotalOrder } from "@/lib/pay-math";
import { restoreGiftCard } from "@/lib/pay-settle";
import { cancelUnpaidOrder } from "@/lib/order-checkout";
import { orderRefundable, refundOrder } from "@/lib/store-orders";

async function owned(id: string) {
  const user = await getCurrentUser();
  if (!user) return null;
  return db.order.findFirst({ where: { id, userId: user.id } });
}

export async function PATCH(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const order = await owned(params.id);
  if (!order) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const denied = await permissionError("manage_store");
  if (denied) return NextResponse.json({ error: denied }, { status: 403 });

  const body = await req.json().catch(() => ({}));

  // Cancel: an unpaid order is simply cancelled (any gift card balance goes
  // back). A paid order is refunded in full first when asked to.
  if (body.action === "cancel") {
    if (order.status === "CANCELLED") return NextResponse.json({ ok: true, message: "This order is already cancelled." });
    if (order.paymentStatus === "AWAITING_PAYMENT") {
      await cancelUnpaidOrder(order.id, "You cancelled this order before it was paid.");
      return NextResponse.json({ ok: true, message: "Order cancelled. Nothing was charged." });
    }
    let refunded = 0;
    if (body.refund && orderRefundable(order) > 0) {
      const out = await refundOrder(order.id, order.userId, null, "Order cancelled");
      if ("error" in out) return NextResponse.json({ error: out.error }, { status: 400 });
      refunded = out.amountCents;
    }
    await db.order.update({ where: { id: order.id }, data: { status: "CANCELLED" } });
    await db.storePayout.updateMany({ where: { orderId: order.id }, data: { status: "CANCELLED" } });
    await db.labOrder.updateMany({ where: { orderId: order.id, status: "QUEUED" }, data: { status: "CANCELLED" } }).catch(() => undefined);
    return NextResponse.json({ ok: true, refundedCents: refunded, message: refunded ? "Order cancelled and refunded." : "Order cancelled. No refund was made." });
  }

  const data: Record<string, unknown> = {};
  if (typeof body.status === "string" && (ORDER_STATUSES as readonly string[]).includes(body.status)) {
    data.status = body.status;
  }
  if (typeof body.notes === "string") data.notes = body.notes;
  // Change an order: contact and delivery details can be fixed at any time.
  if (typeof body.customerName === "string") data.customerName = body.customerName.trim().slice(0, 120);
  if (typeof body.customerEmail === "string") {
    const email = body.customerEmail.trim().toLowerCase();
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return NextResponse.json({ error: "Enter a valid email address." }, { status: 400 });
    data.customerEmail = email;
  }
  if (typeof body.shippingAddress === "string") data.shippingAddress = body.shippingAddress.trim().slice(0, 600);

  // Change what was ordered. Only before payment, so the amount the client
  // pays always matches the order. After payment, refund the difference instead.
  if (Array.isArray(body.items)) {
    if (order.paymentStatus !== "AWAITING_PAYMENT") {
      return NextResponse.json({ error: "This order is already paid. To take something off, refund that amount instead." }, { status: 409 });
    }
    const items = await db.orderItem.findMany({ where: { orderId: order.id } });
    const wanted = new Map<string, number>();
    for (const raw of body.items as { id?: unknown; qty?: unknown }[]) {
      wanted.set(String(raw.id ?? ""), Math.min(50, Math.max(0, Math.round(Number(raw.qty) || 0))));
    }
    let newSubtotal = 0;
    let left = 0;
    for (const it of items) {
      const qty = wanted.has(it.id) ? (wanted.get(it.id) as number) : it.qty;
      newSubtotal += it.unitCents * qty;
      if (qty > 0) left += 1;
    }
    if (left === 0) return NextResponse.json({ error: "An order needs at least one item. Cancel the order instead." }, { status: 400 });
    const t = retotalOrder({
      oldSubtotalCents: order.subtotalCents,
      oldDiscountCents: order.discountCents,
      oldTaxCents: order.taxCents,
      shippingCents: order.shippingCents,
      giftCardCents: order.giftCardCents,
      newSubtotalCents: newSubtotal,
    });
    for (const it of items) {
      if (!wanted.has(it.id)) continue;
      const qty = wanted.get(it.id) as number;
      if (qty === 0) await db.orderItem.delete({ where: { id: it.id } });
      else if (qty !== it.qty) await db.orderItem.update({ where: { id: it.id }, data: { qty } });
    }
    // Gift card balance the smaller order no longer needs goes back on the card.
    if (t.giftCardCents < order.giftCardCents && order.giftCardCode) {
      await restoreGiftCard(order.userId, order.giftCardCode, order.giftCardCents - t.giftCardCents);
    }
    Object.assign(data, {
      subtotalCents: t.subtotalCents,
      discountCents: t.discountCents,
      taxCents: t.taxCents,
      giftCardCents: t.giftCardCents,
      totalCents: t.totalCents,
      // A payment page opened for the old amount must not settle the new one.
      stripeSessionId: "",
    });
    const payout = await db.storePayout.findUnique({ where: { orderId: order.id } });
    if (payout && order.totalCents > 0) {
      await db.storePayout.update({ where: { id: payout.id }, data: { amountCents: Math.round((payout.amountCents * t.totalCents) / order.totalCents) } });
    }
  }

  await db.order.update({ where: { id: order.id }, data });
  // Phase 5B: keep the payout record in step with cancellations
  if (data.status === "CANCELLED") {
    await db.storePayout.updateMany({ where: { orderId: order.id }, data: { status: "CANCELLED" } });
  } else if (order.status === "CANCELLED" && data.status) {
    await db.storePayout.updateMany({
      where: { orderId: order.id },
      data: { status: order.paymentStatus === "AWAITING_PAYMENT" ? "AWAITING_PAYMENT" : "PAID" },
    });
  }
  return NextResponse.json({ ok: true });
}

export async function DELETE(_req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const order = await owned(params.id);
  if (!order) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const denied = await permissionError("delete");
  if (denied) return NextResponse.json({ error: denied }, { status: 403 });
  await db.order.delete({ where: { id: order.id } });
  return NextResponse.json({ ok: true });
}
