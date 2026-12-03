import { NextRequest, NextResponse } from "next/server";
import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth";
import { permissionError } from "@/lib/team";
import { readNotificationPrefs } from "@/lib/account-prefs";

// GLE-217: account notification toggles (User.notificationPrefs).
export async function GET() {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  return NextResponse.json({ prefs: readNotificationPrefs(user.notificationPrefs) });
}

export async function POST(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const denied = await permissionError("settings");
  if (denied) return NextResponse.json({ error: denied }, { status: 403 });
  const body = await req.json().catch(() => ({}));
  const current = readNotificationPrefs(user.notificationPrefs);
  // Merge so a partial body only flips the toggles it names.
  const prefs = readNotificationPrefs({
    email: { ...current.email, ...(body?.email && typeof body.email === "object" ? body.email : {}) },
    push: { ...current.push, ...(body?.push && typeof body.push === "object" ? body.push : {}) },
    gallery: { ...current.gallery, ...(body?.gallery && typeof body.gallery === "object" ? body.gallery : {}) },
  });
  await db.user.update({ where: { id: user.id }, data: { notificationPrefs: prefs as unknown as Prisma.InputJsonValue } });
  return NextResponse.json({ ok: true, prefs });
}
