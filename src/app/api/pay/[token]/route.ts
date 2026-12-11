import { NextRequest } from "next/server";
import { startInvoicePayment } from "@/lib/invoice-pay-start";

export const runtime = "nodejs";

// Public invoice payment. POST { installmentId?, method: "card" | "paypal",
// tipCents?, giftCardCode? } returns { url } for Stripe Checkout or PayPal.
// A client request never marks an invoice paid: that happens only when
// Stripe's webhook or a PayPal capture confirms the money, or when a gift
// card the photographer issued covers the whole amount.
export async function POST(req: NextRequest, props: { params: Promise<{ token: string }> }) {
  const params = await props.params;
  const body = await req.json().catch(() => ({}));
  return startInvoicePayment(req, params.token, body);
}
