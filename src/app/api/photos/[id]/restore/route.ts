import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth";
import { permissionError } from "@/lib/team";

// GLE-213: Trash > Photos > Restore.
export async function POST(_req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const denied = await permissionError("delete");
  if (denied) return NextResponse.json({ error: denied }, { status: 403 });
  const photo = await db.photo.findFirst({ where: { id: params.id, collection: { userId: user.id }, deletedAt: { not: null } } });
  if (!photo) return NextResponse.json({ error: "Not found" }, { status: 404 });
  await db.photo.update({ where: { id: photo.id }, data: { deletedAt: null } });
  return NextResponse.json({ ok: true });
}
