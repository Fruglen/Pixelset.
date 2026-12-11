import { NextRequest, NextResponse } from "next/server";
import { terminalContext } from "@/lib/terminal";
import { createTerminalConnectionToken } from "@/lib/processors";

export const runtime = "nodejs";

// POST: a short-lived Stripe Terminal connection token for the Tap to Pay
// reader in the phone app. Never returns a Stripe key.
export async function POST(req: NextRequest) {
  const ctx = await terminalContext(req);
  if ("error" in ctx) return ctx.error;
  const out = await createTerminalConnectionToken({ location: ctx.setup.profile.terminalLocationId || undefined, stripeAccount: ctx.setup.stripeAccount });
  if ("error" in out) return NextResponse.json({ error: out.error }, { status: 502 });
  return NextResponse.json({ secret: out.secret, location: ctx.setup.profile.terminalLocationId || null, mode: ctx.setup.mode });
}
