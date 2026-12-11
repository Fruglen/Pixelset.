import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth";
import { permissionError } from "@/lib/team";
import { validateTemplateInput } from "@/lib/email-templates";

// M72: edit or delete one saved email template (owner checked on every write).
async function own(id: string) {
  const user = await getCurrentUser();
  if (!user) return null;
  return db.studioEmailTemplate.findFirst({ where: { id, userId: user.id } });
}

export async function PATCH(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const t = await own(params.id);
  if (!t) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const v = validateTemplateInput(await req.json().catch(() => ({})), true);
  if ("error" in v) return NextResponse.json({ error: v.error }, { status: 400 });
  const updated = await db.studioEmailTemplate.update({ where: { id: t.id }, data: v.data });
  return NextResponse.json({ template: updated });
}

export async function DELETE(_req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const t = await own(params.id);
  if (!t) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const denied = await permissionError("delete");
  if (denied) return NextResponse.json({ error: denied }, { status: 403 });
  await db.studioEmailTemplate.delete({ where: { id: t.id } });
  return NextResponse.json({ ok: true });
}
