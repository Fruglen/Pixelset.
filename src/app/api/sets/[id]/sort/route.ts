import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth";
import { sortPhotoIds, SORT_MODES, type SortMode } from "@/lib/photo-sort";

// Gallery build 2026-12-11 (G85): sort the photos of one set. The new order is
// saved, so clients see the gallery in the same order.
export async function POST(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const set = await db.photoSet.findFirst({ where: { id: params.id, collection: { userId: user.id } } });
  if (!set) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const body = await req.json().catch(() => ({}));
  const by = String(body.by || "") as SortMode;
  if (!SORT_MODES.some((m) => m.id === by)) return NextResponse.json({ error: "Unknown sort order" }, { status: 400 });
  const photos = await db.photo.findMany({
    where: { setId: set.id, deletedAt: null },
    select: { id: true, filename: true, capturedAt: true, createdAt: true, order: true },
  });
  const ids = sortPhotoIds(photos, by);
  await db.$transaction(ids.map((id, i) => db.photo.update({ where: { id }, data: { order: i } })));
  return NextResponse.json({ ok: true, count: ids.length });
}
