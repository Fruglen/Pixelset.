import { NextRequest, NextResponse } from "next/server";
import { resetPassword } from "@/lib/password-reset";
import { rateLimitKey, recordFailure, retryAfterSeconds, tooManyAttempts } from "@/lib/rate-limit";

// Forgot password, step 2: consume the emailed token and set a new password.
// A successful reset also signs the account out on every device.
export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => ({}));
  const token = typeof body.token === "string" ? body.token : "";
  const password = typeof body.password === "string" ? body.password : "";
  const attemptKey = rateLimitKey("reset", req.headers, token.slice(0, 12) || "unknown");
  const retryAfter = retryAfterSeconds(attemptKey);
  if (retryAfter > 0) return tooManyAttempts(retryAfter);
  const out = await resetPassword(token, password);
  if (!out.ok) {
    recordFailure(attemptKey);
    return NextResponse.json({ error: out.error }, { status: 400 });
  }
  return NextResponse.json({ ok: true });
}
