import { NextRequest, NextResponse } from "next/server";
import QRCode from "qrcode";
import { getCurrentSession, verifyPassword } from "@/lib/auth";
import { db } from "@/lib/db";
import { clearFailures, rateLimitKey, recordFailure, retryAfterSeconds, tooManyAttempts } from "@/lib/rate-limit";
import { absoluteUrl, sendMail } from "@/lib/mailer";
import { checkSecondStep, disableTotp, enableTotp, recoveryCodesLeft, regenerateRecovery, startTotpSetup } from "@/lib/totp";

// Plans build (P13): turn two-step sign-in on and off for the signed-in
// login. It belongs to the person signing in, so a team member sets up their
// own and cannot change the owner's.
async function me() {
  const session = await getCurrentSession();
  if (!session) return null;
  return db.user.findUnique({ where: { id: session.userId }, select: { id: true, email: true, passwordHash: true, totpEnabledAt: true, totpRecovery: true } });
}

export async function GET() {
  const user = await me();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  return NextResponse.json({ enabled: !!user.totpEnabledAt, since: user.totpEnabledAt, recoveryLeft: user.totpEnabledAt ? recoveryCodesLeft(user.totpRecovery) : 0 });
}

export async function POST(req: NextRequest) {
  const user = await me();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const body = await req.json().catch(() => ({}));
  const action = String(body.action ?? "");
  const code = typeof body.code === "string" ? body.code.trim() : "";
  const key = rateLimitKey("two-step-settings", req.headers, user.id);
  const wait = retryAfterSeconds(key);
  if (wait > 0) return tooManyAttempts(wait);

  if (action === "start") {
    if (user.totpEnabledAt) return NextResponse.json({ error: "Two-step sign-in is already on. Turn it off first to set up a new phone." }, { status: 400 });
    // The password is asked again so an unlocked laptop is not enough to lock the owner out.
    if (typeof body.password !== "string" || !verifyPassword(body.password, user.passwordHash)) {
      recordFailure(key);
      return NextResponse.json({ error: "That password is not right." }, { status: 403 });
    }
    const setup = await startTotpSetup(user.id, user.email);
    const qr = await QRCode.toDataURL(setup.uri, { margin: 1, width: 220 });
    return NextResponse.json({ ok: true, secret: setup.secret, uri: setup.uri, qr });
  }
  if (action === "enable") {
    const out = await enableTotp(user.id, code);
    if ("error" in out) {
      recordFailure(key);
      return NextResponse.json({ error: out.error }, { status: 400 });
    }
    clearFailures(key);
    // Tell the owner of the login, so a change they did not make is noticed.
    await sendMail({
      to: user.email,
      subject: "Two-step sign-in is on for your Pixora account",
      pixoraBrand: true,
      text: `Two-step sign-in is now on. From now on Pixora asks for a code from your authenticator app after your password.\n\nIf you didn't turn this on, change your password and check Settings > Security: ${absoluteUrl("/settings/security")}`,
    }).catch(() => undefined);
    return NextResponse.json({ ok: true, recovery: out.recovery });
  }
  if (action === "recovery" || action === "disable") {
    if (!user.totpEnabledAt) return NextResponse.json({ error: "Two-step sign-in is not on." }, { status: 400 });
    const proof = await checkSecondStep(user.id, code);
    if (!proof.ok) {
      recordFailure(key);
      return NextResponse.json({ error: "That code is not right. Enter the newest code from your app, or a recovery code." }, { status: 403 });
    }
    clearFailures(key);
    if (action === "recovery") return NextResponse.json({ ok: true, recovery: await regenerateRecovery(user.id) });
    await disableTotp(user.id);
    await sendMail({
      to: user.email,
      subject: "Two-step sign-in was turned off for your Pixora account",
      pixoraBrand: true,
      text: `Two-step sign-in is now off, so your password alone signs in.\n\nIf you didn't do this, change your password now in Settings > Security: ${absoluteUrl("/settings/security")}`,
    }).catch(() => undefined);
    return NextResponse.json({ ok: true });
  }
  return NextResponse.json({ error: "Unknown action" }, { status: 400 });
}
