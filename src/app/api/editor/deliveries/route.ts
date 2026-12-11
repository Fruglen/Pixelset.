import { NextRequest, NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth";
import { InputError, deliveryPhotoIds, isEmail, isId, ownedCollection, parseIdList, releaseDueDeliveries } from "@/lib/editor/server";

export const runtime = "nodejs";

// Scheduled delivery of edited photos into a client gallery. The photos are
// usually saved hidden (POST /api/editor/save with hidden: true); at publishAt
// they become visible and the client can get a short email. Release runs from
// /api/cron/editor and whenever the photographer opens the editor. Owner only.

const MAX_PHOTOS = 2000;
const MAX_AHEAD_MS = 366 * 24 * 3600 * 1000;

type DeliveryRow = {
  id: string;
  collectionId: string;
  setId: string;
  photoIds: Prisma.JsonValue;
  publishAt: Date;
  status: string;
  notifyEmail: string;
  message: string;
  publishedAt: Date | null;
  createdAt: Date;
};

function toDelivery(row: DeliveryRow) {
  return {
    id: row.id,
    collectionId: row.collectionId,
    setId: row.setId || null,
    photoIds: deliveryPhotoIds(row.photoIds),
    publishAt: row.publishAt.toISOString(),
    status: row.status,
    notifyEmail: row.notifyEmail,
    message: row.message,
    publishedAt: row.publishedAt ? row.publishedAt.toISOString() : null,
    createdAt: row.createdAt.toISOString(),
  };
}

export async function GET(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  await releaseDueDeliveries(user.id).catch(() => null);
  const collection = await ownedCollection(user.id, req.nextUrl.searchParams.get("collectionId"));
  if (!collection) return NextResponse.json({ error: "Collection not found" }, { status: 404 });
  const rows = await db.editorDelivery.findMany({ where: { userId: user.id, collectionId: collection.id }, orderBy: { publishAt: "desc" }, take: 200 });
  return NextResponse.json({ deliveries: rows.map(toDelivery) });
}

export async function POST(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const body = await req.json().catch(() => null);
  if (!body || typeof body !== "object") return NextResponse.json({ error: "Send JSON" }, { status: 400 });
  const collection = await ownedCollection(user.id, body.collectionId);
  if (!collection) return NextResponse.json({ error: "Collection not found" }, { status: 404 });
  let photoIds: string[];
  try {
    photoIds = parseIdList(body.photoIds, MAX_PHOTOS);
  } catch (e) {
    if (e instanceof InputError) return NextResponse.json({ error: e.message }, { status: e.status });
    throw e;
  }
  if (!photoIds.length) return NextResponse.json({ error: "Choose the photos to deliver" }, { status: 400 });
  const found = await db.photo.count({ where: { id: { in: photoIds }, collectionId: collection.id } });
  if (found !== photoIds.length) return NextResponse.json({ error: "Some photos are not in this gallery" }, { status: 400 });

  let setId = "";
  if (body.setId !== undefined && body.setId !== null && body.setId !== "") {
    if (!isId(body.setId)) return NextResponse.json({ error: "Set not found in this gallery" }, { status: 404 });
    const set = await db.photoSet.findFirst({ where: { id: body.setId, collectionId: collection.id }, select: { id: true } });
    if (!set) return NextResponse.json({ error: "Set not found in this gallery" }, { status: 404 });
    setId = set.id;
  }

  const publishAt = typeof body.publishAt === "string" ? new Date(body.publishAt) : null;
  if (!publishAt || isNaN(publishAt.getTime())) return NextResponse.json({ error: "publishAt must be an ISO date and time" }, { status: 400 });
  if (publishAt.getTime() - Date.now() > MAX_AHEAD_MS) return NextResponse.json({ error: "Schedule at most a year ahead" }, { status: 400 });

  let notifyEmail = "";
  if (body.notifyEmail !== undefined && body.notifyEmail !== null && body.notifyEmail !== "") {
    const e = String(body.notifyEmail).trim();
    if (!isEmail(e)) return NextResponse.json({ error: "notifyEmail is not a valid email address" }, { status: 400 });
    notifyEmail = e;
  }
  const message = typeof body.message === "string" ? body.message.trim().slice(0, 1000) : "";

  const row = await db.editorDelivery.create({
    data: {
      userId: user.id,
      collectionId: collection.id,
      setId,
      photoIds: photoIds as unknown as Prisma.InputJsonValue,
      publishAt,
      notifyEmail,
      message,
    },
  });
  // A time in the past (or "now") publishes straight away.
  if (publishAt.getTime() <= Date.now()) await releaseDueDeliveries(user.id).catch(() => null);
  const fresh = await db.editorDelivery.findUnique({ where: { id: row.id } });
  return NextResponse.json({ delivery: toDelivery(fresh ?? row) });
}

export async function DELETE(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const id = req.nextUrl.searchParams.get("id");
  if (!isId(id)) return NextResponse.json({ error: "Delivery not found" }, { status: 404 });
  const row = await db.editorDelivery.findFirst({ where: { id, userId: user.id } });
  if (!row) return NextResponse.json({ error: "Delivery not found" }, { status: 404 });
  if (row.status !== "scheduled") {
    return NextResponse.json({ error: row.status === "published" ? "This delivery was already published" : "This delivery was already cancelled" }, { status: 409 });
  }
  // Cancel only: the photos stay hidden from the client until published by hand.
  await db.editorDelivery.updateMany({ where: { id: row.id, status: "scheduled" }, data: { status: "cancelled" } });
  const rows = await db.editorDelivery.findMany({ where: { userId: user.id, collectionId: row.collectionId }, orderBy: { publishAt: "desc" }, take: 200 });
  return NextResponse.json({ ok: true, deliveries: rows.map(toDelivery) });
}
