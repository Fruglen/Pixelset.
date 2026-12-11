import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { openGallery, visibleSets } from "@/lib/api-v1-gallery";
import { ownsFavoriteList } from "@/lib/gallery-auth";

export const dynamic = "force-dynamic";

// GET the favorite lists this visitor may read.
// - Their own lists: the visitor identified with their email in this session
//   (POST /api/gallery/{slug}/unlock, mode "identify") and owns the list under
//   the same rule the web gallery uses. A typed email alone is not enough.
// - A shared list: ?share=<token> from a list the client chose to share.
export async function GET(req: NextRequest, props: { params: Promise<{ slug: string }> }) {
  const params = await props.params;
  const opened = await openGallery(req, params.slug);
  if ("error" in opened && opened.error) return opened.error;
  const { collection, access } = opened as Exclude<typeof opened, { error: NextResponse }>;
  if (!collection.favoritesEnabled) return NextResponse.json({ error: "Favorites are turned off for this gallery" }, { status: 403 });

  const share = req.nextUrl.searchParams.get("share") || "";
  const openSetIds = new Set(visibleSets(collection.sets, access).map((s) => s.id));
  const include = {
    favorites: {
      orderBy: { createdAt: "asc" as const },
      include: { photo: { select: { id: true, setId: true, filename: true, mediaType: true, isPrivate: true, deletedAt: true, hiddenByClient: true } } },
    },
  };
  let lists;
  if (share) {
    if (!/^[A-Za-z0-9_-]{8,40}$/.test(share)) return NextResponse.json({ error: "List not found" }, { status: 404 });
    const list = await db.favoriteList.findFirst({ where: { shareToken: share, collectionId: collection.id, isPreset: false }, include });
    if (!list) return NextResponse.json({ error: "List not found" }, { status: 404 });
    lists = [list];
  } else {
    if (!access.email) return NextResponse.json({ error: "Identify yourself with your email first", reason: "email" }, { status: 401 });
    const mine = await db.favoriteList.findMany({ where: { collectionId: collection.id, clientEmail: access.email, isPreset: false }, orderBy: { createdAt: "asc" }, include });
    lists = mine.filter((l) => ownsFavoriteList(l, access));
    if (mine.length > 0 && lists.length === 0) {
      return NextResponse.json({ error: "Confirm your email to open these favorites", reason: "verify" }, { status: 403 });
    }
  }
  return NextResponse.json(
    {
      lists: lists.map((l) => ({
        id: l.id,
        name: l.name,
        instructions: l.instructions,
        selectionLimit: l.selectionLimit,
        submittedAt: l.submittedAt ? l.submittedAt.toISOString() : null,
        shared: !!share,
        photos: l.favorites
          .filter((f) => !f.photo.deletedAt && !f.photo.isPrivate && openSetIds.has(f.photo.setId) && (!f.photo.hiddenByClient || f.photo.hiddenByClient === access.email))
          .map((f) => ({
            id: f.photo.id,
            filename: collection.showFilenames === false ? null : f.photo.filename,
            note: share ? "" : f.note,
            thumbUrl: f.photo.mediaType === "VIDEO" || f.photo.mediaType === "EMBED" ? null : `/api/preview/${f.photo.id}?w=640`,
          })),
      })),
    },
    { headers: { "Cache-Control": "private, no-store" } }
  );
}
