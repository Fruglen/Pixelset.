import { db } from "@/lib/db";
import { requirePageUser } from "@/lib/auth";
import CollectionsClient from "./collections-client";
import { processExpiryReminders } from "@/lib/expiry-reminders";
import { processSalesEmails } from "@/lib/sales-emails";
import { loadGalleryDefaults } from "@/lib/gallery-prefs-server";

export const dynamic = "force-dynamic";

// GLE-201: Collections page in the new gallery shell.
// Empty state: "Your first gallery is three steps away"
// List state: filter bar + cards

export default async function CollectionsPage() {
  const user = (await requirePageUser());
  // Phase 5B: due expiry reminder emails go out lazily when the dashboard loads.
  await processExpiryReminders(user.id).catch(() => []);
  await processSalesEmails(user.id).catch(() => []);
  const [collections, folders, presets, favoriteLists, defaults] = await Promise.all([
    db.collection.findMany({
      where: {
        userId: user.id,
        deletedAt: null, // GLE-203: exclude soft-deleted collections
      },
      orderBy: { createdAt: "desc" },
      include: {
        _count: { select: { photos: { where: { deletedAt: null } }, downloadLogs: true, comments: true } },
        photos: { where: { deletedAt: null }, take: 1, orderBy: { order: "asc" } },
        contact: { select: { name: true, email: true } },
      },
    }),
    db.folder.findMany({ where: { userId: user.id }, orderBy: { name: "asc" } }),
    db.preset.findMany({ where: { userId: user.id }, orderBy: { name: "asc" } }),
    // Run 3 wave C: favorites per collection for the card counts row.
    db.favoriteList.findMany({
      where: { collection: { userId: user.id, deletedAt: null } },
      select: { collectionId: true, _count: { select: { favorites: true } } },
    }),
    loadGalleryDefaults(user),
  ]);
  const favoritesBy = new Map<string, number>();
  for (const l of favoriteLists) favoritesBy.set(l.collectionId, (favoritesBy.get(l.collectionId) ?? 0) + l._count.favorites);

  const items = collections.map((c) => ({
    id: c.id,
    name: c.name,
    slug: c.slug,
    status: c.status,
    folderId: c.folderId,
    starred: c.starred,
    eventDate: c.eventDate ? c.eventDate.toISOString() : null,
    expiresAt: c.expiresAt ? c.expiresAt.toISOString() : null,
    photoCount: c._count.photos,
    downloadCount: c._count.downloadLogs,
    favoriteCount: favoritesBy.get(c.id) ?? 0,
    commentCount: c._count.comments,
    createdAt: c.createdAt.toISOString(),
    updatedAt: c.updatedAt.toISOString(),
    // Mobile fix 2026-12-10: card covers load the 1024px preview rendition,
    // not the full original (originals made this page crawl on phones).
    cover: c.photos[0]
      ? c.photos[0].mediaType === "IMAGE" && !c.photos[0].isExternal && !/\.gif$/i.test(c.photos[0].url)
        ? `/api/preview/${c.photos[0].id}?w=1024`
        : c.photos[0].mediaType !== "IMAGE" && c.photos[0].posterUrl
          ? c.photos[0].posterUrl
          : c.photos[0].url
      : "",
    tags: c.tags.split(",").filter(Boolean),
    clientEmail: c.contact?.email ?? "",
    clientName: c.contact?.name ?? "",
  }));

  return (
    <CollectionsClient
      defaultPresetId={user.galleryDefaultPresetId}
      initialSort={defaults.collectionSort}
      collections={items}
      folders={folders.map((f) => ({ id: f.id, name: f.name, slug: f.slug, isPublic: f.isPublic }))}
      presets={presets.map((p) => ({ id: p.id, name: p.name }))}
    />
  );
}
