import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { galleryGate, readGalleryAccess, writeGalleryAccess } from "@/lib/gallery-auth";
import { checkCollectionPassword } from "@/lib/gallery-secrets";
import { rateLimitKey, recordFailure, retryAfterSeconds, tooManyAttempts } from "@/lib/rate-limit";
import { isTvCode, normalizeTvCode } from "@/lib/tv-code";
import { photoWatermarked } from "@/lib/watermark";
import { signedFilmUrl } from "@/lib/video-stream";

// GLE-145: the TV browser experience (/tv) pairs with a collection by code.
//
// POST { code, password? }
//  - 404 when no PUBLISHED, unexpired collection carries that code (draft,
//    pre-release and expired collections never resolve; the message is the same
//    so codes cannot be probed for status).
//  - { needsPassword: true, name, brand } when the collection has a password
//    and none (or a wrong one, then 401) was sent. No media leaves before the
//    password is verified server side.
//  - Otherwise the public-safe payload: name, brand, cover and the films.
//
// On success the gallery access cookie is written for this browser with the
// password satisfied and the TV flag set, so /media and the preview routes let
// the TV load exactly what the gallery itself would show a visitor.

export const dynamic = "force-dynamic";

const NOT_FOUND = "No gallery matches that code. Check the code shown in your gallery and try again.";

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => ({}));
  const code = normalizeTvCode(typeof body.code === "string" ? body.code : "");
  if (!isTvCode(code)) return NextResponse.json({ error: "Enter the 6-character code shown in your gallery." }, { status: 400 });

  // Code guesses and password guesses share one limiter per IP.
  const attemptKey = rateLimitKey("tv-pair", req.headers, "");
  const lockedFor = retryAfterSeconds(attemptKey);
  if (lockedFor > 0) return tooManyAttempts(lockedFor);

  const collection = await db.collection.findFirst({
    where: { tvCode: code },
    include: {
      user: { select: { businessName: true, name: true, previewSize: true, previewQuality: true } },
      sets: { orderBy: { order: "asc" }, include: { photos: { where: { deletedAt: null }, orderBy: { order: "asc" } } } },
    },
  });
  // Same visibility rules as the gallery page, minus the viewer-specific gates.
  if (!collection || collection.status !== "PUBLISHED" || galleryGate(collection, { pw: true, email: "", name: "", sets: [], lists: [], verified: "", tv: true })) {
    recordFailure(attemptKey);
    return NextResponse.json({ error: NOT_FOUND }, { status: 404 });
  }

  const brand = collection.user.businessName || collection.user.name;

  if (collection.password) {
    const presented = typeof body.password === "string" ? body.password : null;
    if (presented === null) {
      return NextResponse.json({ needsPassword: true, name: collection.name, brand });
    }
    const ok = await checkCollectionPassword(collection, presented);
    // Re-checked after the slow hash, with no await before the record below.
    const retryAfter = retryAfterSeconds(attemptKey);
    if (retryAfter > 0) return tooManyAttempts(retryAfter);
    if (!ok) {
      recordFailure(attemptKey);
      return NextResponse.json({ error: "Incorrect password", needsPassword: true, name: collection.name, brand }, { status: 401 });
    }
  }

  // Pair this browser: the same cookie the gallery writes after its own gates.
  const access = await readGalleryAccess(collection.id);
  await writeGalleryAccess(collection.id, { ...access, pw: true, tv: true });

  const pv = `${collection.user.previewSize}-${collection.user.previewQuality}`;
  // Films a visitor may play: public photos in non-exclusive sets, gallery order.
  const sets = collection.sets.filter((s) => !s.clientExclusive);
  const videos = sets.flatMap((s) =>
    s.photos
      .filter((p) => p.mediaType === "VIDEO" && !p.isPrivate && !p.hiddenByClient && !!p.url)
      .map((p) => ({
        id: p.id,
        // TV mode: a signed link, so TV browsers that drop cookies still play the film
        url: p.isExternal ? p.url : signedFilmUrl(p.id, "orig"),
        posterUrl: p.posterUrl,
        filename: p.filename,
        filmType: p.filmType,
        durationSec: p.durationSec,
        setName: s.name,
      }))
  );

  // Cover: the uploaded cover image, else the chosen cover photo, else the first film's poster.
  const visible = sets.flatMap((s) => s.photos).filter((p) => !p.isPrivate);
  const coverPhoto = (collection.coverPhotoId ? visible.find((p) => p.id === collection.coverPhotoId) : null) ?? visible.find((p) => p.mediaType === "VIDEO" && p.posterUrl) ?? visible[0] ?? null;
  let coverUrl = collection.coverImageUrl;
  if (!coverUrl && coverPhoto) {
    if (coverPhoto.mediaType === "VIDEO" || coverPhoto.mediaType === "RAW") coverUrl = coverPhoto.posterUrl;
    else if (photoWatermarked(collection.watermark, coverPhoto.watermarkMode)) coverUrl = `/api/wm/${coverPhoto.id}?w=1920&v=${pv}`;
    else coverUrl = `/api/preview/${coverPhoto.id}?w=1920&v=${pv}`;
  }

  // TV mode slideshow: every photo a visitor may see, gallery order, big previews.
  const photos = sets.flatMap((s) =>
    s.photos
      .filter((p) => (p.mediaType === "IMAGE" || (p.mediaType === "RAW" && !!p.posterUrl)) && !p.isPrivate && !p.hiddenByClient && !!p.url)
      .map((p) => ({
        id: p.id,
        url: photoWatermarked(collection.watermark, p.watermarkMode) ? `/api/wm/${p.id}?w=2560&v=${pv}` : `/api/preview/${p.id}?w=2560&v=${pv}`,
        width: p.width,
        height: p.height,
        setName: s.name,
      }))
  );

  return NextResponse.json({
    ok: true,
    photos,
    name: collection.name,
    brand,
    coverUrl,
    eventDate: collection.eventDate ? collection.eventDate.toISOString() : null,
    videos,
  });
}
