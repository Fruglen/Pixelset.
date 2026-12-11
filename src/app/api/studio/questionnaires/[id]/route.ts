import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth";
import { normalizeQuestionFields } from "@/lib/form-fields";

async function own(id: string) {
  const user = await getCurrentUser();
  if (!user) return null;
  return db.questionnaire.findFirst({ where: { id, userId: user.id } });
}

export async function PATCH(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const q = await own(params.id);
  if (!q) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const body = await req.json();
  const data: Record<string, unknown> = {};
  if (typeof body.name === "string" && body.name.trim()) data.name = body.name.trim();
  if (body.kind === "STANDARD" || body.kind === "FEEDBACK") data.kind = body.kind;
  // Phase 5B: make (or stop making) this the questionnaire auto-sent after delivery
  if (typeof body.useAfterDelivery === "boolean") {
    const profile = await db.studioProfile.findUnique({ where: { userId: q.userId } });
    if (body.useAfterDelivery) {
      await db.studioProfile.update({ where: { userId: q.userId }, data: { feedbackQuestionnaireId: q.id } });
    } else if (profile?.feedbackQuestionnaireId === q.id) {
      await db.studioProfile.update({ where: { userId: q.userId }, data: { feedbackQuestionnaireId: "" } });
    }
  }
  if (body.testimonialResponseId && typeof body.testimonial === "boolean") {
    await db.questionnaireResponse.updateMany({ where: { id: String(body.testimonialResponseId), questionnaireId: q.id }, data: { testimonial: body.testimonial } });
  }
  if (Array.isArray(body.fields)) {
    // M52: every question type (checkboxes, email, phone, number, date and time, explanation) is kept.
    data.fields = JSON.stringify(normalizeQuestionFields(body.fields));
  }
  await db.questionnaire.update({ where: { id: q.id }, data });
  return NextResponse.json({ ok: true });
}

export async function DELETE(_req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const q = await own(params.id);
  if (!q) return NextResponse.json({ error: "Not found" }, { status: 404 });
  await db.questionnaire.delete({ where: { id: q.id } });
  return NextResponse.json({ ok: true });
}
