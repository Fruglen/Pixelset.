import { NextRequest, NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { permissionError } from "@/lib/team";
import { chargeSetup } from "@/lib/pay-settle";
import { createStripePayout, getStripeBalance, instantPayoutsEnabled, paymentsStatus } from "@/lib/processors";
import { fmtMoney, logStudioMessage } from "@/lib/studio";

export const runtime = "nodejs";

// Stripe balance and instant payouts for a photographer's own connected
// Stripe account. Instant payouts are off unless STRIPE_INSTANT_PAYOUTS=1,
// and are never run against the shared Pixora account.
async function context() {
  const user = await getCurrentUser();
  if (!user) return null;
  const setup = await chargeSetup(user.id);
  const status = paymentsStatus();
  return { user, setup, status, account: setup.stripeAccount, ownAccount: Boolean(setup.stripeAccount) && status.connected };
}

export async function GET() {
  const ctx = await context();
  if (!ctx) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const base = { connected: ctx.status.connected, mode: ctx.status.mode, label: ctx.status.label, ownAccount: ctx.ownAccount, instantEnabled: instantPayoutsEnabled() && ctx.ownAccount };
  if (!ctx.ownAccount) return NextResponse.json({ ...base, balance: null });
  const bal = await getStripeBalance(ctx.account);
  if ("error" in bal) return NextResponse.json({ ...base, balance: null, error: bal.error });
  return NextResponse.json({ ...base, balance: bal });
}

export async function POST(req: NextRequest) {
  const ctx = await context();
  if (!ctx) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const denied = await permissionError("payments");
  if (denied) return NextResponse.json({ error: denied }, { status: 403 });
  if (!ctx.status.connected) return NextResponse.json({ error: "Payments not connected yet. Nothing was paid out." }, { status: 409 });
  if (!ctx.ownAccount) return NextResponse.json({ error: "Instant payouts need your own connected Stripe account. Payments Pixora handles for you are paid out on the normal schedule." }, { status: 409 });
  if (!instantPayoutsEnabled()) return NextResponse.json({ error: "Instant payouts are not switched on yet." }, { status: 409 });
  const body = await req.json().catch(() => ({}));
  const amount = Math.round(Number(body.amountCents) || 0);
  if (amount <= 0) return NextResponse.json({ error: "Enter the amount to pay out." }, { status: 400 });
  const bal = await getStripeBalance(ctx.account);
  if ("error" in bal) return NextResponse.json({ error: bal.error }, { status: 502 });
  if (amount > bal.instantCents) return NextResponse.json({ error: `Only ${fmtMoney(bal.instantCents)} is available for an instant payout right now.` }, { status: 400 });
  const out = await createStripePayout({ amountCents: amount, instant: true, stripeAccount: ctx.account });
  if ("error" in out) return NextResponse.json({ error: out.error }, { status: 502 });
  await logStudioMessage(ctx.user.id, { kind: "PAYMENT", subject: `Instant payout started: ${fmtMoney(amount)}`, body: `You asked Stripe to send ${fmtMoney(amount)} to your bank or debit card now. Stripe charges its instant payout fee.`, meta: `Stripe payout · ${out.id}` });
  return NextResponse.json({ ok: true, ...out });
}
