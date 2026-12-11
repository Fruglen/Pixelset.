import { NextRequest, NextResponse } from "next/server";
import { db } from "./db";
import { galleryGate, readGalleryAccess, writeGalleryAccess, type GalleryAccess } from "./gallery-auth";
import { checkCollectionPassword } from "./gallery-secrets";
import { rateLimitKey, recordFailure, retryAfterSeconds, tooManyAttempts } from "./rate-limit";
import { apiError } from "./api-v1";

// Gallery build 2026-12-11: the client side of the token API, for phone apps.
// A visitor is the same visitor the web gallery knows: the signed gallery
// cookie set by POST /api/gallery/{slug}/unlock. As a shortcut, a request may
// carry the gallery password in the X-Gallery-Password header; a correct one
// is remembered in the same cookie. Wrong guesses count against the same
// limit as the web unlock form.

const GATE_MESSAGE: Record<string, { status: number; error: string }> = {
  draft: { status: 404, error: "Gallery not found" },
  expired: { status: 410, error: "This gallery has expired" },
  prerelease: { status: 403, error: "This gallery is not open yet" },
  password: { status: 401, error: "This gallery needs its password" },
  email: { status: 401, error: "This gallery asks for your email first" },
};

export async function openGallery(req: NextRequest, slug: string) {
  const collection = await db.collection.findUnique({
    where: { slug },
    include: { sets: { orderBy: { order: "asc" } }, user: { select: { businessName: true, name: true } } },
  });
  if (!collection || collection.deletedAt) return { error: apiError("Gallery not found", 404) as NextResponse };
  let access: GalleryAccess = await readGalleryAccess(collection.id);

  const presented = req.headers.get("x-gallery-password");
  if (collection.password && !access.pw && presented !== null && presented !== "") {
    const key = rateLimitKey("gallery-unlock", req.headers, collection.id);
    const locked = retryAfterSeconds(key);
    if (locked > 0) return { error: tooManyAttempts(locked) };
    const ok = await checkCollectionPassword(collection, presented);
    const lockedNow = retryAfterSeconds(key);
    if (lockedNow > 0) return { error: tooManyAttempts(lockedNow) };
    if (!ok) {
      recordFailure(key);
      return { error: apiError("Incorrect password", 401, { reason: "password" }) };
    }
    access = { ...access, pw: true };
    await writeGalleryAccess(collection.id, access);
  }

  const gate = galleryGate(collection, access);
  if (gate) {
    const g = GATE_MESSAGE[gate];
    return { error: apiError(g.error, g.status, gate === "draft" ? {} : { reason: gate }) };
  }
  return { collection, access };
}

/** The sets this visitor may see: open sets plus any private set they unlocked. */
export function visibleSets<T extends { id: string; clientExclusive: boolean }>(sets: T[], access: GalleryAccess): T[] {
  return sets.filter((s) => !s.clientExclusive || access.sets.includes(s.id));
}
