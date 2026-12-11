import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { readGalleryAccess, ensureClientKey } from "@/lib/gallery-auth";
import { logActivity } from "@/lib/activity";

export async function POST(_req: NextRequest, props: { params: Promise<{ slug: string }> }) {
  const params = await props.params;
  const collection = await db.collection.findUnique({ where: { slug: params.slug } });
  if (!collection) return NextResponse.json({ error: "Not found" }, { status: 404 });
  await ensureClientKey();
  const access = await readGalleryAccess(collection.id);
  await logActivity(collection.id, "VIEW", "Gallery opened", access.email);
  return NextResponse.json({ ok: true });
}
