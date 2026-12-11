import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { openGallery, visibleSets } from "@/lib/api-v1-gallery";
import { pageLimit } from "@/lib/api-v1";

export const dynamic = "force-dynamic";

// GET a published gallery the way a visitor sees it: name, sets and photos.
// Photo addresses are the same sized previews the web gallery uses, so the
// photographer's watermark and privacy rules apply here too. Originals are
// only ever reached through the download rules (see /downloads).
// ?setId= &limit= &cursor=
export async function GET(req: NextRequest, props: { params: Promise<{ slug: string }> }) {
  const params = await props.params;
  const opened = await openGallery(req, params.slug);
  if ("error" in opened && opened.error) return opened.error;
  const { collection, access } = opened as Exclude<typeof opened, { error: NextResponse }>;
  const sets = visibleSets(collection.sets, access);
  const sp = req.nextUrl.searchParams;
  const setId = sp.get("setId") || "";
  if (setId && !sets.some((s) => s.id === setId)) return NextResponse.json({ error: "Set not found" }, { status: 404 });
  const limit = pageLimit(sp.get("limit"));
  const cursor = sp.get("cursor") || "";
  const where = {
    collectionId: collection.id,
    deletedAt: null,
    isPrivate: false,
    setId: setId ? setId : { in: sets.map((s) => s.id) },
    OR: [{ hiddenByClient: "" }, ...(access.email ? [{ hiddenByClient: access.email }] : [])],
  };
  if (cursor) {
    const at = await db.photo.findFirst({ where: { ...where, id: cursor }, select: { id: true } });
    if (!at) return NextResponse.json({ error: "That cursor is not valid any more. Start again without it." }, { status: 400 });
  }
  const rows = await db.photo.findMany({
    where,
    orderBy: [{ setId: "asc" }, { order: "asc" }, { id: "asc" }],
    take: limit + 1,
    ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
    select: { id: true, setId: true, filename: true, mediaType: true, width: true, height: true, durationSec: true, embedUrl: true, posterUrl: true },
  });
  const page = rows.slice(0, limit);
  return NextResponse.json(
    {
      gallery: {
        name: collection.name,
        slug: collection.slug,
        studio: collection.user.businessName || collection.user.name,
        eventDate: collection.eventDate ? collection.eventDate.toISOString().slice(0, 10) : null,
        expiresAt: collection.expiresAt ? collection.expiresAt.toISOString() : null,
        favoritesEnabled: collection.favoritesEnabled,
        downloadEnabled: collection.downloadEnabled,
        signedInAs: access.email || null,
      },
      sets: sets.map((s) => ({ id: s.id, name: s.name, description: s.description })),
      photos: page.map((p) => {
        const film = p.mediaType === "VIDEO";
        const embed = p.mediaType === "EMBED";
        return {
          id: p.id,
          setId: p.setId,
          filename: collection.showFilenames === false ? null : p.filename,
          mediaType: p.mediaType,
          width: p.width,
          height: p.height,
          durationSec: p.durationSec,
          thumbUrl: film || embed ? p.posterUrl || null : `/api/preview/${p.id}?w=640`,
          previewUrl: film || embed ? p.posterUrl || null : `/api/preview/${p.id}?w=2048`,
          embedUrl: embed ? p.embedUrl : null,
        };
      }),
      nextCursor: rows.length > limit ? page[page.length - 1].id : null,
    },
    { headers: { "Cache-Control": "private, no-store" } }
  );
}
