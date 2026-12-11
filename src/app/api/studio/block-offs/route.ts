import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth";
import { validBlock } from "@/lib/studio-scheduling";

// M11: block off time across every session type (holidays, other jobs).
export async function GET() {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const blocks = await db.studioBlockOff.findMany({
    where: { userId: user.id, endsAt: { gt: new Date() } },
    orderBy: { startsAt: "asc" },
  });
  return NextResponse.json({ blocks });
}

export async function POST(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const body = await req.json().catch(() => ({}));
  const v = validBlock(body.startsAt, body.endsAt);
  if ("error" in v) return NextResponse.json({ error: v.error }, { status: 400 });
  const label = typeof body.label === "string" ? body.label.trim().slice(0, 120) : "";
  const block = await db.studioBlockOff.create({ data: { userId: user.id, label, startsAt: v.start, endsAt: v.end } });
  return NextResponse.json({ block });
}
