import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { orderPayOptions, startOrderCardCheckout, startOrderPayPal, confirmOrderCheckout } from "@/lib/order-checkout";

export const runtime = "nodejs";

// Public: pay for a store order that is still awaiting payment. The order id
// is the unguessable link from the client's confirmation email.
// POST { method: "card" | "paypal" } returns { url } to Stripe Checkout or PayPal.
export async function POST(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const order = await db.order.findUnique({ where: { id: params.id } });
  if (!order) return NextResponse.json({ error: "Order not found" }, { status: 404 });
  if (order.status === "CANCELLED") return NextResponse.json({ error: "This order was cancelled." }, { status: 409 });
  if (order.paymentStatus !== "AWAITING_PAYMENT") return NextResponse.json({ error: "This order is already paid." }, { status: 409 });
  const body = await req.json().catch(() => ({}));
  const method = body.method === "paypal" ? "paypal" : "card";
  const pay = await orderPayOptions(order.userId);
  if ((method === "card" && !pay.card) || (method === "paypal" && !pay.paypal)) {
    return NextResponse.json(
      { error: "Payments are not connected yet, so this order can't be paid online. Please contact your photographer.", notConnected: true },
      { status: 409 }
    );
  }
  const origin = process.env.NEXT_PUBLIC_APP_URL || new URL(req.url).origin;
  const started = method === "card" ? await startOrderCardCheckout(order.id, origin) : await startOrderPayPal(order.id, origin);
  if ("error" in started) return NextResponse.json({ error: started.error }, { status: 502 });
  return NextResponse.json({ url: started.url });
}

// GET: current payment state (the receipt page polls this after paying).
export async function GET(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const sessionId = new URL(req.url).searchParams.get("session_id") || undefined;
  if (sessionId) await confirmOrderCheckout(params.id, sessionId).catch(() => false);
  const order = await db.order.findUnique({ where: { id: params.id }, select: { paymentStatus: true, status: true } });
  if (!order) return NextResponse.json({ error: "Order not found" }, { status: 404 });
  return NextResponse.json({ paymentStatus: order.paymentStatus, status: order.status });
}
