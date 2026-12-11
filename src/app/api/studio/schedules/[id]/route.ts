import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth";
import { permissionError } from "@/lib/team";
import { parseAvailability } from "@/lib/availability";

async function own(id: string) {
  const user = await getCurrentUser();
  if (!user) return null;
  const schedule = await db.availabilitySchedule.findFirst({ where: { id, userId: user.id } });
  return schedule ? { user, schedule } : null;
}

export async function PATCH(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const ctx = await own(params.id);
  if (!ctx) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const body = await req.json().catch(() => ({}));
  const data: Record<string, unknown> = {};
  if (typeof body.name === "string" && body.name.trim()) data.name = body.name.trim().slice(0, 80);
  if (body.availability !== undefined) {
    data.availability = JSON.stringify(parseAvailability(typeof body.availability === "string" ? body.availability : JSON.stringify(body.availability)));
  }
  if (body.isDefault === true) {
    await db.availabilitySchedule.updateMany({ where: { userId: ctx.user.id }, data: { isDefault: false } });
    data.isDefault = true;
  }
  // Link or unlink session types in one go: { sessionTypeIds: [...] }
  if (Array.isArray(body.sessionTypeIds)) {
    const ids = body.sessionTypeIds.map(String);
    await db.sessionType.updateMany({ where: { userId: ctx.user.id, scheduleId: ctx.schedule.id, id: { notIn: ids } }, data: { scheduleId: null } });
    await db.sessionType.updateMany({ where: { userId: ctx.user.id, id: { in: ids }, isMini: false }, data: { scheduleId: ctx.schedule.id } });
  }
  const schedule = await db.availabilitySchedule.update({ where: { id: ctx.schedule.id }, data });
  return NextResponse.json({ schedule });
}

export async function DELETE(_req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const ctx = await own(params.id);
  if (!ctx) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const denied = await permissionError("delete");
  if (denied) return NextResponse.json({ error: denied }, { status: 403 });
  // Linked session types keep a copy of the hours so nothing silently closes.
  await db.sessionType.updateMany({
    where: { userId: ctx.user.id, scheduleId: ctx.schedule.id },
    data: { scheduleId: null, availability: ctx.schedule.availability },
  });
  await db.availabilitySchedule.delete({ where: { id: ctx.schedule.id } });
  return NextResponse.json({ ok: true });
}
