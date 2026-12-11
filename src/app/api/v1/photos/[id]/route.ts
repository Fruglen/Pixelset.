import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { tokenUnauthorized, userFromBearer } from "@/lib/api-token";
import { apiError, ownerPhoto, readJson, renameKeepingExtension } from "@/lib/api-v1";
import { hardDeletePhoto, trashPhotos } from "@/lib/photo-trash";

export const runtime = "nodejs";

async function owned(req: NextRequest, id: string, includeTrashed = false) {
  const user = await userFromBearer(req);
  if (!user) return { user: null, photo: null };
  const photo = await db.photo.findFirst({
    where: { id, collection: { userId: user.id, deletedAt: null }, ...(includeTrashed ? {} : { deletedAt: null }) },
  });
  return { user, photo };
}

export async function GET(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const { user, photo } = await owned(req, params.id);
  if (!user) return tokenUnauthorized();
  if (!photo) return apiError("Photo not found", 404);
  return NextResponse.json({ ...ownerPhoto(photo), collectionId: photo.collectionId });
}

// PATCH { filename?, setId?, isPrivate?, starred? }
// filename: rename sync. The file type stays what it is, so "new-name" and
// "new-name.tif" both keep the photo's real extension.
// setId: move the photo to another set of the same collection.
export async function PATCH(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const { user, photo } = await owned(req, params.id);
  if (!user) return tokenUnauthorized();
  if (!photo) return apiError("Photo not found", 404);
  const body = await readJson(req);
  const data: { filename?: string; setId?: string; order?: number; isPrivate?: boolean; starred?: boolean } = {};
  if (body.filename !== undefined) {
    const next = renameKeepingExtension(photo.filename, body.filename);
    if (!next) return apiError("That file name cannot be used.", 400);
    data.filename = next;
  }
  if (typeof body.setId === "string" && body.setId !== photo.setId) {
    const set = await db.photoSet.findFirst({ where: { id: body.setId, collectionId: photo.collectionId }, select: { id: true } });
    if (!set) return apiError("Set not found in this collection", 404);
    const max = await db.photo.aggregate({ where: { setId: set.id }, _max: { order: true } });
    data.setId = set.id;
    data.order = (max._max.order ?? -1) + 1;
  }
  if (typeof body.isPrivate === "boolean") data.isPrivate = body.isPrivate;
  if (typeof body.starred === "boolean") data.starred = body.starred;
  if (Object.keys(data).length === 0) return apiError("Nothing to change. Send filename, setId, isPrivate or starred.", 400);
  const next = await db.photo.update({ where: { id: photo.id }, data });
  return NextResponse.json({ ...ownerPhoto(next), collectionId: next.collectionId });
}

// DELETE moves the photo to Trash, where it can be restored for 30 days.
// ?forever=1 removes it and its file straight away.
export async function DELETE(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const forever = req.nextUrl.searchParams.get("forever") === "1";
  const { user, photo } = await owned(req, params.id, forever);
  if (!user) return tokenUnauthorized();
  if (!photo) return apiError("Photo not found", 404);
  if (forever) {
    await hardDeletePhoto(photo);
    await db.collection.updateMany({ where: { id: photo.collectionId, coverPhotoId: photo.id }, data: { coverPhotoId: null } });
    return NextResponse.json({ ok: true, deleted: photo.id, trashed: false });
  }
  await trashPhotos(photo.collectionId, [photo.id]);
  return NextResponse.json({ ok: true, deleted: photo.id, trashed: true });
}
