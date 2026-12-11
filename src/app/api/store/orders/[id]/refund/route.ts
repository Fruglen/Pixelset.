import { NextRequest, NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { permissionError } from "@/lib/team";
import { refundOrder } from "@/lib/store-orders";

export const runtime = "nodejs";

// Refund a store order, in full or in part. POST { amountCents?, reason? }.
// Card and wallet payments are sent back through Stripe; nothing is recorded
// unless Stripe accepts the refund.
export async function POST(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Not signed in" }, { status: 401 });
  const denied = await permissionError("manage_store");
  if (denied) return NextResponse.json({ error: denied }, { status: 403 });
  const body = await req.json().catch(() => ({}));
  const amount = body.amountCents == null || body.amountCents === "" ? null : Math.round(Number(body.amountCents));
  if (amount != null && (!Number.isFinite(amount) || amount <= 0)) {
    return NextResponse.json({ error: "Enter the amount to refund." }, { status: 400 });
  }
  const out = await refundOrder(params.id, user.id, amount, typeof body.reason === "string" ? body.reason.slice(0, 300) : "");
  if ("error" in out) return NextResponse.json({ error: out.error }, { status: out.error === "Not found" ? 404 : 400 });
  return NextResponse.json(out);
}
