import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth";
import { permissionError } from "@/lib/team";
import { hardDeletePhoto, trashPhotos } from "@/lib/photo-trash";
import { isFilmTypeValue } from "@/lib/film-types";

async function ownedPhoto(id: string) {
  const user = await getCurrentUser();
  if (!user) return null;
  return db.photo.findFirst({ where: { id, collection: { userId: user.id } } });
}

export async function PATCH(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const photo = await ownedPhoto(params.id);
  if (!photo) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const body = await req.json();
  const data: Record<string, unknown> = {};
  if (typeof body.isPrivate === "boolean") data.isPrivate = body.isPrivate;
  // G32: the photographer can show a client-hidden photo to guests again.
  if (body.unhide === true) {
    data.hiddenByClient = "";
    data.hiddenAt = null;
  }
  if (typeof body.order === "number") data.order = body.order;
  // Phase 5B quick actions
  if (typeof body.starred === "boolean") data.starred = body.starred;
  if (typeof body.watermarkMode === "string" && ["on", "off", "inherit"].includes(body.watermarkMode)) data.watermarkMode = body.watermarkMode;
  // GLE-143: film-type label, videos only
  if (body.filmType !== undefined) {
    if (!isFilmTypeValue(body.filmType)) return NextResponse.json({ error: "Unknown film type" }, { status: 400 });
    if (body.filmType && photo.mediaType !== "VIDEO") {
      return NextResponse.json({ error: "Film types apply to videos only" }, { status: 400 });
    }
    data.filmType = body.filmType;
  }
  // GLE-175: per-film download switch (videos only)
  if (typeof body.downloadDisabled === "boolean") {
    if (photo.mediaType !== "VIDEO") {
      return NextResponse.json({ error: "Per-file download disable applies to videos only" }, { status: 400 });
    }
    data.downloadDisabled = body.downloadDisabled;
  }
  if (typeof body.filename === "string" && body.filename.trim()) {
    const ext = photo.filename.match(/\.[a-z0-9]+$/i)?.[0] ?? "";
    let next = body.filename.trim().replace(/[^a-zA-Z0-9._ -]+/g, "_").slice(0, 120);
    if (ext && !next.toLowerCase().endsWith(ext.toLowerCase())) next += ext;
    data.filename = next;
  }
  if (typeof body.setId === "string" && body.setId !== photo.setId) {
    const set = await db.photoSet.findFirst({
      where: { id: body.setId, collectionId: photo.collectionId },
    });
    if (!set) return NextResponse.json({ error: "Set not found" }, { status: 404 });
    data.setId = set.id;
  }
  await db.photo.update({ where: { id: photo.id }, data });
  return NextResponse.json({ ok: true });
}

// GLE-213: DELETE moves the photo to Trash; ?forever=1 removes it for good
// (used by Trash > Photos > Delete forever, also works on trashed photos).
export async function DELETE(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const photo = await db.photo.findFirst({ where: { id: params.id, collection: { userId: user.id }, deletedAt: undefined } });
  if (!photo) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const denied = await permissionError("delete");
  if (denied) return NextResponse.json({ error: denied }, { status: 403 });
  if (req.nextUrl.searchParams.get("forever") === "1") {
    await hardDeletePhoto(photo);
    await db.collection.updateMany({ where: { id: photo.collectionId, coverPhotoId: photo.id }, data: { coverPhotoId: null } });
    return NextResponse.json({ ok: true });
  }
  await trashPhotos(photo.collectionId, [photo.id]);
  return NextResponse.json({ ok: true, trashed: true });
}
