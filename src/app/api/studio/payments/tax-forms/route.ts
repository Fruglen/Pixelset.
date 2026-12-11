import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { chargeSetup } from "@/lib/pay-settle";
import { listStripeTaxForms, paymentsStatus } from "@/lib/processors";

export const runtime = "nodejs";

// 1099-K (US). Stripe prepares and files the form; Pixora only shows what
// Stripe reports for the photographer's connected account. Without keys or a
// connected account there is nothing to show, and this says so.
export async function GET() {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const status = paymentsStatus();
  const setup = await chargeSetup(user.id);
  if (!status.connected) return NextResponse.json({ connected: false, forms: [], note: "Payments not connected yet, so there are no tax forms to show." });
  if (!setup.stripeAccount) {
    return NextResponse.json({ connected: true, ownAccount: false, forms: [], note: "Tax forms are issued by Stripe to the account that receives the money. Connect your own Stripe account to see yours here." });
  }
  const out = await listStripeTaxForms(setup.stripeAccount);
  if ("error" in out) return NextResponse.json({ connected: true, ownAccount: true, forms: [], note: "Stripe has no tax forms to show for this account right now.", detail: out.error });
  return NextResponse.json({ connected: true, ownAccount: true, forms: out.forms.map((f) => ({ id: f.id, type: f.type, year: f.year, status: f.status })) });
}
