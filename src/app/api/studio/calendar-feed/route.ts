import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth";
import { calendarFeedUrl, newFeedToken } from "@/lib/studio-scheduling";

// M28: private subscribe link for Apple, Outlook, Yahoo (any ICS calendar).
export async function GET() {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  return NextResponse.json({ url: await calendarFeedUrl(user.id) });
}

/** { action: "reset" } makes a new link; the old one stops working. */
export async function POST(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const body = await req.json().catch(() => ({}));
  if (body.action !== "reset") return NextResponse.json({ error: "Unknown action" }, { status: 400 });
  await db.studioProfile.update({ where: { userId: user.id }, data: { calendarFeedToken: newFeedToken() } });
  return NextResponse.json({ url: await calendarFeedUrl(user.id) });
}
