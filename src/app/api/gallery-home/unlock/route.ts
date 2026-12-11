import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { grantAccess, passwordMatches } from "@/lib/home-access";
import { rateLimitKey, recordFailure, retryAfterSeconds, tooManyAttempts, clearFailures } from "@/lib/rate-limit";

// Gallery build 2026-12-11 (G77, G98): a visitor enters the password of a
// gallery homepage or of a shared folder. Body: { kind: "home" | "folder", slug, password }
export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => ({}));
  const kind = body.kind === "folder" ? "folder" : "home";
  const slug = typeof body.slug === "string" ? body.slug : "";
  const key = rateLimitKey(`${kind}-unlock`, req.headers, slug);
  const wait = retryAfterSeconds(key);
  if (wait > 0) return tooManyAttempts(wait);
  const target =
    kind === "home"
      ? await db.user.findUnique({ where: { galleryHomeSlug: slug }, select: { id: true, galleryHomePassword: true } }).then((u) => (u ? { id: u.id, sealed: u.galleryHomePassword } : null))
      : await db.folder.findUnique({ where: { slug }, select: { id: true, password: true, isPublic: true } }).then((f) => (f && f.isPublic ? { id: f.id, sealed: f.password } : null));
  if (!target) return NextResponse.json({ error: "Not found" }, { status: 404 });
  if (!target.sealed) return NextResponse.json({ ok: true });
  if (!passwordMatches(target.sealed, typeof body.password === "string" ? body.password : "")) {
    recordFailure(key);
    return NextResponse.json({ error: "That password is not right. Please check it and try again." }, { status: 401 });
  }
  clearFailures(key);
  await grantAccess(kind, target.id, target.sealed);
  return NextResponse.json({ ok: true });
}
