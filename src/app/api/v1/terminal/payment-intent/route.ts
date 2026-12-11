import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { terminalContext } from "@/lib/terminal";
import { createTerminalPaymentIntent } from "@/lib/processors";
import { invoiceAmountDue } from "@/lib/invoice-pay";
import { bookingDueCents, cleanTip, legacyPaid } from "@/lib/pay-math";

export const runtime = "nodejs";

// POST { invoiceId | bookingId | linkId, amountCents? (links without a fixed
// amount), tipCents? }: a card-present payment intent for Tap to Pay. The
// phone app collects the card with the Stripe Terminal SDK; the invoice,
// booking or link is only marked paid when Stripe's webhook confirms it.
export async function POST(req: NextRequest) {
  const ctx = await terminalContext(req);
  if ("error" in ctx) return ctx.error;
  const body = await req.json().catch(() => ({}));
  const userId = ctx.user.id;
  let due = 0;
  let description = "";
  let metadata: Record<string, string> = {};

  if (body.invoiceId) {
    const inv = await db.invoice.findFirst({ where: { id: String(body.invoiceId), userId } });
    if (!inv) return NextResponse.json({ error: "Invoice not found" }, { status: 404 });
    const d = await invoiceAmountDue(inv.token, typeof body.installmentId === "string" ? body.installmentId : undefined);
    if ("error" in d) return NextResponse.json({ error: d.error }, { status: 400 });
    due = d.dueCents;
    description = `Invoice ${inv.number}`;
    metadata = { kind: "invoice", invoiceToken: inv.token, installmentId: d.installmentId };
  } else if (body.bookingId) {
    const b = await db.booking.findFirst({ where: { id: String(body.bookingId), userId } });
    if (!b) return NextResponse.json({ error: "Booking not found" }, { status: 404 });
    due = bookingDueCents({ totalCents: b.totalCents, retainerCents: b.retainerCents, paidCents: b.paidCents + legacyPaid(b), payFull: body.payFull === true || b.paymentStatus === "RETAINER_PAID" });
    description = b.title || "Booking";
    metadata = { kind: "booking", bookingId: b.id, baseCents: String(due) };
  } else if (body.linkId) {
    const link = await db.paymentLink.findFirst({ where: { id: String(body.linkId), userId, active: true } });
    if (!link) return NextResponse.json({ error: "Payment link not found" }, { status: 404 });
    due = link.amountCents > 0 ? link.amountCents : Math.round(Number(body.amountCents) || 0);
    description = link.title;
    metadata = { kind: "paylink", linkId: link.id, amountCents: String(due) };
  } else {
    return NextResponse.json({ error: "Send invoiceId, bookingId or linkId." }, { status: 400 });
  }
  if (due <= 0) return NextResponse.json({ error: "Nothing is due." }, { status: 400 });
  const tip = ctx.setup.profile.tipsEnabled ? cleanTip(body.tipCents, due) : 0;
  if (due + tip < 50) return NextResponse.json({ error: "Card payments need to be at least $0.50." }, { status: 400 });
  const out = await createTerminalPaymentIntent({ amountCents: due + tip, description, metadata: { ...metadata, tipCents: String(tip) }, stripeAccount: ctx.setup.stripeAccount });
  if ("error" in out) return NextResponse.json({ error: out.error }, { status: 502 });
  return NextResponse.json({ paymentIntent: out.id, clientSecret: out.clientSecret, amountCents: due + tip, tipCents: tip });
}
