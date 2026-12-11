import { NextRequest, NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { db } from "@/lib/db";

// Store build (S08): the photos a photographer picks to show on products in
// one gallery's shop. Up to 12, in the order chosen.
export async function PUT(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const body = await req.json().catch(() => ({}));
  const collectionId = typeof body.collectionId === "string" ? body.collectionId : "";
  const collection = await db.collection.findFirst({ where: { id: collectionId, userId: user.id }, select: { id: true } });
  if (!collection) return NextResponse.json({ error: "Gallery not found" }, { status: 404 });
  const asked: string[] = Array.isArray(body.photoIds) ? body.photoIds.filter((x: unknown): x is string => typeof x === "string").slice(0, 50) : [];
  const own = await db.photo.findMany({ where: { id: { in: asked }, collectionId: collection.id, isPrivate: false }, select: { id: true, mediaType: true } });
  const ok = new Set(own.filter((p) => p.mediaType !== "VIDEO").map((p) => p.id));
  const photoIds = Array.from(new Set(asked.filter((id) => ok.has(id)))).slice(0, 12);
  await db.storeShowcase.upsert({
    where: { collectionId: collection.id },
    create: { userId: user.id, collectionId: collection.id, photoIds: photoIds.join(",") },
    update: { photoIds: photoIds.join(",") },
  });
  return NextResponse.json({ ok: true, photoIds });
}
