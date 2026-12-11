import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth";
import { permissionError } from "@/lib/team";
import { normalizeTypeName, STAGE_COLORS } from "@/lib/project-stages";

async function own(id: string) {
  const user = await getCurrentUser();
  if (!user) return null;
  return db.projectType.findFirst({ where: { id, userId: user.id } });
}

// M75: rename or recolour a project type.
export async function PATCH(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const t = await own(params.id);
  if (!t) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const body = await req.json().catch(() => ({}));
  const data: { name?: string; color?: string } = {};
  if (body.name !== undefined) {
    const name = normalizeTypeName(body.name);
    if (!name) return NextResponse.json({ error: "Name the project type" }, { status: 400 });
    const dup = await db.projectType.findFirst({ where: { userId: t.userId, id: { not: t.id }, name: { equals: name, mode: "insensitive" } } });
    if (dup) return NextResponse.json({ error: `There is already a type called "${name}"` }, { status: 400 });
    data.name = name;
  }
  if (body.color !== undefined && STAGE_COLORS.some((c) => c.id === body.color)) data.color = body.color;
  const updated = await db.projectType.update({ where: { id: t.id }, data });
  return NextResponse.json({ type: { id: updated.id, name: updated.name, color: updated.color, order: updated.order } });
}

// Projects of a deleted type keep everything else and simply have no type.
export async function DELETE(_req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const t = await own(params.id);
  if (!t) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const denied = await permissionError("delete");
  if (denied) return NextResponse.json({ error: denied }, { status: 403 });
  const used = await db.project.count({ where: { typeId: t.id } });
  await db.projectType.delete({ where: { id: t.id } });
  return NextResponse.json({ ok: true, cleared: used });
}
