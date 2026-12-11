import { NextRequest, NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth";
import { sanitizeRecipe } from "@/lib/editor/recipe";
import { cleanName, isId, parseGroups } from "@/lib/editor/server";

export const runtime = "nodejs";

// Photo editor presets: a named recipe plus the groups of settings it applies.
// Owner only.

const MAX_PRESETS = 500;

type PresetRow = { id: string; name: string; recipe: Prisma.JsonValue; groups: Prisma.JsonValue; createdAt: Date; updatedAt: Date };

function toPreset(row: PresetRow) {
  return {
    id: row.id,
    name: row.name,
    recipe: sanitizeRecipe(row.recipe),
    groups: parseGroups(row.groups),
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export async function GET() {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const rows = await db.editorPreset.findMany({ where: { userId: user.id }, orderBy: { name: "asc" } });
  return NextResponse.json({ presets: rows.map(toPreset) });
}

export async function POST(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const body = await req.json().catch(() => null);
  if (!body || typeof body !== "object") return NextResponse.json({ error: "Send JSON" }, { status: 400 });
  const name = cleanName(body.name);
  if (!name) return NextResponse.json({ error: "Give the preset a name" }, { status: 400 });
  if (!body.recipe || typeof body.recipe !== "object") return NextResponse.json({ error: "recipe is missing" }, { status: 400 });
  const count = await db.editorPreset.count({ where: { userId: user.id } });
  if (count >= MAX_PRESETS) return NextResponse.json({ error: `You can keep up to ${MAX_PRESETS} presets. Delete one first.` }, { status: 400 });
  const row = await db.editorPreset.create({
    data: {
      userId: user.id,
      name,
      recipe: sanitizeRecipe(body.recipe) as unknown as Prisma.InputJsonValue,
      groups: parseGroups(body.groups) as unknown as Prisma.InputJsonValue,
    },
  });
  return NextResponse.json({ preset: toPreset(row) });
}

export async function PATCH(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const body = await req.json().catch(() => null);
  if (!body || typeof body !== "object") return NextResponse.json({ error: "Send JSON" }, { status: 400 });
  if (!isId(body.id)) return NextResponse.json({ error: "Preset not found" }, { status: 404 });
  const row = await db.editorPreset.findFirst({ where: { id: body.id, userId: user.id } });
  if (!row) return NextResponse.json({ error: "Preset not found" }, { status: 404 });
  const data: Prisma.EditorPresetUpdateInput = {};
  if (body.name !== undefined) {
    const name = cleanName(body.name);
    if (!name) return NextResponse.json({ error: "Give the preset a name" }, { status: 400 });
    data.name = name;
  }
  if (body.recipe !== undefined) {
    if (!body.recipe || typeof body.recipe !== "object") return NextResponse.json({ error: "recipe must be an object" }, { status: 400 });
    data.recipe = sanitizeRecipe(body.recipe) as unknown as Prisma.InputJsonValue;
  }
  if (body.groups !== undefined) data.groups = parseGroups(body.groups) as unknown as Prisma.InputJsonValue;
  const saved = await db.editorPreset.update({ where: { id: row.id }, data });
  return NextResponse.json({ preset: toPreset(saved) });
}

export async function DELETE(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const id = req.nextUrl.searchParams.get("id");
  if (!isId(id)) return NextResponse.json({ error: "Preset not found" }, { status: 404 });
  const r = await db.editorPreset.deleteMany({ where: { id, userId: user.id } });
  if (!r.count) return NextResponse.json({ error: "Preset not found" }, { status: 404 });
  return NextResponse.json({ ok: true });
}
