import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth";
import { defaultAvailability, parseAvailability } from "@/lib/availability";

// M12: shared availability schedules. One set of hours many session types use.
export async function GET() {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const schedules = await db.availabilitySchedule.findMany({
    where: { userId: user.id },
    orderBy: [{ isDefault: "desc" }, { createdAt: "asc" }],
    include: { sessionTypes: { select: { id: true, name: true } } },
  });
  return NextResponse.json({ schedules });
}

export async function POST(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const body = await req.json().catch(() => ({}));
  const name = typeof body.name === "string" ? body.name.trim().slice(0, 80) : "";
  if (!name) return NextResponse.json({ error: "Give the schedule a name" }, { status: 400 });
  const count = await db.availabilitySchedule.count({ where: { userId: user.id } });
  if (count >= 50) return NextResponse.json({ error: "You can keep up to 50 schedules" }, { status: 400 });
  let availability = JSON.stringify(defaultAvailability());
  if (typeof body.copyFromSessionTypeId === "string" && body.copyFromSessionTypeId) {
    const st = await db.sessionType.findFirst({ where: { id: body.copyFromSessionTypeId, userId: user.id } });
    if (st?.availability) availability = JSON.stringify(parseAvailability(st.availability));
  } else if (body.availability !== undefined) {
    availability = JSON.stringify(parseAvailability(typeof body.availability === "string" ? body.availability : JSON.stringify(body.availability)));
  }
  const schedule = await db.availabilitySchedule.create({
    data: { userId: user.id, name, availability, isDefault: count === 0 },
  });
  return NextResponse.json({ schedule });
}
