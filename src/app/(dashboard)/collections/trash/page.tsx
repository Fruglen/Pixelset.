import { db } from "@/lib/db";
import { requirePageUser } from "@/lib/auth";
import { purgeExpiredCollectionTrash, purgeExpiredPhotoTrash } from "@/lib/photo-trash";
import TrashClient from "./trash-client";

export const dynamic = "force-dynamic";

// GLE-203 / GLE-213: Trash — tabs Collections / Photos (?tab=photos).
export default async function TrashPage(props: { searchParams: Promise<{ tab?: string }> }) {
  const searchParams = await props.searchParams;
  const user = (await requirePageUser());
  const tab = searchParams.tab === "photos" ? "photos" : "collections";
  await purgeExpiredPhotoTrash(user.id);
  await purgeExpiredCollectionTrash(user.id);

  const [collections, photos] = await Promise.all([
    db.collection.findMany({
      where: { userId: user.id, deletedAt: { not: null } },
      orderBy: { deletedAt: "desc" },
      include: {
        _count: { select: { photos: { where: { deletedAt: null } } } },
        photos: { where: { deletedAt: null }, take: 1, orderBy: { order: "asc" } },
      },
    }),
    db.photo.findMany({
      where: { deletedAt: { not: null }, collection: { userId: user.id } },
      orderBy: { deletedAt: "desc" },
      take: 500,
      select: { id: true, url: true, posterUrl: true, filename: true, deletedAt: true, collection: { select: { name: true } } },
    }),
  ]);

  return (
    <TrashClient
      tab={tab}
      collections={collections.map((c) => ({
        id: c.id,
        name: c.name,
        slug: c.slug,
        photoCount: c._count.photos,
        cover: c.photos[0]?.posterUrl || c.photos[0]?.url || "",
        deletedAt: c.deletedAt!.toISOString(),
      }))}
      photos={photos.map((p) => ({
        id: p.id,
        url: p.posterUrl || p.url,
        filename: p.filename,
        collectionName: p.collection.name,
        deletedAt: p.deletedAt!.toISOString(),
      }))}
    />
  );
}
