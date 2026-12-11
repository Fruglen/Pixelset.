import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { verifyPassword } from "@/lib/auth";
import { clearFailures, rateLimitKey, recordFailure, retryAfterSeconds, tooManyAttempts } from "@/lib/rate-limit";
import { clientIp, loginIpAllowed } from "@/lib/ip-guard";
import { checkSecondStep } from "@/lib/totp";
import { IP_BLOCKED } from "@/lib/sign-in";
import { createAppSession } from "@/lib/app-session";
import { ROLE_LABELS } from "@/lib/team";

// Studio build 2026-12-11 (D06): sign in from the Pixora phone apps.
// POST { email, password, code?, deviceName? }
//   -> { token, expiresAt, role, account } on success
//   -> 401 { twoFactor: true } when two-step sign-in is on and no code was sent
// Same checks as the web sign-in: rate limit, IP allow list, two-step code.
export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => ({}));
  const email = typeof body.email === "string" ? body.email.toLowerCase().trim() : "";
  const password = typeof body.password === "string" ? body.password : "";
  if (!email || !password) return NextResponse.json({ error: "Email and password required" }, { status: 400 });

  const user = await db.user.findUnique({ where: { email } });
  const key = rateLimitKey("login", req.headers, email);
  const wait = retryAfterSeconds(key);
  if (wait > 0) return tooManyAttempts(wait);
  if (!user || !verifyPassword(password, user.passwordHash)) {
    recordFailure(key);
    return NextResponse.json({ error: "Invalid email or password" }, { status: 401 });
  }
  if (!(await loginIpAllowed(user.id, clientIp(req.headers)))) return NextResponse.json({ error: IP_BLOCKED }, { status: 403 });

  if (user.totpEnabledAt) {
    const code = typeof body.code === "string" ? body.code.trim() : "";
    if (!code) return NextResponse.json({ error: "Enter the code from your authenticator app.", twoFactor: true }, { status: 401 });
    const res = await checkSecondStep(user.id, code);
    if (!res.ok) {
      recordFailure(key);
      return NextResponse.json({ error: "That code is not right. Enter the newest code from your app, or one of your recovery codes.", twoFactor: true }, { status: 401 });
    }
  }
  clearFailures(key);

  const session = await createAppSession(user, {
    deviceName: typeof body.deviceName === "string" ? body.deviceName : "",
    userAgent: req.headers.get("user-agent") || "",
    ip: clientIp(req.headers),
  });
  const owner = user.teamOwnerId ? await db.user.findUnique({ where: { id: user.teamOwnerId } }) : user;
  return NextResponse.json({
    token: session.token,
    expiresAt: session.expiresAt.toISOString(),
    role: session.role,
    roleLabel: ROLE_LABELS[session.role] ?? session.role,
    login: { name: user.name, email: user.email },
    account: { name: owner?.businessName || owner?.name || "", email: owner?.email || "" },
  });
}
