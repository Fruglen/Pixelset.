import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { addSubscriber } from "@/lib/subscribers";
import { rateLimitKey, recordFailure, retryAfterSeconds, tooManyAttempts } from "@/lib/rate-limit";

// Gallery build 2026-12-11 (G113): public sign-up from the standalone page.
export async function POST(req: NextRequest, props: { params: Promise<{ slug: string }> }) {
  const params = await props.params;
  // Each try counts, so one visitor cannot flood a photographer's list.
  const key = rateLimitKey("join-page", req.headers, params.slug);
  const wait = retryAfterSeconds(key);
  if (wait > 0) return tooManyAttempts(wait);
  recordFailure(key);
  const owner = await db.user.findFirst({ where: { signupSlug: params.slug, signupEnabled: true }, select: { id: true } });
  if (!owner) return NextResponse.json({ error: "This sign-up page is not available" }, { status: 404 });
  const body = await req.json().catch(() => ({}));
  if (body.consent !== true) return NextResponse.json({ error: "Please tick the box to agree to receive emails" }, { status: 400 });
  const r = await addSubscriber({ userId: owner.id, email: String(body.email || ""), name: typeof body.name === "string" ? body.name : "", source: "SIGNUP_PAGE" });
  if (!r.ok) return NextResponse.json({ error: r.error }, { status: 400 });
  return NextResponse.json({ ok: true });
}
