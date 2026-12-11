import { notFound } from "next/navigation";
import { db } from "@/lib/db";
import { requirePageUser } from "@/lib/auth";
import PhotosClient from "./photos-client";
import { resendConnected } from "@/lib/mailer";

export const dynamic = "force-dynamic";

export default async function PhotosTab(props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const user = (await requirePageUser());
  const collection = await db.collection.findFirst({
    where: { id: params.id, userId: user.id },
    include: {
      sets: { orderBy: { order: "asc" }, include: { photos: { where: { deletedAt: null }, orderBy: { order: "asc" } } } },
      quickShares: { orderBy: { createdAt: "desc" } },
      invites: { orderBy: { createdAt: "desc" }, take: 5 },
    },
  });
  if (!collection) notFound();
  // Final pass: lazily deliver scheduled gallery invites whose time has come
  // (same lazy pattern as the studio reminders).
  const { processScheduledInvites } = await import("@/lib/invites");
  processScheduledInvites(user.id).catch(() => {});
  // Destinations for bulk copy: every collection of this photographer with its sets.
  const targets = await db.collection.findMany({
    where: { userId: user.id },
    orderBy: { createdAt: "desc" },
    select: { id: true, name: true, sets: { orderBy: { order: "asc" }, select: { id: true, name: true } } },
  });
  targets.sort((a, b) => (a.id === collection.id ? -1 : b.id === collection.id ? 1 : 0));
  // GLE-146: client notes on videos, shown in the video details panel.
  const videoNotes = await db.comment.findMany({
    where: { collectionId: collection.id, photo: { mediaType: "VIDEO" } },
    orderBy: { createdAt: "asc" },
    select: { id: true, photoId: true, authorName: true, authorEmail: true, body: true, timecodeSec: true, createdAt: true },
  });
  const notesByPhoto = new Map<string, typeof videoNotes>();
  for (const n of videoNotes) notesByPhoto.set(n.photoId, [...(notesByPhoto.get(n.photoId) ?? []), n]);

  return (
    <PhotosClient
      collection={{
        id: collection.id,
        slug: collection.slug,
        coverPhotoId: collection.coverPhotoId,
        status: collection.status,
      }}
      sets={collection.sets.map((s) => ({
        id: s.id,
        name: s.name,
        clientExclusive: s.clientExclusive,
        clientEmail: s.clientEmail,
        description: s.description,
        downloadEnabled: s.downloadEnabled,
        externalSource: s.externalSource,
        externalSyncedAt: s.externalSyncedAt ? s.externalSyncedAt.toISOString() : "",
        photos: s.photos.map((p) => ({
          id: p.id,
          url: p.url,
          filename: p.filename,
          isPrivate: p.isPrivate,
          isExternal: p.isExternal,
          mediaType: p.mediaType,
          posterUrl: p.posterUrl || (p.mediaType === "RAW" ? `/api/preview/${p.id}?w=640` : p.posterUrl),
          durationSec: p.durationSec,
          fileSize: p.fileSize,
          starred: p.starred,
          watermarkMode: p.watermarkMode,
          filmType: p.filmType,
          downloadDisabled: p.downloadDisabled,
          hiddenByClient: p.hiddenByClient,
          notes: (notesByPhoto.get(p.id) ?? []).map((n) => ({
            id: n.id,
            authorName: n.authorName,
            authorEmail: n.authorEmail,
            body: n.body,
            timecodeSec: n.timecodeSec,
            createdAt: n.createdAt.toISOString(),
          })),
        })),
      }))}
      quickShares={collection.quickShares.map((q) => ({
        id: q.id,
        token: q.token,
        count: q.photoIds ? q.photoIds.split(",").filter(Boolean).length : 0,
      }))}
      invites={collection.invites.map((i) => ({
        id: i.id,
        email: i.email,
        createdAt: i.createdAt.toISOString(),
        status: i.status,
        deliveryNote: i.deliveryNote,
      }))}
      targets={targets}
      mailConnected={resendConnected()}
    />
  );
}
