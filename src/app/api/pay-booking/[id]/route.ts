import { NextRequest } from "next/server";
import { startBookingPayment } from "@/lib/booking-pay-start";

export const runtime = "nodejs";

// Public: pay a booking's retainer or balance from its payment page. The
// booking id is the unguessable link the client was given.
export async function POST(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const body = await req.json().catch(() => ({}));
  const origin = process.env.NEXT_PUBLIC_APP_URL || new URL(req.url).origin;
  return startBookingPayment(origin, params.id, body);
}
