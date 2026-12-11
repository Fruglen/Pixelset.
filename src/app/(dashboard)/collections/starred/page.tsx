import { db } from "@/lib/db";
import { requirePageUser } from "@/lib/auth";
import StarredClient from "./starred-client";

export const dynamic = "force-dynamic";

// GLE-203 / GLE-213: Starred — tabs Collections / Photos (?tab=photos).
export default async function StarredPage(props: { searchParams: Promise<{ tab?: string }> }) {
  const searchParams = await props.searchParams;
  const user = (await requirePageUser());
  const tab = searchParams.tab === "photos" ? "photos" : "collections";

  const [collections, photos] = await Promise.all([
    db.collection.findMany({
      where: { userId: user.id, starred: true, deletedAt: null },
      orderBy: { updatedAt: "desc" },
      include: {
        _count: { select: { photos: { where: { deletedAt: null } } } },
        photos: { where: { deletedAt: null }, take: 1, orderBy: { order: "asc" } },
      },
    }),
    db.photo.findMany({
      where: { starred: true, collection: { userId: user.id, deletedAt: null } },
      orderBy: { createdAt: "desc" },
      take: 500,
      select: { id: true, url: true, posterUrl: true, filename: true, collection: { select: { id: true, name: true } } },
    }),
  ]);

  return (
    <StarredClient
      tab={tab}
      collections={collections.map((c) => ({
        id: c.id,
        name: c.name,
        slug: c.slug,
        status: c.status,
        starred: c.starred,
        eventDate: c.eventDate ? c.eventDate.toISOString() : null,
        photoCount: c._count.photos,
        cover: c.photos[0]?.posterUrl || c.photos[0]?.url || "",
      }))}
      photos={photos.map((p) => ({ id: p.id, url: p.posterUrl || p.url, filename: p.filename, collectionId: p.collection.id, collectionName: p.collection.name }))}
    />
  );
}
