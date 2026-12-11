import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { getStudioProfile } from "@/lib/studio";
import { clientPaymentMethods, instantPayoutsEnabled, paymentsStatus } from "@/lib/processors";

export const dynamic = "force-dynamic";

// Is Stripe connected on this server, in test or live mode, and what can this
// studio charge with right now? Never returns a key.
export async function GET() {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const profile = await getStudioProfile(user.id);
  const methods = clientPaymentMethods(profile);
  return NextResponse.json({
    ...paymentsStatus(),
    studio: {
      route: profile.stripeConnected ? "stripe" : profile.pixoraPaymentsConnected ? "pixora" : "off",
      cardsLive: methods.stripeLive,
      paypalLive: methods.paypalLive,
      wallets: methods.wallets,
      tapToPayReady: methods.stripeLive && !!profile.terminalLocationId,
      instantPayouts: instantPayoutsEnabled(),
    },
  });
}
