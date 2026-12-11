import { NextRequest, NextResponse } from "next/server";
import { verifyStripeSignature } from "@/lib/processors";
import { processStripeEvent, type StripeEvent } from "@/lib/stripe-events";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// The one Stripe webhook for Pixora: store orders, invoices, bookings,
// payment links, refunds, disputes and plan subscriptions all arrive here.
// Point Stripe at https://<your site>/api/stripe/webhook (see
// docs/payments-setup.md). The signature is checked against
// STRIPE_WEBHOOK_SECRET; without that secret the route stays closed.
export async function POST(req: NextRequest) {
  if (!process.env.STRIPE_WEBHOOK_SECRET) {
    return NextResponse.json({ ok: false, status: "Payments not connected yet", reason: "STRIPE_WEBHOOK_SECRET is not set" }, { status: 503 });
  }
  const payload = await req.text();
  // Events from photographers' own connected Stripe accounts come through a
  // second Stripe endpoint with its own secret (optional).
  const sig = req.headers.get("stripe-signature");
  const connectSecret = process.env.STRIPE_CONNECT_WEBHOOK_SECRET;
  if (!verifyStripeSignature(payload, sig) && !(connectSecret && verifyStripeSignature(payload, sig, connectSecret))) {
    return NextResponse.json({ error: "Bad signature" }, { status: 400 });
  }
  let event: StripeEvent;
  try {
    event = JSON.parse(payload) as StripeEvent;
  } catch {
    return NextResponse.json({ error: "Bad payload" }, { status: 400 });
  }
  if (!event?.id || !event.type || !event.data?.object) return NextResponse.json({ error: "Bad payload" }, { status: 400 });
  try {
    const out = await processStripeEvent(event);
    return NextResponse.json({ received: true, duplicate: out.duplicate, result: out.result });
  } catch (e) {
    // A 500 makes Stripe retry the event later.
    console.error("stripe webhook failed", event.type, event.id, e);
    return NextResponse.json({ error: "Webhook handling failed" }, { status: 500 });
  }
}
