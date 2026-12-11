import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth";
import { permissionError } from "@/lib/team";

// M54: turn a questionnaire's public link on or off (one link per
// questionnaire; it is created the first time it is switched on).
export async function POST(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const denied = await permissionError("send_documents");
  if (denied) return NextResponse.json({ error: denied }, { status: 403 });
  const q = await db.questionnaire.findFirst({ where: { id: params.id, userId: user.id } });
  if (!q) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const body = await req.json().catch(() => ({}));

  const data: { active?: boolean; title?: string } = {};
  if (typeof body.active === "boolean") data.active = body.active;
  if (typeof body.title === "string") data.title = body.title.trim().slice(0, 200);

  const existing = await db.questionnaireLink.findFirst({ where: { userId: user.id, questionnaireId: q.id }, orderBy: { createdAt: "asc" } });
  const link = existing
    ? await db.questionnaireLink.update({ where: { id: existing.id }, data })
    : await db.questionnaireLink.create({
        data: { userId: user.id, questionnaireId: q.id, title: data.title ?? "", active: data.active ?? true },
      });
  return NextResponse.json({ ok: true, link: { token: link.token, active: link.active, title: link.title, submissions: link.submissions } });
}
