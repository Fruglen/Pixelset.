import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth";
import { permissionError } from "@/lib/team";
import { planStageDelete } from "@/lib/project-stages";
import { ensureCustomStages, getStages, saveStages } from "@/lib/project-stages-server";

// M75: delete a stage. Its projects (archived ones too) move to ?moveTo=<key>.
export async function DELETE(req: NextRequest, props: { params: Promise<{ key: string }> }) {
  const params = await props.params;
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const denied = await permissionError("delete");
  if (denied) return NextResponse.json({ error: denied }, { status: 403 });
  const key = decodeURIComponent(params.key);
  const stages = await getStages(user.id);
  const inStage = await db.project.count({ where: { userId: user.id, stage: key } });
  const plan = planStageDelete(stages, key, new URL(req.url).searchParams.get("moveTo"), inStage);
  if ("error" in plan) return NextResponse.json({ error: plan.error }, { status: 400 });
  await ensureCustomStages(user.id);
  let moved = 0;
  if (plan.moveTo) {
    const max = await db.project.aggregate({ where: { userId: user.id, stage: plan.moveTo }, _max: { order: true } });
    const projects = await db.project.findMany({ where: { userId: user.id, stage: key }, orderBy: { order: "asc" }, select: { id: true } });
    let order = (max._max.order ?? 0) + 1;
    await db.$transaction(projects.map((p) => db.project.update({ where: { id: p.id }, data: { stage: plan.moveTo!, order: order++ } })));
    moved = projects.length;
  }
  await db.projectStage.deleteMany({ where: { userId: user.id, key } });
  await saveStages(user.id, plan.remaining);
  return NextResponse.json({ stages: await getStages(user.id), moved });
}
