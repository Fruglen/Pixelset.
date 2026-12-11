import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { verifyPassword } from "@/lib/auth";
import { currentLogin } from "@/lib/own-login";
import { sealForOwner, openForOwner } from "@/lib/secret-vault";
import { checkTimeCode, twoStepOn, verifySecondStep } from "@/lib/two-step";
import { hashRecoveryCode, newRecoveryCodes, newTotpSecret, otpauthUrl, parseRecoveryHashes } from "@/lib/totp";
import { sendMail, absoluteUrl } from "@/lib/mailer";
import { clearFailures, rateLimitKey, recordFailure, retryAfterSeconds, tooManyAttempts } from "@/lib/rate-limit";

// P13: Settings > Security > Two-step sign-in. Each login (the owner and every
// team member) turns it on for itself.

export async function GET() {
  const me = await currentLogin();
  if (!me) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  return NextResponse.json({
    on: twoStepOn(me.login),
    since: me.login.totpEnabledAt,
    recoveryLeft: twoStepOn(me.login) ? parseRecoveryHashes(me.login.totpRecovery).length : 0,
  });
}

function fresh(codes: string[]) {
  return JSON.stringify(codes.map(hashRecoveryCode));
}

export async function POST(req: NextRequest) {
  const me = await currentLogin();
  if (!me) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const { login } = me;
  const body = await req.json().catch(() => ({}));
  const action = String(body.action || "");
  const code = typeof body.code === "string" ? body.code : "";
  const attemptKey = rateLimitKey("two-step-settings", new Headers(), login.id);
  const retryAfter = retryAfterSeconds(attemptKey);
  if (retryAfter > 0) return tooManyAttempts(retryAfter);
  const fail = (error: string, status = 400) => {
    recordFailure(attemptKey);
    return NextResponse.json({ error }, { status });
  };

  if (action === "start") {
    if (twoStepOn(login)) return NextResponse.json({ error: "Two-step sign-in is already on. Turn it off first to move it to a new app." }, { status: 409 });
    const secret = newTotpSecret();
    const sealed = sealForOwner(secret);
    if (!sealed) return NextResponse.json({ error: "Two-step sign-in isn't set up on the server yet (it needs SESSION_SECRET)." }, { status: 503 });
    await db.user.update({ where: { id: login.id }, data: { totpSecret: sealed, totpEnabledAt: null, totpRecovery: "[]" } });
    return NextResponse.json({ secret, otpauth: otpauthUrl(secret, login.email) });
  }

  if (action === "enable") {
    if (twoStepOn(login)) return NextResponse.json({ error: "Two-step sign-in is already on." }, { status: 409 });
    if (!openForOwner(login.totpSecret)) return NextResponse.json({ error: "Start again to get a new code to scan." }, { status: 400 });
    if (!checkTimeCode(login, code)) return fail("That code didn't match. Type the 6 digits your app shows now.");
    clearFailures(attemptKey);
    const codes = newRecoveryCodes();
    await db.user.update({ where: { id: login.id }, data: { totpEnabledAt: new Date(), totpRecovery: fresh(codes) } });
    await sendMail({
      to: login.email,
      subject: "Two-step sign-in is on for your Pixora account",
      text: `Two-step sign-in is now on. From now on Pixora asks for a code from your authenticator app after your password.\n\nIf you didn't turn this on, change your password and check Settings > Security: ${absoluteUrl("/settings/security")}`,
    });
    return NextResponse.json({ ok: true, recoveryCodes: codes });
  }

  if (action === "recovery") {
    if (!twoStepOn(login)) return NextResponse.json({ error: "Two-step sign-in is off." }, { status: 400 });
    if (!checkTimeCode(login, code)) return fail("That code didn't match. Type the 6 digits your app shows now.");
    clearFailures(attemptKey);
    const codes = newRecoveryCodes();
    await db.user.update({ where: { id: login.id }, data: { totpRecovery: fresh(codes) } });
    return NextResponse.json({ ok: true, recoveryCodes: codes });
  }

  if (action === "disable") {
    if (!twoStepOn(login)) return NextResponse.json({ ok: true });
    if (typeof body.password !== "string" || !verifyPassword(body.password, login.passwordHash)) return fail("Your password is not right.");
    const second = await verifySecondStep(login, code);
    if (!second.ok) return fail("That code didn't work. Use a code from your app or one of your recovery codes.");
    clearFailures(attemptKey);
    await db.user.update({ where: { id: login.id }, data: { totpSecret: "", totpEnabledAt: null, totpRecovery: "[]" } });
    await sendMail({
      to: login.email,
      subject: "Two-step sign-in was turned off for your Pixora account",
      text: `Two-step sign-in is now off, so your password alone signs in.\n\nIf you didn't do this, change your password now in Settings > Security: ${absoluteUrl("/settings/security")}`,
    });
    return NextResponse.json({ ok: true });
  }

  return NextResponse.json({ error: "Unknown action" }, { status: 400 });
}
