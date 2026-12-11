import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { startBookingPayment } from "@/lib/booking-pay-start";

export const runtime = "nodejs";

// Public booking payment. POST { bookingId, choice: "retainer" | "full",
// tipCents?, giftCardCode?, method } returns { url } for Stripe Checkout or
// PayPal. The booking's payment state only changes when the money is confirmed.
export async function POST(req: NextRequest, props: { params: Promise<{ slug: string }> }) {
  const params = await props.params;
  const profile = await db.studioProfile.findUnique({ where: { bookingSlug: params.slug } });
  if (!profile) return NextResponse.json({ error: "Booking site not found" }, { status: 404 });
  const body = await req.json().catch(() => ({}));
  const booking = await db.booking.findFirst({ where: { id: String(body.bookingId ?? ""), userId: profile.userId } });
  if (!booking) return NextResponse.json({ error: "Booking not found" }, { status: 404 });
  const origin = process.env.NEXT_PUBLIC_APP_URL || new URL(req.url).origin;
  return startBookingPayment(origin, booking.id, body);
}
