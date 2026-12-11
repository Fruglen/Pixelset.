import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth";
import { normalizeQuestionFields } from "@/lib/form-fields";

async function own(id: string) {
  const user = await getCurrentUser();
  if (!user) return null;
  return db.leadForm.findFirst({ where: { id, userId: user.id } });
}

export async function PATCH(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const form = await own(params.id);
  if (!form) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const body = await req.json();
  const data: Record<string, unknown> = {};
  if (typeof body.name === "string" && body.name.trim()) data.name = body.name.trim();
  for (const k of ["heading", "intro", "thanks"] as const) if (typeof body[k] === "string") data[k] = body[k].slice(0, 2000);
  for (const k of ["createProject", "active"] as const) if (typeof body[k] === "boolean") data[k] = body[k];
  if (Array.isArray(body.fields)) {
    // M52: same question schema as questionnaires (lead forms cap at 30 questions).
    data.fields = JSON.stringify(normalizeQuestionFields(body.fields.slice(0, 30)));
  }
  await db.leadForm.update({ where: { id: form.id }, data });
  return NextResponse.json({ ok: true });
}

export async function DELETE(_req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const form = await own(params.id);
  if (!form) return NextResponse.json({ error: "Not found" }, { status: 404 });
  await db.leadForm.delete({ where: { id: form.id } });
  return NextResponse.json({ ok: true });
}
