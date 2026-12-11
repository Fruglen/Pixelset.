import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { tokenUnauthorized, userFromBearer } from "@/lib/api-token";
import { apiError, cleanName, readJson } from "@/lib/api-v1";
import { slugify, generatePin } from "@/lib/utils";
import { hashSecret } from "@/lib/gallery-secrets";
import { sealForOwner } from "@/lib/secret-vault";

// Token API. GET lists collections with their sets; POST makes a new one.
// See docs/api-v1.md.
export async function GET(req: NextRequest) {
  const user = await userFromBearer(req);
  if (!user) return tokenUnauthorized();
  const rows = await db.collection.findMany({
    where: { userId: user.id, deletedAt: null },
    orderBy: { createdAt: "desc" },
    select: {
      id: true,
      name: true,
      slug: true,
      status: true,
      eventDate: true,
      createdAt: true,
      sets: { select: { id: true, name: true, order: true }, orderBy: { order: "asc" } },
      _count: { select: { photos: { where: { deletedAt: null } } } },
    },
  });
  return NextResponse.json({
    collections: rows.map((c) => ({
      id: c.id,
      name: c.name,
      slug: c.slug,
      status: c.status,
      eventDate: c.eventDate ? c.eventDate.toISOString().slice(0, 10) : null,
      createdAt: c.createdAt.toISOString(),
      photoCount: c._count.photos,
      galleryUrl: `/g/${c.slug}`,
      sets: c.sets,
    })),
  });
}

// POST { name, eventDate?: "YYYY-MM-DD", sets?: ["Ceremony", ...] }
// A new collection starts as a draft: nothing is visible to clients until the
// photographer publishes it in Pixora. It gets its own 4 digit download PIN.
export async function POST(req: NextRequest) {
  const user = await userFromBearer(req);
  if (!user) return tokenUnauthorized();
  const body = await readJson(req);
  const name = cleanName(body.name);
  if (!name) return apiError("Give the collection a name.", 400);
  let eventDate: Date | null = null;
  if (typeof body.eventDate === "string" && body.eventDate) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(body.eventDate)) return apiError("eventDate must look like 2026-12-31.", 400);
    eventDate = new Date(`${body.eventDate}T12:00:00`);
    if (Number.isNaN(eventDate.getTime())) return apiError("eventDate is not a real date.", 400);
  }
  const setNames = (Array.isArray(body.sets) ? body.sets : []).map(cleanName).filter(Boolean).slice(0, 50);
  if (setNames.length === 0) setNames.push("Highlights");

  const base = slugify(name) || "gallery";
  let slug = base;
  let i = 1;
  while (await db.collection.findUnique({ where: { slug } })) slug = `${base}-${++i}`;

  const pin = generatePin();
  const collection = await db.collection.create({
    data: {
      userId: user.id,
      name,
      slug,
      eventDate,
      status: "DRAFT",
      pinEnabled: true,
      downloadPin: await hashSecret(pin),
      downloadPinEnc: sealForOwner(pin),
      sets: { create: setNames.map((n: string, order: number) => ({ name: n, order })) },
    },
    include: { sets: { select: { id: true, name: true, order: true }, orderBy: { order: "asc" } } },
  });
  return NextResponse.json(
    { id: collection.id, name: collection.name, slug: collection.slug, status: collection.status, galleryUrl: `/g/${collection.slug}`, sets: collection.sets },
    { status: 201 }
  );
}
