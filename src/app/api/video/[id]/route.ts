import { NextRequest, NextResponse } from "next/server";
import { createReadStream } from "fs";
import { stat } from "fs/promises";
import path from "path";
import { Readable } from "stream";
import { db } from "@/lib/db";
import { canViewPhotoRendition } from "@/lib/media-access";
import { GALLERY_LIMITS, planFor } from "@/lib/plans";
import { b2Enabled, keyFromStoredUrl, presignGet } from "@/lib/storage";
import { localRenditionPath, renditionKey } from "@/lib/video-renditions";
import { isFilmQuality, parseRange, resolveQuality, verifyFilmSignature, type FilmQuality } from "@/lib/video-stream";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// G11/G12: play one film at one quality.
//   GET /api/video/<id>?q=orig|1080|720[&exp=..&sig=..]
// Access: the owner, a visitor the gallery lets see the film (cookie), or a
// live signature from the gallery page (needed for AirPlay and Chromecast,
// which fetch the film without the visitor's cookies).
// With B2 storage the response redirects to a short-lived presigned URL, so
// bytes never flow through the web server. Without B2 the file streams from
// disk with Range support, which every video player needs for seeking.

const FORBIDDEN = { error: "Forbidden" };

export async function GET(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const sp = req.nextUrl.searchParams;
  const qRaw = sp.get("q") ?? "orig";
  const q: FilmQuality = isFilmQuality(qRaw) ? qRaw : "orig";

  const photo = await db.photo.findUnique({
    where: { id: params.id },
    include: { set: true, collection: { include: { accessGroups: true } } },
  });
  if (!photo || photo.mediaType !== "VIDEO" || photo.deletedAt) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  const exp = Number(sp.get("exp"));
  const sig = sp.get("sig") ?? "";
  let allowed = false;
  if (sig) {
    // A signature only proves the gallery page let someone see this film. If
    // the photographer has since hidden it or closed the gallery, stop.
    allowed =
      verifyFilmSignature(photo.id, q, exp, sig) &&
      !photo.isPrivate &&
      photo.collection.status !== "DRAFT" &&
      !(photo.collection.expiresAt && photo.collection.expiresAt.getTime() < Date.now());
  }
  if (!allowed) {
    allowed = await canViewPhotoRendition(photo, sp.get("qs") ?? "").catch(() => false);
  }
  if (!allowed) return NextResponse.json(FORBIDDEN, { status: 403, headers: { "Cache-Control": "no-store" } });

  const plan = await planFor(photo.collection.userId);
  const plan4k = GALLERY_LIMITS[plan.gallery].video4k;
  const pick = resolveQuality(q, photo, plan4k);

  if (pick.kind === "original" && photo.isExternal) {
    return NextResponse.redirect(photo.url, { status: 302, headers: { "Cache-Control": "private, max-age=300" } });
  }
  const key = pick.kind === "original" ? keyFromStoredUrl(photo.url) : renditionKey(photo.collectionId, photo.id, pick.height);
  if (!key) return NextResponse.json({ error: "Not found" }, { status: 404 });

  if (b2Enabled()) {
    try {
      const url = await presignGet(key, 6 * 3600);
      return NextResponse.redirect(url, { status: 302, headers: { "Cache-Control": "private, max-age=300" } });
    } catch {
      return NextResponse.json({ error: "Storage unavailable" }, { status: 502 });
    }
  }
  return streamLocal(pick.kind === "original" ? path.join(process.cwd(), "public", key) : localRenditionPath(key), req.headers.get("range"));
}

async function streamLocal(file: string, rangeHeader: string | null): Promise<NextResponse> {
  let size: number;
  try {
    const st = await stat(file);
    if (!st.isFile()) throw new Error("not a file");
    size = st.size;
  } catch {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }
  const type = /\.mov$/i.test(file) ? "video/quicktime" : /\.m4v$/i.test(file) ? "video/x-m4v" : "video/mp4";
  const range = parseRange(rangeHeader, size);
  if (range === "invalid") {
    return new NextResponse(null, { status: 416, headers: { "Content-Range": `bytes */${size}` } });
  }
  const start = range?.start ?? 0;
  const end = range?.end ?? size - 1;
  const stream = Readable.toWeb(createReadStream(file, { start, end })) as ReadableStream;
  const headers: Record<string, string> = {
    "Content-Type": type,
    "Content-Length": String(end - start + 1),
    "Accept-Ranges": "bytes",
    "Cache-Control": "private, max-age=300",
  };
  if (range) headers["Content-Range"] = `bytes ${start}-${end}/${size}`;
  return new NextResponse(stream, { status: range ? 206 : 200, headers });
}
