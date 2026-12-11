import { NextResponse } from "next/server";
import { db } from "./db";
import { bookingDueCents, legacyPaid } from "./pay-math";
import { settleBookingPayment } from "./pay-settle";
import { startClientPayment } from "./pay-start";

// Start a client's payment for a booking: the retainer (deposit) or the full
// amount, with an optional tip and gift card. Shared by the booking site
// route and the "finish your booking" link.
export async function startBookingPayment(origin: string, bookingId: string, body: Record<string, unknown>, backPath?: string) {
  const b = await db.booking.findUnique({ where: { id: bookingId }, include: { contact: true } });
  if (!b) return NextResponse.json({ error: "Booking not found" }, { status: 404 });
  if (b.status === "WAITLIST") return NextResponse.json({ error: "Waitlist spots don't need a payment." }, { status: 400 });
  if (b.status === "CANCELLED") return NextResponse.json({ error: "This booking was cancelled. Nothing is due." }, { status: 400 });
  const payFull = body.choice === "full" || body.payFull === true;
  const due = bookingDueCents({ totalCents: b.totalCents, retainerCents: b.retainerCents, paidCents: b.paidCents + legacyPaid(b), payFull: payFull || b.paymentStatus === "RETAINER_PAID" });
  if (due <= 0) return NextResponse.json({ ok: true, paymentStatus: b.paymentStatus, message: "Nothing is due right now." });
  const done = backPath || `/pay/booking/${b.id}`;
  const out = await startClientPayment({
    userId: b.userId,
    kind: "booking",
    dueCents: due,
    tipCents: body.tipCents,
    giftCardCode: typeof body.giftCardCode === "string" ? body.giftCardCode : "",
    method: typeof body.method === "string" ? body.method : "",
    description: `${b.title}${due < b.totalCents ? ", retainer" : ""}`,
    origin,
    successPath: `${done}${done.includes("?") ? "&" : "?"}paid=1`,
    cancelPath: `${done}${done.includes("?") ? "&" : "?"}cancelled=1`,
    email: b.contact?.email || undefined,
    metadata: { bookingId: b.id, baseCents: String(due) },
  });
  if ("error" in out) return NextResponse.json({ error: out.error, paymentStatus: b.paymentStatus, onlinePaymentEnabled: !out.notConnected }, { status: out.status });
  if ("covered" in out) {
    const settled = await settleBookingPayment(b.id, { method: "gift card", processor: "", ref: "", baseCents: due, giftCardId: out.giftCardId, giftCents: out.giftCents });
    if ("error" in settled) return NextResponse.json({ error: settled.error }, { status: 400 });
    return NextResponse.json({ ok: true, paid: true, paymentStatus: settled.paymentStatus });
  }
  return NextResponse.json({ url: out.url });
}
