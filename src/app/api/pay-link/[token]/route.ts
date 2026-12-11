import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { startClientPayment } from "@/lib/pay-start";

export const runtime = "nodejs";

// Public payment link. POST { amountCents? (when the link has no fixed
// amount), tipCents?, payerName, payerEmail, method } returns { url } for
// Stripe Checkout or PayPal. A payment is recorded only when the processor
// confirms it.
export async function POST(req: NextRequest, props: { params: Promise<{ token: string }> }) {
  const params = await props.params;
  const link = await db.paymentLink.findUnique({ where: { token: params.token } });
  if (!link || !link.active) return NextResponse.json({ error: "This payment link is no longer active." }, { status: 404 });
  const body = await req.json().catch(() => ({}));
  const amount = link.amountCents > 0 ? link.amountCents : Math.round(Number(body.amountCents) || 0);
  if (!(amount > 0)) return NextResponse.json({ error: "Enter the amount you want to pay." }, { status: 400 });
  if (amount > 5000000) return NextResponse.json({ error: "That amount is too large for a payment link." }, { status: 400 });
  const payerName = typeof body.payerName === "string" ? body.payerName.trim().slice(0, 120) : "";
  const payerEmail = typeof body.payerEmail === "string" ? body.payerEmail.trim().toLowerCase().slice(0, 200) : "";
  const origin = process.env.NEXT_PUBLIC_APP_URL || new URL(req.url).origin;
  const out = await startClientPayment({
    userId: link.userId,
    kind: "paylink",
    dueCents: amount,
    tipCents: body.tipCents,
    tipsAllowed: link.allowTips,
    method: typeof body.method === "string" ? body.method : "",
    description: link.title,
    origin,
    successPath: `/pay/link/${link.token}?paid=1`,
    cancelPath: `/pay/link/${link.token}?cancelled=1`,
    email: payerEmail || undefined,
    metadata: { linkId: link.id, amountCents: String(amount), payerName, payerEmail },
  });
  if ("error" in out) return NextResponse.json({ error: out.error, onlinePaymentEnabled: !out.notConnected }, { status: out.status });
  if ("covered" in out) return NextResponse.json({ error: "Gift cards can't be used on payment links." }, { status: 400 });
  return NextResponse.json({ url: out.url });
}
