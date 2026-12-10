import { NextRequest, NextResponse } from "next/server";
import { requestPasswordReset } from "@/lib/password-reset";
import { rateLimitKey, recordFailure, retryAfterSeconds, tooManyAttempts } from "@/lib/rate-limit";

// Forgot password, step 1: email a reset link. The answer is the same whether
// or not the address has an account, so the endpoint cannot be used to probe
// which emails are registered. Requests are rate limited per address + IP
// with the same counter the login route uses.
export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => ({}));
  const email = typeof body.email === "string" ? body.email.toLowerCase().trim() : "";
  const attemptKey = rateLimitKey("forgot", req.headers, email || "unknown");
  const retryAfter = retryAfterSeconds(attemptKey);
  if (retryAfter > 0) return tooManyAttempts(retryAfter);
  recordFailure(attemptKey);
  if (email) await requestPasswordReset(email).catch(() => false);
  return NextResponse.json({ ok: true });
}
