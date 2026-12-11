import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { tokenUnauthorized, userFromBearer } from "@/lib/api-token";
import { apiError } from "@/lib/api-v1";

// Owner view of client favorites: every list in a collection with the file
// names picked, ready to turn into a filter in an editing app.
export async function GET(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const user = await userFromBearer(req);
  if (!user) return tokenUnauthorized();
  const collection = await db.collection.findFirst({ where: { id: params.id, userId: user.id, deletedAt: null }, select: { id: true } });
  if (!collection) return apiError("Collection not found", 404);
  const lists = await db.favoriteList.findMany({
    where: { collectionId: collection.id, isPreset: false },
    orderBy: { createdAt: "asc" },
    include: { favorites: { orderBy: { createdAt: "asc" }, include: { photo: { select: { id: true, filename: true, deletedAt: true } } } } },
  });
  return NextResponse.json({
    lists: lists.map((l) => ({
      id: l.id,
      name: l.name,
      clientEmail: l.clientEmail,
      clientName: l.clientName,
      selectionLimit: l.selectionLimit,
      submittedAt: l.submittedAt ? l.submittedAt.toISOString() : null,
      photos: l.favorites.filter((f) => !f.photo.deletedAt).map((f) => ({ id: f.photo.id, filename: f.photo.filename, note: f.note })),
    })),
  });
}
