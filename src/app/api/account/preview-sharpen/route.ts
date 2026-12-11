import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth";
import { SHARPEN_LEVELS } from "@/lib/previews";

// Gallery build 2026-12-11 (G16): how much gallery previews are sharpened after resizing.
export async function PATCH(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const body = await req.json().catch(() => ({}));
  if (!SHARPEN_LEVELS.some((l) => l.id === body.sharpen)) return NextResponse.json({ error: "Unknown sharpening level" }, { status: 400 });
  await db.user.update({ where: { id: user.id }, data: { previewSharpen: body.sharpen } });
  return NextResponse.json({ ok: true, sharpen: body.sharpen });
}
