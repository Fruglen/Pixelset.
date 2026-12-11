import { NextRequest, NextResponse } from "next/server";
import path from "path";
import { randomBytes } from "crypto";
import { db } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth";
import { copyStored, isStoredUrl } from "@/lib/storage";
import { slugify, generatePin } from "@/lib/utils";
import { hashSecret } from "@/lib/gallery-secrets";
import { sealForOwner } from "@/lib/secret-vault";
import { storageRefusal, storageUsage } from "@/lib/storage-meter";
import { logActivity } from "@/lib/activity";

export const runtime = "nodejs";

// Gallery build 2026-12-11 (G65): turn a client's favorite list into a new set
// in the same collection, or into a brand new collection.
// Body: { to: "set" | "collection", name?: string }
export async function POST(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const list = await db.favoriteList.findUnique({
    where: { id: params.id },
    include: { collection: true, favorites: { include: { photo: true }, orderBy: { createdAt: "asc" } } },
  });
  if (!list || list.collection.userId !== user.id) return NextResponse.json({ error: "List not found" }, { status: 404 });
  const photos = list.favorites.map((f) => f.photo).filter((p) => !p.deletedAt);
  if (photos.length === 0) return NextResponse.json({ error: "This list is empty, there is nothing to copy" }, { status: 400 });
  const body = await req.json().catch(() => ({}));
  const to = body.to === "collection" ? "collection" : "set";
  const name = (typeof body.name === "string" && body.name.trim() ? body.name.trim() : `${list.name}${list.clientName ? ` (${list.clientName})` : ""}`).slice(0, 80);

  // Copies of stored files use storage: check there is room first.
  const bytes = photos.reduce((n, p) => n + (p.isExternal ? 0 : p.storageKb * 1024), 0);
  const refusal = storageRefusal({ name, size: bytes, mediaType: "IMAGE", usage: await storageUsage(user.id) });
  if (refusal) return NextResponse.json({ error: refusal }, { status: 413 });

  let targetCollectionId = list.collectionId;
  let targetSetId = "";
  if (to === "collection") {
    const base = slugify(name) || "favorites";
    let slug = base;
    let i = 1;
    while (await db.collection.findUnique({ where: { slug } })) slug = `${base}-${++i}`;
    const pin = generatePin();
    const created = await db.collection.create({
      data: {
        userId: user.id,
        name,
        slug,
        eventDate: list.collection.eventDate,
        folderId: list.collection.folderId,
        contactId: list.collection.contactId,
        palette: list.collection.palette,
        fontPairing: list.collection.fontPairing,
        gridStyle: list.collection.gridStyle,
        downloadPin: await hashSecret(pin),
        downloadPinEnc: sealForOwner(pin),
        pinEnabled: true,
        sets: { create: [{ name: "Favorites", order: 0 }] },
      },
      include: { sets: true },
    });
    targetCollectionId = created.id;
    targetSetId = created.sets[0].id;
  } else {
    const max = await db.photoSet.aggregate({ where: { collectionId: list.collectionId }, _max: { order: true } });
    const set = await db.photoSet.create({ data: { collectionId: list.collectionId, name, order: (max._max.order ?? -1) + 1 } });
    targetSetId = set.id;
  }

  let order = 0;
  let copied = 0;
  for (const p of photos) {
    let url = p.url;
    let posterUrl = p.posterUrl;
    if (!p.isExternal && isStoredUrl(p.url)) {
      const fname = `${randomBytes(6).toString("hex")}-${path.basename(p.url).replace(/^[0-9a-f]{12}-/, "")}`;
      const c = await copyStored(p.url, `uploads/${targetCollectionId}/${fname}`);
      if (!c) continue;
      url = c;
      if (p.posterUrl && isStoredUrl(p.posterUrl)) {
        const cp = await copyStored(p.posterUrl, `uploads/${targetCollectionId}/${randomBytes(6).toString("hex")}-poster.jpg`);
        if (cp) posterUrl = cp;
      }
    }
    await db.photo.create({
      data: {
        collectionId: targetCollectionId,
        setId: targetSetId,
        filename: p.filename,
        url,
        isExternal: p.isExternal,
        width: p.width,
        height: p.height,
        mediaType: p.mediaType,
        durationSec: p.durationSec,
        posterUrl,
        fileSize: p.fileSize,
        storageKb: p.isExternal ? 0 : p.storageKb,
        capturedAt: p.capturedAt,
        embedUrl: p.embedUrl,
        filmType: p.filmType,
        order: order++,
      },
    });
    copied++;
  }
  await logActivity(list.collectionId, "LIST_COPIED", `Favorite list “${list.name}” copied to a new ${to} “${name}” (${copied} photos)`, list.clientEmail);
  return NextResponse.json({ ok: true, to, name, count: copied, collectionId: targetCollectionId, setId: targetSetId });
}
