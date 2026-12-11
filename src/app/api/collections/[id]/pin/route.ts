import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth";
import { openForOwner } from "@/lib/secret-vault";

// Gallery build 2026-12-11 (G42): the photographer looks up the current
// download PIN on request. It is only sent when they press "Show PIN".
export async function GET(_req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const c = await db.collection.findFirst({ where: { id: params.id, userId: user.id }, select: { downloadPin: true, downloadPinEnc: true, pinEnabled: true } });
  if (!c) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const pin = openForOwner(c.downloadPinEnc);
  return NextResponse.json({
    pin,
    pinEnabled: c.pinEnabled,
    // Older collections stored the PIN in a form that cannot be read back.
    unreadable: !!c.downloadPin && !pin,
  });
}
