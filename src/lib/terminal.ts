import { NextRequest, NextResponse } from "next/server";
import { getCurrentUser } from "./auth";
import { userFromBearer } from "./api-token";
import { chargeSetup } from "./pay-settle";
import { NOT_CONNECTED_LABEL } from "./processors";

// Tap to Pay groundwork for a future phone app. The app authenticates with
// the photographer's API token (or their signed-in session), asks for a
// Stripe Terminal connection token, and collects a card-present payment that
// the Stripe webhook settles like any other.

export async function terminalContext(req: NextRequest) {
  const user = (await userFromBearer(req)) ?? (await getCurrentUser());
  if (!user) return { error: NextResponse.json({ error: "Sign in or send your API token as: Authorization: Bearer <token>" }, { status: 401 }) };
  const setup = await chargeSetup(user.id);
  if (!setup.stripeLive) {
    return { error: NextResponse.json({ error: `${NOT_CONNECTED_LABEL}. Tap to Pay needs card payments switched on.`, connected: false }, { status: 409 }) };
  }
  return { user, setup };
}
