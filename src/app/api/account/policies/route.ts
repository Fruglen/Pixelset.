import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth";
import { parsePolicies } from "@/lib/gallery-policies";

// Plans build 2026-12-11 (P18): the studio's gallery policies.
export async function GET() {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  return NextResponse.json({ policies: parsePolicies(user.galleryPolicies) });
}

export async function PUT(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const body = await req.json().catch(() => ({}));
  const policies = parsePolicies(body);
  await db.user.update({ where: { id: user.id }, data: { galleryPolicies: policies as unknown as object } });
  return NextResponse.json({ ok: true, policies });
}
