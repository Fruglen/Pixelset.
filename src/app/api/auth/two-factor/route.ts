import { NextRequest, NextResponse } from "next/server";
import { clearFailures, rateLimitKey, recordFailure, retryAfterSeconds, tooManyAttempts } from "@/lib/rate-limit";
import { finishSecondStep } from "@/lib/sign-in";
import { checkSecondStep, clearPendingSignIn, readPendingSignIn } from "@/lib/totp";

// Plans build (P13): the second step of signing in. The password (or Apple)
// step left a short-lived signed cookie; a right code turns it into a session.
export async function POST(req: NextRequest) {
  const userId = await readPendingSignIn();
  if (!userId) return NextResponse.json({ error: "That took a little too long. Please sign in again.", restart: true }, { status: 401 });
  const body = await req.json().catch(() => ({}));
  const code = typeof body.code === "string" ? body.code.trim() : "";
  const key = rateLimitKey("two-step", req.headers, userId);
  const wait = retryAfterSeconds(key);
  if (wait > 0) return tooManyAttempts(wait);
  const res = await checkSecondStep(userId, code);
  if (!res.ok) {
    recordFailure(key);
    return NextResponse.json({ error: "That code is not right. Enter the newest code from your app, or one of your recovery codes." }, { status: 401 });
  }
  clearFailures(key);
  await clearPendingSignIn();
  if (!(await finishSecondStep(userId))) return NextResponse.json({ error: "Please sign in again.", restart: true }, { status: 401 });
  return NextResponse.json({ ok: true, usedRecovery: !!res.usedRecovery, recoveryLeft: res.recoveryLeft ?? null });
}
