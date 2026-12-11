import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { photoWatermarked, watermarkFromUser, watermarkedPreview } from "@/lib/watermark";
import { clampQuality, previewRendition, renditionCached, renditionWidth } from "@/lib/previews";
import { ensureRawPreview } from "@/lib/raw-preview";
import { canViewPhotoRendition, isFullyPublicPhoto } from "@/lib/media-access";

export const runtime = "nodejs";

// Phase 5B platform: sized preview rendition at the photographer's chosen
// preview size and quality. Watermarked photos are never served clean here;
// GIFs keep their animation (original file).
export async function GET(req: NextRequest, props: { params: Promise<{ photoId: string }> }) {
  const params = await props.params;
  const photo = await db.photo.findUnique({
    where: { id: params.photoId },
    include: {
      set: true,
      collection: { include: { accessGroups: true, user: true } },
    },
  });
  const qs = req.nextUrl.searchParams.get("qs") ?? "";
  // GLE-116: same response for missing and denied, so IDs cannot be probed.
  // Mobile fix 2026-12-10: a video has no image to resize, but its poster
  // frame does; dashboard grids (Library, Starred, Trash, app previews) ask
  // for sized posters through this route, so a video with a poster is served
  // from that poster. A video with no poster stays a 404 as before.
  if (!photo || (photo.mediaType === "VIDEO" && !photo.posterUrl) || !(await canViewPhotoRendition(photo, qs))) {
    return NextResponse.json({ error: "Not found" }, { status: 404, headers: { "Cache-Control": "no-store" } });
  }
  const asked = Number(req.nextUrl.searchParams.get("w")) || 1600;
  let src = photo.mediaType === "IMAGE" ? photo.url : photo.posterUrl;
  // RAW uploaded before embedded JPEG extraction: build its preview now.
  if (photo.mediaType === "RAW" && !src) src = await ensureRawPreview(photo);
  if (!src) return NextResponse.json({ error: "No preview" }, { status: 404 });
  if (/\.gif$/i.test(src)) {
    // GLE-115: /media checks entitlement, so a Quick Share token must survive the redirect.
    // Mobile fix 2026-12-10: a RELATIVE Location keeps the browser on the
    // origin it came from (an absolute URL built from req.url switched origin
    // behind the proxy and dropped the viewer's cookies).
    const target = `${src}${qs ? `${src.includes("?") ? "&" : "?"}qs=${encodeURIComponent(qs)}` : ""}`;
    return new NextResponse(null, { status: 302, headers: { Location: target, "Cache-Control": "no-store" } });
  }
  const user = photo.collection.user;
  const width = renditionWidth(asked, user.previewSize);
  const quality = clampQuality(user.previewQuality);
  const source = { id: photo.id, url: src, isExternal: photo.isExternal && photo.mediaType === "IMAGE" };

  // Mobile fix 2026-12-10: watermarked photos used to be answered with a 302
  // to /api/wm built from req.url. Behind a proxy that absolute URL could
  // carry a different host than the page (localhost / internal hostname), so
  // the browser followed it cross-origin WITHOUT the gallery cookies and got
  // a 404: every watermarked tile in a password / email / draft-gated gallery
  // failed to load, and even when it worked each tile cost two round trips.
  // The watermarked rendition is now rendered and returned right here.
  if (photo.mediaType !== "VIDEO" && photoWatermarked(photo.collection.watermark, photo.watermarkMode)) {
    const out = await watermarkedPreview(source, watermarkFromUser(user), width, quality);
    if (!out) return NextResponse.json({ error: "Could not render the preview" }, { status: 502 });
    return new NextResponse(new Uint8Array(out), {
      headers: {
        "Content-Type": "image/jpeg",
        "Cache-Control": isFullyPublicPhoto(photo) ? "private, max-age=3600" : "private, max-age=1800",
        "X-Preview-Width": String(width),
        "X-Preview-Quality": String(quality),
        "X-Preview-Watermark": "1",
      },
    });
  }

  const cached = await renditionCached(photo.id, width, quality);
  const out = await previewRendition(source, width, quality, user.previewSharpen);
  if (!out) return NextResponse.json({ error: "Could not render the preview" }, { status: 502 });
  return new NextResponse(new Uint8Array(out), {
    headers: {
      "Content-Type": "image/jpeg",
      // GLE-116: shared caching only for fully public photos. Mobile fix
      // 2026-12-10: gated photos cache in the viewer's own browser (private)
      // instead of no-store, which re-downloaded every rendition on every
      // visit and made galleries crawl on phones.
      "Cache-Control": isFullyPublicPhoto(photo) ? "public, max-age=86400" : "private, max-age=3600",
      "X-Preview-Width": String(width),
      "X-Preview-Quality": String(quality),
      "X-Preview-Cache": cached ? "hit" : "miss",
    },
  });
}
