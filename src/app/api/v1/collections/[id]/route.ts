import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { tokenUnauthorized, userFromBearer } from "@/lib/api-token";
import { apiError, cleanName, readJson } from "@/lib/api-v1";
import { hardDeleteCollection } from "@/lib/photo-trash";

export const runtime = "nodejs";

async function owned(req: NextRequest, id: string) {
  const user = await userFromBearer(req);
  if (!user) return { user: null, collection: null };
  const collection = await db.collection.findFirst({ where: { id, userId: user.id, deletedAt: null } });
  return { user, collection };
}

// GET one collection with its sets and a photo count per set.
export async function GET(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const { user, collection } = await owned(req, params.id);
  if (!user) return tokenUnauthorized();
  if (!collection) return apiError("Collection not found", 404);
  const sets = await db.photoSet.findMany({
    where: { collectionId: collection.id },
    orderBy: { order: "asc" },
    select: { id: true, name: true, order: true, _count: { select: { photos: { where: { deletedAt: null } } } } },
  });
  return NextResponse.json({
    id: collection.id,
    name: collection.name,
    slug: collection.slug,
    status: collection.status,
    eventDate: collection.eventDate ? collection.eventDate.toISOString().slice(0, 10) : null,
    galleryUrl: `/g/${collection.slug}`,
    sets: sets.map((s) => ({ id: s.id, name: s.name, order: s.order, photoCount: s._count.photos })),
  });
}

// PATCH { name?, eventDate? } renames the collection. The gallery link does not change.
export async function PATCH(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const { user, collection } = await owned(req, params.id);
  if (!user) return tokenUnauthorized();
  if (!collection) return apiError("Collection not found", 404);
  const body = await readJson(req);
  const data: { name?: string; eventDate?: Date | null } = {};
  if (body.name !== undefined) {
    const name = cleanName(body.name);
    if (!name) return apiError("The name cannot be empty.", 400);
    data.name = name;
  }
  if (body.eventDate !== undefined) {
    if (body.eventDate === null || body.eventDate === "") data.eventDate = null;
    else if (typeof body.eventDate === "string" && /^\d{4}-\d{2}-\d{2}$/.test(body.eventDate)) data.eventDate = new Date(`${body.eventDate}T12:00:00`);
    else return apiError("eventDate must look like 2026-12-31.", 400);
  }
  if (Object.keys(data).length === 0) return apiError("Nothing to change. Send name or eventDate.", 400);
  const next = await db.collection.update({ where: { id: collection.id }, data });
  return NextResponse.json({ id: next.id, name: next.name, slug: next.slug });
}

// DELETE removes the collection, its sets and every photo in it for good.
// Because this cannot be undone the caller must add ?confirm=<collection id>.
export async function DELETE(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const { user, collection } = await owned(req, params.id);
  if (!user) return tokenUnauthorized();
  if (!collection) return apiError("Collection not found", 404);
  if (req.nextUrl.searchParams.get("confirm") !== collection.id) {
    return apiError("Deleting a collection removes all of its photos for good. Add ?confirm=<collection id> to go ahead.", 400, { needsConfirm: true });
  }
  await hardDeleteCollection(collection);
  return NextResponse.json({ ok: true, deleted: collection.id });
}
