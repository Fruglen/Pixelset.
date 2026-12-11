import { NextResponse } from "next/server";
import { getCurrentSession } from "@/lib/auth";
import { db } from "@/lib/db";

// Plans build (P15): disconnect the Apple ID from the signed-in login.
export async function DELETE() {
  const session = await getCurrentSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  await db.user.update({ where: { id: session.userId }, data: { appleSub: null } });
  return NextResponse.json({ ok: true });
}
