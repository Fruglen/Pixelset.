import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { tokenUnauthorized, userFromBearer } from "@/lib/api-token";
import { apiError, cleanName, readJson } from "@/lib/api-v1";

async function owned(req: NextRequest, id: string) {
  const user = await userFromBearer(req);
  if (!user) return { user: null, collection: null };
  const collection = await db.collection.findFirst({ where: { id, userId: user.id, deletedAt: null }, select: { id: true } });
  return { user, collection };
}

// GET the sets of a collection, in order.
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
  return NextResponse.json({ sets: sets.map((s) => ({ id: s.id, name: s.name, order: s.order, photoCount: s._count.photos })) });
}

// POST { name } adds a set at the end. Sending the name of a set that already
// exists returns that set (existing: true), so a publish can be retried safely.
export async function POST(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const { user, collection } = await owned(req, params.id);
  if (!user) return tokenUnauthorized();
  if (!collection) return apiError("Collection not found", 404);
  const name = cleanName((await readJson(req)).name);
  if (!name) return apiError("Give the set a name.", 400);
  const sets = await db.photoSet.findMany({ where: { collectionId: collection.id }, select: { id: true, name: true, order: true } });
  const same = sets.find((s) => s.name.toLowerCase() === name.toLowerCase());
  if (same) return NextResponse.json({ id: same.id, name: same.name, order: same.order, existing: true });
  if (sets.length >= 200) return apiError("A collection holds up to 200 sets.", 400);
  const order = sets.reduce((m, s) => Math.max(m, s.order), -1) + 1;
  const set = await db.photoSet.create({ data: { collectionId: collection.id, name, order } });
  return NextResponse.json({ id: set.id, name: set.name, order: set.order, existing: false }, { status: 201 });
}
