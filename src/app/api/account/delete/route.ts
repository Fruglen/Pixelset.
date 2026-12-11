import { NextRequest, NextResponse } from "next/server";
import { cookies } from "next/headers";
import { db } from "@/lib/db";
import { SESSION_COOKIE, verifyPassword } from "@/lib/auth";
import { currentLogin } from "@/lib/own-login";
import { twoStepOn, verifySecondStep } from "@/lib/two-step";
import { deleteAccount, deletionBlocker } from "@/lib/account-delete";
import { sendMail } from "@/lib/mailer";
import { clearFailures, rateLimitKey, recordFailure, retryAfterSeconds, tooManyAttempts } from "@/lib/rate-limit";

// P21: Settings > Account > Delete my account. Owner only, with the password,
// the two-step code when that is on, and the word DELETE typed out.

export async function GET() {
  const me = await currentLogin();
  if (!me) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!me.isOwner) return NextResponse.json({ allowed: false, reason: "Only the studio owner can delete the account." });
  const subs = await db.subscription.findMany({ where: { userId: me.login.id } });
  const [galleries, photos, clients] = await Promise.all([
    db.collection.count({ where: { userId: me.login.id } }),
    db.photo.count({ where: { collection: { userId: me.login.id } } }),
    db.contact.count({ where: { userId: me.login.id } }).catch(() => 0),
  ]);
  return NextResponse.json({
    allowed: true,
    blocker: deletionBlocker(subs),
    twoStep: twoStepOn(me.login),
    counts: { galleries, photos, clients },
  });
}

export async function POST(req: NextRequest) {
  const me = await currentLogin();
  if (!me) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!me.isOwner) return NextResponse.json({ error: "Only the studio owner can delete the account. Ask them to remove you from the team instead." }, { status: 403 });
  const { login } = me;
  const attemptKey = rateLimitKey("account-delete", new Headers(), login.id);
  const retryAfter = retryAfterSeconds(attemptKey);
  if (retryAfter > 0) return tooManyAttempts(retryAfter);
  const body = await req.json().catch(() => ({}));
  if (String(body.confirm || "").trim() !== "DELETE") {
    return NextResponse.json({ error: "Type DELETE in capitals to confirm." }, { status: 400 });
  }
  if (typeof body.password !== "string" || !verifyPassword(body.password, login.passwordHash)) {
    recordFailure(attemptKey);
    return NextResponse.json({ error: "Your password is not right." }, { status: 400 });
  }
  if (twoStepOn(login)) {
    const second = await verifySecondStep(login, typeof body.code === "string" ? body.code : "");
    if (!second.ok) {
      recordFailure(attemptKey);
      return NextResponse.json({ error: "Enter the code from your authenticator app." }, { status: 400 });
    }
  }
  clearFailures(attemptKey);
  const blocker = deletionBlocker(await db.subscription.findMany({ where: { userId: login.id } }));
  if (blocker) return NextResponse.json({ error: blocker }, { status: 409 });

  const result = await deleteAccount(login.id);
  cookies().delete(SESSION_COOKIE);
  await sendMail({
    to: login.email,
    subject: "Your Pixora account has been deleted",
    text: `Your Pixora account (${login.email}) and everything in it have been deleted: ${result.galleries} galleries with their photos, your website, clients, documents and settings.\n\nGallery links you shared no longer open. If you want to use Pixora again, you're welcome to sign up any time.`,
  });
  return NextResponse.json({ ok: true, ...result });
}
