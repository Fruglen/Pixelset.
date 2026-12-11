import { NextRequest } from "next/server";
import { startInvoicePayment } from "@/lib/invoice-pay-start";

export const runtime = "nodejs";

// Card, Apple Pay and Google Pay for an invoice (same checks as /api/pay/[token]).
export async function POST(req: NextRequest, props: { params: Promise<{ token: string }> }) {
  const params = await props.params;
  const body = await req.json().catch(() => ({}));
  return startInvoicePayment(req, params.token, { ...body, method: "card" });
}
