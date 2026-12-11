import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth";
import { isValidStage } from "@/lib/project-stages";
import { getStages, ownedTypeId } from "@/lib/project-stages-server";

export async function POST(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const body = await req.json();
  const name = typeof body.name === "string" ? body.name.trim() : "";
  if (!name) return NextResponse.json({ error: "Name is required" }, { status: 400 });
  // M75: the photographer's own stages (built-in ones until customised).
  const stages = await getStages(user.id);
  const stage = isValidStage(stages, body.stage) ? body.stage : stages[0].key;
  let contactId: string | null = null;
  if (typeof body.contactId === "string" && body.contactId) {
    const c = await db.contact.findFirst({ where: { id: body.contactId, userId: user.id } });
    if (c) contactId = c.id;
  }
  const typeId = (await ownedTypeId(user.id, body.typeId ?? null)) ?? null;
  const max = await db.project.aggregate({ where: { userId: user.id, stage }, _max: { order: true } });
  const project = await db.project.create({
    data: { userId: user.id, name, stage, contactId, typeId, order: (max._max.order ?? 0) + 1 },
  });
  return NextResponse.json({ id: project.id });
}
