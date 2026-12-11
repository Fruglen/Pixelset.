import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { verifyPassword } from "@/lib/auth";
import { clearFailures, rateLimitKey, recordFailure, retryAfterSeconds, tooManyAttempts } from "@/lib/rate-limit";
import { finishFirstStep } from "@/lib/sign-in";

export async function POST(req: NextRequest) {
  const { email, password } = await req.json();
  if (typeof email !== "string" || typeof password !== "string") {
    return NextResponse.json({ error: "Email and password required" }, { status: 400 });
  }
  const normalizedEmail = email.toLowerCase().trim();
  const user = await db.user.findUnique({ where: { email: normalizedEmail } });
  // GLE-118: check, verify, and record stay synchronous (no await) so parallel
  // requests cannot race the counter. Unknown emails count the same as known ones.
  const attemptKey = rateLimitKey("login", req.headers, normalizedEmail);
  const retryAfter = retryAfterSeconds(attemptKey);
  if (retryAfter > 0) return tooManyAttempts(retryAfter);
  if (!user || !verifyPassword(password, user.passwordHash)) {
    recordFailure(attemptKey);
    return NextResponse.json({ error: "Invalid email or password" }, { status: 401 });
  }
  clearFailures(attemptKey);
  // Night build (Pricing lane): Studio Manager Volume plan IP whitelisting,
  // then (plans build, P13) the authenticator code when two-step sign-in is on.
  const out = await finishFirstStep(user, req.headers);
  if ("error" in out) return NextResponse.json({ error: out.error }, { status: out.status });
  // No session yet when a code is still needed: the client asks for it next.
  if ("twoFactor" in out) return NextResponse.json({ ok: false, twoFactor: true });
  return NextResponse.json({ ok: true });
}
