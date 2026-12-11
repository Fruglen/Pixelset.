import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth";
import { permissionError } from "@/lib/team";
import { isValidStage, restoreStage } from "@/lib/project-stages";
import { getStages } from "@/lib/project-stages-server";
import { onProjectDelivered } from "@/lib/studio-flow";

// M74 / M78: act on several projects from the list view.
//   { ids: string[], action: "archive" | "restore" | "stage" | "delete", stage? }
export async function POST(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const body = await req.json().catch(() => ({}));
  const ids: string[] = Array.isArray(body.ids) ? body.ids.filter((x: unknown): x is string => typeof x === "string").slice(0, 500) : [];
  if (!ids.length) return NextResponse.json({ error: "Select at least one project" }, { status: 400 });
  // Ownership: only this photographer's projects are touched.
  const projects = await db.project.findMany({ where: { userId: user.id, id: { in: ids } }, select: { id: true, stage: true, archivedAt: true } });
  const own = projects.map((p) => p.id);
  const action = body.action;
  if (action === "archive") {
    const r = await db.project.updateMany({ where: { userId: user.id, id: { in: own }, archivedAt: null }, data: { archivedAt: new Date() } });
    return NextResponse.json({ ok: true, count: r.count });
  }
  if (action === "restore") {
    const stages = await getStages(user.id);
    const archived = projects.filter((p) => p.archivedAt);
    await db.$transaction(archived.map((p) => db.project.update({ where: { id: p.id }, data: { archivedAt: null, stage: restoreStage(stages, p.stage) } })));
    return NextResponse.json({ ok: true, count: archived.length });
  }
  if (action === "stage") {
    const stages = await getStages(user.id);
    if (!isValidStage(stages, body.stage)) return NextResponse.json({ error: "Unknown stage" }, { status: 400 });
    const max = await db.project.aggregate({ where: { userId: user.id, stage: body.stage }, _max: { order: true } });
    let order = (max._max.order ?? 0) + 1;
    const moving = projects.filter((p) => p.stage !== body.stage);
    await db.$transaction(moving.map((p) => db.project.update({ where: { id: p.id }, data: { stage: body.stage, order: order++ } })));
    // Same as moving one card: the feedback questionnaire goes out on reaching Delivered.
    if (body.stage === "DELIVERED") for (const p of moving) await onProjectDelivered(p.id).catch(() => null);
    return NextResponse.json({ ok: true, count: moving.length });
  }
  if (action === "delete") {
    const denied = await permissionError("delete");
    if (denied) return NextResponse.json({ error: denied }, { status: 403 });
    const r = await db.project.deleteMany({ where: { userId: user.id, id: { in: own } } });
    return NextResponse.json({ ok: true, count: r.count });
  }
  return NextResponse.json({ error: "Unknown action" }, { status: 400 });
}
