import { db } from "./db";
import { deleteStored, isStoredUrl } from "./storage";

// GLE-213: Trash > Photos. Deleting a photo sets deletedAt; it stays
// restorable for 30 days, then is removed for good (files included).
export const TRASH_DAYS = 30;

type PhotoFiles = { id: string; url: string; posterUrl: string; isExternal: boolean };

/** Permanently remove a photo row and its stored files. */
export async function hardDeletePhoto(p: PhotoFiles) {
  await db.photo.delete({ where: { id: p.id } });
  if (!p.isExternal && isStoredUrl(p.url)) await deleteStored(p.url);
  if (p.posterUrl && isStoredUrl(p.posterUrl)) await deleteStored(p.posterUrl);
}

/** Soft-delete photos into Trash and clear any cover reference to them. */
export async function trashPhotos(collectionId: string, ids: string[]) {
  if (ids.length === 0) return;
  await db.photo.updateMany({ where: { id: { in: ids }, collectionId }, data: { deletedAt: new Date() } });
  await db.collection.updateMany({ where: { id: collectionId, coverPhotoId: { in: ids } }, data: { coverPhotoId: null } });
}

/** Remove this account's photos that have sat in Trash past the window. */
export async function purgeExpiredPhotoTrash(userId: string) {
  const cutoff = new Date(Date.now() - TRASH_DAYS * 24 * 60 * 60 * 1000);
  const expired = await db.photo.findMany({
    where: { collection: { userId }, deletedAt: { lt: cutoff } },
    select: { id: true, url: true, posterUrl: true, isExternal: true },
    take: 200,
  });
  for (const p of expired) await hardDeletePhoto(p);
}
