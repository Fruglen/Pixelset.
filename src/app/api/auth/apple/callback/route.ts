import { NextRequest, NextResponse } from "next/server";
import { cookies } from "next/headers";
import { randomBytes } from "crypto";
import { appleExchange, appleReady, readAppleState } from "@/lib/apple-auth";
import { getCurrentSession, hashPassword } from "@/lib/auth";
import { createPhotographerAccount } from "@/lib/account-create";
import { SECURE_COOKIES } from "@/lib/cookie-flags";
import { db } from "@/lib/db";
import { finishFirstStep } from "@/lib/sign-in";

export const dynamic = "force-dynamic";

const STATE_COOKIE = "pxl_apple";

// Plans build (P15): Apple sends the person back here with a one-time code.
export async function POST(req: NextRequest) {
  const origin = process.env.NEXT_PUBLIC_APP_URL || req.nextUrl.origin;
  // Apple's answer is a cross-site POST. A plain redirect from it can make
  // some browsers leave the new session cookie out of the next request, so
  // the browser is handed a tiny page that moves on by itself instead.
  const to = (path: string) => {
    const url = `${origin}${path}`.replace(/"/g, "%22").replace(/</g, "%3C");
    return new NextResponse(
      `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta http-equiv="refresh" content="0;url=${url}"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Signing you in</title></head><body style="font-family:system-ui;padding:2rem"><p>Signing you in…</p><p><a href="${url}">Continue</a></p></body></html>`,
      { status: 200, headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store", "X-Pixora-Next": path } }
    );
  };
  if (!appleReady()) return to("/login?apple=off");
  const form = await req.formData().catch(() => null);
  if (!form) return to("/login?apple=failed");
  if (form.get("error")) return to(`/login?apple=${form.get("error") === "user_cancelled_authorize" ? "cancelled" : "failed"}`);
  const state = readAppleState(String(form.get("state") ?? ""));
  const code = String(form.get("code") ?? "");
  if (!state || !code) return to("/login?apple=failed");
  if (SECURE_COOKIES) {
    const seen = (await cookies()).get(STATE_COOKIE)?.value;
    (await cookies()).delete(STATE_COOKIE);
    if (seen !== state.nonce) return to("/login?apple=failed");
  }

  let who;
  try {
    who = await appleExchange(code, origin, state.nonce);
  } catch {
    return to("/login?apple=failed");
  }

  // Adding Apple to the login that is signed in right now.
  if (state.link) {
    const session = await getCurrentSession();
    if (!session || session.userId !== state.link) return to("/login?apple=failed");
    const taken = await db.user.findUnique({ where: { appleSub: who.sub }, select: { id: true } });
    if (taken && taken.id !== session.userId) return to("/settings/security?apple=taken");
    await db.user.update({ where: { id: session.userId }, data: { appleSub: who.sub } });
    return to("/settings/security?apple=linked");
  }

  let user = await db.user.findUnique({ where: { appleSub: who.sub } });
  let isNew = false;
  if (!user && who.email && who.emailVerified) {
    // Same verified email as an existing account: it is the same person.
    user = await db.user.findUnique({ where: { email: who.email } });
    if (user) user = await db.user.update({ where: { id: user.id }, data: { appleSub: who.sub } });
  }
  if (!user) {
    if (!who.email) return to("/login?apple=failed");
    // Apple sends the name only the very first time, as a small JSON note.
    let name = "";
    try {
      const u = JSON.parse(String(form.get("user") ?? "{}")) as { name?: { firstName?: string; lastName?: string } };
      name = [u.name?.firstName, u.name?.lastName].filter(Boolean).join(" ").slice(0, 80);
    } catch {}
    const made = await createPhotographerAccount({
      name: name || who.email.split("@")[0],
      email: who.email,
      // No password is known to anyone. "Forgot password" sets one if they ever want it.
      passwordHash: hashPassword(randomBytes(32).toString("hex")),
      appleSub: who.sub,
      referralCode: state.ref,
    });
    user = await db.user.findUnique({ where: { id: made.user.id } });
    isNew = true;
  }
  if (!user) return to("/login?apple=failed");

  const out = await finishFirstStep(user, req.headers);
  if ("error" in out) return to("/login?apple=blocked");
  if ("twoFactor" in out) return to(`/login?step=code${state.next ? `&next=${encodeURIComponent(state.next)}` : ""}`);
  return to(isNew ? "/welcome" : state.next || "/dashboard");
}
