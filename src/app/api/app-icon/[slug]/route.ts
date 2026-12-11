import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { safeFetchBytes } from "@/lib/safe-fetch";
import { isStoredUrl, readStoredBytes } from "@/lib/storage";
import { pickCover } from "@/lib/mobile-app-design";

export const runtime = "nodejs";

// Square PNG app icon generated from the collection cover (center-cropped via
// sharp). Falls back to an accent-color monogram when no cover exists.
export async function GET(req: NextRequest, props: { params: Promise<{ slug: string }> }) {
  const params = await props.params;
  const app = await db.mobileApp.findUnique({
    where: { slug: params.slug },
    include: { collection: { include: { photos: { where: { deletedAt: null }, orderBy: { order: "asc" } } } } },
  });
  if (!app || !app.enabled) return NextResponse.json({ error: "Not found" }, { status: 404 });

  const size = Math.min(1024, Math.max(48, Number(req.nextUrl.searchParams.get("size")) || 512));
  const collection = app.collection;
  // A06: the app's own cover pick wins, then the gallery cover, then the first photo.
  const cover = pickCover(collection.photos.filter((p) => !p.isPrivate), app.coverPhotoId, collection.coverPhotoId);

  const sharp = (await import("sharp")).default;

  let source: Buffer | null = null;
  if (cover) {
    // Videos and RAW files use their poster/preview image.
    const src = cover.mediaType === "IMAGE" ? cover.url : cover.posterUrl;
    if (src) {
      if (!(cover.isExternal && cover.mediaType === "IMAGE") && isStoredUrl(src)) {
        source = await readStoredBytes(src);
      } else {
        source = await safeFetchBytes(src);
      }
    }
  }

  let png: Buffer | null = null;
  if (source) {
    png = await sharp(source)
      .rotate()
      .resize(size, size, { fit: "cover" })
      .png()
      .toBuffer()
      .catch(() => null); // not an image: fall back to the monogram
  }
  if (!png) {
    const letter = (app.appName.match(/[A-Za-z0-9\u00C0-\u024F]/)?.[0] ?? "P").toUpperCase();
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}">
      <rect width="100%" height="100%" fill="${app.accentColor}"/>
      <text x="50%" y="54%" font-family="Georgia, serif" font-size="${size * 0.5}" fill="rgba(255,255,255,0.92)"
        text-anchor="middle" dominant-baseline="middle">${letter}</text>
    </svg>`;
    png = await sharp(Buffer.from(svg)).png().toBuffer();
  }

  return new NextResponse(new Uint8Array(png), {
    headers: { "Content-Type": "image/png", "Cache-Control": "public, max-age=3600" },
  });
}
