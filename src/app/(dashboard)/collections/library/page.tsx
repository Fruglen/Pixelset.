import { db } from "@/lib/db";
import { requirePageUser } from "@/lib/auth";
import LibraryClient from "./library-client";
import { loadGalleryDefaults } from "@/lib/gallery-prefs-server";

export const dynamic = "force-dynamic";

// GLE-202 / GLE-213: Library — every live photo across the account's collections.
export default async function LibraryPage() {
  const user = (await requirePageUser());

  const [photos, latest, defaults] = await Promise.all([
    db.photo.findMany({
      where: { collection: { userId: user.id, deletedAt: null } },
      orderBy: { createdAt: "desc" },
      take: 500,
      include: {
        collection: { select: { id: true, name: true, updatedAt: true } },
        _count: { select: { favorites: true, comments: true } },
      },
    }),
    db.collection.findFirst({ where: { userId: user.id, deletedAt: null }, orderBy: { updatedAt: "desc" }, select: { id: true } }),
    loadGalleryDefaults(user),
  ]);

  const items = photos.map((p) => ({
    id: p.id,
    url: p.posterUrl || p.url,
    filename: p.filename,
    collectionId: p.collection.id,
    collectionName: p.collection.name,
    createdAt: p.createdAt.toISOString(),
    modifiedAt: p.collection.updatedAt.toISOString(),
    favorites: p._count.favorites,
    comments: p._count.comments,
  }));

  // "+ Upload Photos" opens the existing upload flow: the most recently
  // modified collection's Photos tab, or creating a collection when none exist.
  const uploadHref = latest ? `/collections/${latest.id}` : "/collections?new=1";
  return <LibraryClient photos={items} uploadHref={uploadHref} initialSort={defaults.photoSort} />;
}
