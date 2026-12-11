import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { finishLogin } from "@/lib/finish-login";
import { readLoginTicket, spendLoginTicket, twoStepOn, verifySecondStep } from "@/lib/two-step";
import { clearFailures, rateLimitKey, recordFailure, retryAfterSeconds, tooManyAttempts } from "@/lib/rate-limit";

// P13: second step of sign-in. Trades the ticket from /api/auth/login plus a
// 6 digit code from the authenticator app, or a recovery code, for a session.
export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => ({}));
  const ticket = typeof body.ticket === "string" ? body.ticket : "";
  const code = typeof body.code === "string" ? body.code : "";
  const userId = readLoginTicket(ticket);
  if (!userId) {
    return NextResponse.json({ error: "That sign-in took too long. Enter your email and password again.", restart: true }, { status: 401 });
  }
  // Keyed on the account, not the address, so guessing can't be spread across networks.
  const attemptKey = rateLimitKey("two-step", new Headers(), userId);
  const retryAfter = retryAfterSeconds(attemptKey);
  if (retryAfter > 0) return tooManyAttempts(retryAfter);
  const user = await db.user.findUnique({ where: { id: userId } });
  if (!user || !twoStepOn(user)) {
    return NextResponse.json({ error: "Enter your email and password again.", restart: true }, { status: 401 });
  }
  const result = await verifySecondStep(user, code);
  if (!result.ok) {
    recordFailure(attemptKey);
    return NextResponse.json({ error: "That code didn't work. Check the newest code in your authenticator app." }, { status: 401 });
  }
  clearFailures(attemptKey);
  spendLoginTicket(ticket);
  await finishLogin(user);
  return NextResponse.json({ ok: true, usedRecovery: result.usedRecovery, recoveryLeft: result.recoveryLeft });
}
