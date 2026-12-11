import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth";
import { permissionError } from "@/lib/team";
import { isValidStage, restoreStage } from "@/lib/project-stages";
import { getStages, ownedTypeId } from "@/lib/project-stages-server";
import { onProjectDelivered } from "@/lib/studio-flow";

async function own(id: string) {
  const user = await getCurrentUser();
  if (!user) return null;
  return db.project.findFirst({ where: { id, userId: user.id } });
}

export async function PATCH(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const project = await own(params.id);
  if (!project) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const body = await req.json();
  const data: Record<string, unknown> = {};
  if (typeof body.name === "string" && body.name.trim()) data.name = body.name.trim();
  if (typeof body.notes === "string") data.notes = body.notes;
  // M75: stages are the photographer's own list.
  const stages = await getStages(project.userId);
  if (body.stage !== undefined) {
    if (!isValidStage(stages, body.stage)) return NextResponse.json({ error: "Unknown stage" }, { status: 400 });
    data.stage = body.stage;
    if (body.order === undefined) {
      const max = await db.project.aggregate({
        where: { userId: project.userId, stage: body.stage },
        _max: { order: true },
      });
      data.order = (max._max.order ?? 0) + 1;
    }
  }
  if (body.order !== undefined) data.order = Math.max(0, Math.round(Number(body.order) || 0));
  if (typeof body.contactId === "string" || body.contactId === null) {
    if (!body.contactId) data.contactId = null;
    else {
      const c = await db.contact.findFirst({ where: { id: body.contactId, userId: project.userId } });
      if (c) data.contactId = c.id;
    }
  }
  if (body.typeId !== undefined) {
    const typeId = await ownedTypeId(project.userId, body.typeId);
    if (typeId === undefined) return NextResponse.json({ error: "Unknown project type" }, { status: 400 });
    data.typeId = typeId;
  }
  // M78: archive / restore. Restoring puts the card back in its own stage
  // (or the first stage if that stage was deleted meanwhile).
  if (body.archived === true && !project.archivedAt) data.archivedAt = new Date();
  if (body.archived === false && project.archivedAt) {
    data.archivedAt = null;
    const back = restoreStage(stages, (data.stage as string) ?? project.stage);
    if (back !== project.stage) data.stage = back;
  }
  await db.project.update({ where: { id: project.id }, data });
  // Phase 5B: post delivery feedback questionnaire goes out once when a card reaches Delivered.
  let feedback = "";
  if (data.stage === "DELIVERED" && project.stage !== "DELIVERED") {
    const sent = await onProjectDelivered(project.id).catch(() => null);
    if (sent) feedback = `Feedback questionnaire sent (${sent.note})`;
  }
  return NextResponse.json({ ok: true, feedback });
}

export async function DELETE(_req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const project = await own(params.id);
  if (!project) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const denied = await permissionError("delete");
  if (denied) return NextResponse.json({ error: denied }, { status: 403 });
  await db.project.delete({ where: { id: project.id } });
  return NextResponse.json({ ok: true });
}
