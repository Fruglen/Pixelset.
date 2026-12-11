import { NextRequest, NextResponse } from "next/server";
import { captureOrderPayPal } from "@/lib/order-checkout";

export const runtime = "nodejs";

// PayPal sends the client back here after they approve the payment. The
// capture happens server-side; only a completed capture marks the order paid.
export async function GET(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const url = new URL(req.url);
  const origin = process.env.NEXT_PUBLIC_APP_URL || url.origin;
  const token = url.searchParams.get("token") || "";
  if (url.searchParams.get("cancelled") || !token) {
    return NextResponse.redirect(`${origin}/pay/order/${params.id}?cancelled=1`);
  }
  const out = await captureOrderPayPal(params.id, token);
  return NextResponse.redirect(`${origin}/pay/order/${params.id}${"error" in out ? "?failed=1" : "?paid=1"}`);
}
