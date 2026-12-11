import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth";
import { normalizeTypeName, STAGE_COLORS, STAGE_LIMITS } from "@/lib/project-stages";
import { getProjectTypes } from "@/lib/project-stages-server";

// M75: project types (Wedding, Family, Brand...).
export async function GET() {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  return NextResponse.json({ types: await getProjectTypes(user.id) });
}

export async function POST(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const body = await req.json().catch(() => ({}));
  const name = normalizeTypeName(body.name);
  if (!name) return NextResponse.json({ error: "Name the project type" }, { status: 400 });
  const types = await getProjectTypes(user.id);
  if (types.length >= STAGE_LIMITS.typeCount) return NextResponse.json({ error: `Use up to ${STAGE_LIMITS.typeCount} project types` }, { status: 400 });
  if (types.some((t) => t.name.toLowerCase() === name.toLowerCase())) return NextResponse.json({ error: `There is already a type called "${name}"` }, { status: 400 });
  const color = STAGE_COLORS.some((c) => c.id === body.color) ? body.color : "slate";
  const t = await db.projectType.create({ data: { userId: user.id, name, color, order: types.length } });
  return NextResponse.json({ type: { id: t.id, name: t.name, color: t.color, order: t.order } });
}

// Reorder: { ids: [...] } in the new order.
export async function PUT(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const body = await req.json().catch(() => ({}));
  const ids: string[] = Array.isArray(body.ids) ? body.ids.filter((x: unknown): x is string => typeof x === "string") : [];
  const types = await getProjectTypes(user.id);
  const known = new Set(types.map((t) => t.id));
  if (ids.length !== types.length || ids.some((id) => !known.has(id))) return NextResponse.json({ error: "Reload and try again" }, { status: 400 });
  await db.$transaction(ids.map((id, i) => db.projectType.updateMany({ where: { id, userId: user.id }, data: { order: i } })));
  return NextResponse.json({ types: await getProjectTypes(user.id) });
}
