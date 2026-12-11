import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { tokenUnauthorized, userFromBearer } from "@/lib/api-token";
import { apiError, cleanName, readJson } from "@/lib/api-v1";
import { hardDeletePhoto } from "@/lib/photo-trash";

export const runtime = "nodejs";

async function owned(req: NextRequest, id: string) {
  const user = await userFromBearer(req);
  if (!user) return { user: null, set: null };
  const set = await db.photoSet.findFirst({ where: { id, collection: { userId: user.id, deletedAt: null } } });
  return { user, set };
}

// PATCH { name } renames a set.
export async function PATCH(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const { user, set } = await owned(req, params.id);
  if (!user) return tokenUnauthorized();
  if (!set) return apiError("Set not found", 404);
  const name = cleanName((await readJson(req)).name);
  if (!name) return apiError("The name cannot be empty.", 400);
  const next = await db.photoSet.update({ where: { id: set.id }, data: { name } });
  return NextResponse.json({ id: next.id, name: next.name, order: next.order });
}

// DELETE removes a set. An empty set goes straight away. A set that still has
// photos needs ?photos=delete, because those photos are removed for good.
// The last set of a collection cannot be removed.
export async function DELETE(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const { user, set } = await owned(req, params.id);
  if (!user) return tokenUnauthorized();
  if (!set) return apiError("Set not found", 404);
  const siblings = await db.photoSet.count({ where: { collectionId: set.collectionId } });
  if (siblings <= 1) return apiError("A collection needs at least one set. Delete the collection instead, or add another set first.", 409);
  const photos = await db.photo.findMany({ where: { setId: set.id }, select: { id: true, url: true, posterUrl: true, isExternal: true } });
  if (photos.length > 0 && req.nextUrl.searchParams.get("photos") !== "delete") {
    return apiError(`This set still has ${photos.length} photo${photos.length === 1 ? "" : "s"}. Add ?photos=delete to remove the set and its photos for good.`, 409, {
      needsConfirm: true,
      photoCount: photos.length,
    });
  }
  for (const p of photos) await hardDeletePhoto(p);
  await db.collection.updateMany({ where: { id: set.collectionId, coverPhotoId: { in: photos.map((p) => p.id) } }, data: { coverPhotoId: null } });
  await db.photoSet.delete({ where: { id: set.id } });
  return NextResponse.json({ ok: true, deleted: set.id, photosDeleted: photos.length });
}
