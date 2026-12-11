import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth";
import { normalizeStageList, STAGE_COLORS, STAGE_LIMITS, stageKeyFromLabel } from "@/lib/project-stages";
import { getStages, saveStages } from "@/lib/project-stages-server";

// M75: the photographer's project stages. Built-in stages until the first
// edit, which copies them into ProjectStage rows (keys stay the same, so
// existing projects keep their stage).
export async function GET() {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const stages = await getStages(user.id);
  const counts = await db.project.groupBy({ by: ["stage"], where: { userId: user.id }, _count: { _all: true } });
  return NextResponse.json({ stages, counts: Object.fromEntries(counts.map((c) => [c.stage, c._count._all])) });
}

// Add one stage at the end: { label, color }.
export async function POST(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const body = await req.json().catch(() => ({}));
  const label = typeof body.label === "string" ? body.label.trim().slice(0, STAGE_LIMITS.label) : "";
  if (!label) return NextResponse.json({ error: "Name the stage" }, { status: 400 });
  const stages = await getStages(user.id);
  if (stages.length >= STAGE_LIMITS.count) return NextResponse.json({ error: `Use up to ${STAGE_LIMITS.count} stages` }, { status: 400 });
  if (stages.some((s) => s.label.toLowerCase() === label.toLowerCase())) return NextResponse.json({ error: `There is already a stage called "${label}"` }, { status: 400 });
  const color = STAGE_COLORS.some((c) => c.id === body.color) ? body.color : "slate";
  const key = stageKeyFromLabel(label, stages.map((s) => s.key));
  await saveStages(user.id, [...stages, { key, label, color, order: stages.length }]);
  return NextResponse.json({ stages: await getStages(user.id), key });
}

// Save the whole list in one go (rename, recolour, reorder, add): { stages: [{ key?, label, color }] }.
export async function PUT(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const body = await req.json().catch(() => ({}));
  const current = await getStages(user.id);
  const v = normalizeStageList(body.stages, current);
  if ("error" in v) return NextResponse.json({ error: v.error }, { status: 400 });
  await saveStages(user.id, v.stages);
  return NextResponse.json({ stages: await getStages(user.id) });
}
