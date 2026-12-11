import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth";

// Gallery build 2026-12-11 (G57): lists the photographer prepares for clients,
// each with a name, instructions and an optional pick limit. A client starts
// their own copy inside the gallery.

async function owned(id: string) {
  const user = await getCurrentUser();
  if (!user) return null;
  return db.collection.findFirst({ where: { id, userId: user.id }, select: { id: true } });
}

export async function GET(_req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const c = await owned(params.id);
  if (!c) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const lists = await db.favoriteList.findMany({
    where: { collectionId: c.id, isPreset: true },
    orderBy: { createdAt: "asc" },
    select: { id: true, name: true, instructions: true, selectionLimit: true },
  });
  return NextResponse.json({ lists });
}

export async function POST(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const c = await owned(params.id);
  if (!c) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const body = await req.json().catch(() => ({}));
  const name = typeof body.name === "string" ? body.name.trim().slice(0, 80) : "";
  if (!name) return NextResponse.json({ error: "Give the list a name, for example Album picks" }, { status: 400 });
  const count = await db.favoriteList.count({ where: { collectionId: c.id, isPreset: true } });
  if (count >= 20) return NextResponse.json({ error: "A collection can have up to 20 prepared lists" }, { status: 400 });
  const limit = Math.round(Number(body.selectionLimit));
  const list = await db.favoriteList.create({
    data: {
      collectionId: c.id,
      clientEmail: "",
      name,
      isPreset: true,
      instructions: typeof body.instructions === "string" ? body.instructions.trim().slice(0, 1000) : "",
      selectionLimit: Number.isFinite(limit) && limit > 0 ? Math.min(100000, limit) : null,
    },
    select: { id: true, name: true, instructions: true, selectionLimit: true },
  });
  return NextResponse.json({ list });
}
