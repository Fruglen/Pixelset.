import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { terminalContext } from "@/lib/terminal";
import { createTerminalLocation } from "@/lib/processors";

export const runtime = "nodejs";

// GET: the Stripe Terminal location saved for this studio (Tap to Pay needs one).
export async function GET(req: NextRequest) {
  const ctx = await terminalContext(req);
  if ("error" in ctx) return ctx.error;
  return NextResponse.json({ location: ctx.setup.profile.terminalLocationId || null });
}

// POST { displayName?, line1, city, state, postalCode, country? }: register the
// studio's address with Stripe Terminal once and remember the location id.
export async function POST(req: NextRequest) {
  const ctx = await terminalContext(req);
  if ("error" in ctx) return ctx.error;
  if (ctx.setup.profile.terminalLocationId) return NextResponse.json({ location: ctx.setup.profile.terminalLocationId, existing: true });
  const body = await req.json().catch(() => ({}));
  const str = (v: unknown, max = 120) => (typeof v === "string" ? v.trim().slice(0, max) : "");
  const address = { line1: str(body.line1), city: str(body.city), state: str(body.state, 40), postal_code: str(body.postalCode, 20), country: (str(body.country, 2) || "US").toUpperCase() };
  if (!address.line1 || !address.city || !address.postal_code) {
    return NextResponse.json({ error: "Send the studio address: line1, city, state and postalCode." }, { status: 400 });
  }
  const out = await createTerminalLocation({ displayName: str(body.displayName) || ctx.user.businessName || ctx.user.name || "Studio", address, stripeAccount: ctx.setup.stripeAccount });
  if ("error" in out) return NextResponse.json({ error: out.error }, { status: 502 });
  await db.studioProfile.update({ where: { userId: ctx.user.id }, data: { terminalLocationId: out.id } });
  return NextResponse.json({ location: out.id });
}
