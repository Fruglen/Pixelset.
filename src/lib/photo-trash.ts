import { rm } from "fs/promises";
import path from "path";
import { db } from "./db";
import { deletePrefix, deleteStored, isStoredUrl, storedUrlFor } from "./storage";
import { RENDITION_HEIGHTS } from "./video-stream";

// GLE-213: Trash > Photos. Deleting a photo sets deletedAt; it stays
// restorable for 30 days, then is removed for good (files included).
export const TRASH_DAYS = 30;

type PhotoFiles = { id: string; url: string; posterUrl: string; isExternal: boolean; collectionId?: string; mediaType?: string };

/** Permanently remove a photo row and its stored files. */
export async function hardDeletePhoto(p: PhotoFiles) {
  await db.photo.delete({ where: { id: p.id } });
  if (!p.isExternal && isStoredUrl(p.url)) await deleteStored(p.url);
  if (p.posterUrl && isStoredUrl(p.posterUrl)) await deleteStored(p.posterUrl);
  // G11/G12: the film's 1080p/720p copies
  if (p.collectionId && p.mediaType === "VIDEO") {
    for (const h of RENDITION_HEIGHTS) {
      const key = `renditions/${p.collectionId}/${p.id}-${h}p.mp4`;
      await rm(path.join(process.cwd(), ".media-private", key), { force: true }).catch(() => undefined);
      await deleteStored(storedUrlFor(key)).catch(() => undefined);
    }
  }
  // Mobile fix 2026-12-10: durable preview renditions live under
  // renditions/<photoId>/ in object storage; remove them with the photo.
  await deletePrefix(`renditions/${p.id}/`).catch(() => undefined);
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
    select: { id: true, url: true, posterUrl: true, isExternal: true, collectionId: true, mediaType: true },
    take: 200,
  });
  for (const p of expired) await hardDeletePhoto(p);
}

/** Permanently remove a collection row and its uploaded files. This is the
 *  same delete-forever path the Trash "Delete" button uses via
 *  DELETE /api/collections/[id]. */
export async function hardDeleteCollection(collection: { id: string }) {
  // Photo rows cascade with the collection; collect their ids first so the
  // durable renditions (renditions/<photoId>/) can be removed as well.
  const photoIds = (await db.photo.findMany({ where: { collectionId: collection.id }, select: { id: true } })).map((p) => p.id);
  await db.collection.delete({ where: { id: collection.id } });
  // Remove uploaded files for this collection (local disk and B2)
  try {
    await rm(path.join(process.cwd(), "public", "uploads", collection.id), {
      recursive: true,
      force: true,
    });
  } catch {}
  await deletePrefix(`uploads/${collection.id}/`).catch(() => undefined);
  // G11/G12: film copies live under renditions/<collection>/
  try {
    await rm(path.join(process.cwd(), ".media-private", "renditions", collection.id), { recursive: true, force: true });
  } catch {}
  await deletePrefix(`renditions/${collection.id}/`).catch(() => undefined);
  for (const id of photoIds) await deletePrefix(`renditions/${id}/`).catch(() => undefined);
}

/** GLE-226: Remove this account's collections that have sat in Trash past
 *  the window, with their photos/files, like photos already are. */
export async function purgeExpiredCollectionTrash(userId: string) {
  const cutoff = new Date(Date.now() - TRASH_DAYS * 24 * 60 * 60 * 1000);
  const expired = await db.collection.findMany({
    where: { userId, deletedAt: { lt: cutoff } },
    select: { id: true },
    take: 200,
  });
  for (const c of expired) await hardDeleteCollection(c);
}
