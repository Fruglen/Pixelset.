import { NextRequest, NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { permissionError } from "@/lib/team";
import { db } from "@/lib/db";
import { getStudioProfile, logStudioMessage } from "@/lib/studio";
import { paymentsStatus } from "@/lib/processors";

// Move card payments between Pixora Payments (the platform's Stripe account)
// and the photographer's own Stripe account, or turn them off. Only one is
// ever in use. Payments already taken keep the account that took them, so
// refunds for older payments still go back the right way after a switch.
export async function POST(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const denied = await permissionError("payments");
  if (denied) return NextResponse.json({ error: denied }, { status: 403 });
  const body = await req.json().catch(() => ({}));
  const to = body.to === "pixora" || body.to === "stripe" || body.to === "off" ? (body.to as "pixora" | "stripe" | "off") : null;
  if (!to) return NextResponse.json({ error: "Choose Pixora Payments, your own Stripe account, or off." }, { status: 400 });
  const profile = await getStudioProfile(user.id);
  const from = profile.stripeConnected ? "stripe" : profile.pixoraPaymentsConnected ? "pixora" : "off";
  const account = typeof body.stripeAccount === "string" && /^acct_[A-Za-z0-9]+$/.test(body.stripeAccount.trim()) ? body.stripeAccount.trim() : profile.stripeAccount;
  await db.studioProfile.update({
    where: { id: profile.id },
    // The saved account id is kept when switching away, so switching back is one tap.
    data: { pixoraPaymentsConnected: to === "pixora", stripeConnected: to === "stripe", stripeAccount: account },
  });
  const [openInvoices, unpaidOrders] = await Promise.all([
    db.invoice.count({ where: { userId: user.id, status: "SENT" } }),
    db.order.count({ where: { userId: user.id, paymentStatus: "AWAITING_PAYMENT", status: { not: "CANCELLED" } } }),
  ]);
  const names = { pixora: "Pixora Payments", stripe: "your own Stripe account", off: "off" };
  const st = paymentsStatus();
  let message =
    to === "off"
      ? "Card payments are off. Clients will see your other ways to pay."
      : `Card payments now go through ${names[to]}.`;
  if (to !== "off" && from !== to) {
    message += ` ${openInvoices} open invoice${openInvoices === 1 ? "" : "s"} and ${unpaidOrders} unpaid order${unpaidOrders === 1 ? "" : "s"} will be paid the new way. Payments you already took stay where they are, and their refunds go back through the account that took them.`;
  }
  if (to === "stripe" && !account) message += " Add your Stripe account ID below and press Save to finish.";
  if (to !== "off" && !st.connected) message += " Payments not connected yet: this starts working when the Stripe keys are on the server.";
  if (from !== to) {
    await logStudioMessage(user.id, { kind: "PAYMENT", subject: `Card payments switched to ${names[to]}`, body: message, meta: `Switched from ${names[from]}` });
  }
  return NextResponse.json({ ok: true, from, to, message, openInvoices, unpaidOrders });
}
