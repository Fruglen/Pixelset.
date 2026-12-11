import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth";
import { duplicateName, TEMPLATE_LIMITS, validateTemplateInput } from "@/lib/email-templates";

// M72: the photographer's saved email templates (free form, with smart fields).
export async function GET() {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const templates = await db.studioEmailTemplate.findMany({ where: { userId: user.id }, orderBy: [{ category: "asc" }, { name: "asc" }] });
  return NextResponse.json({ templates });
}

// Create a template, or duplicate one with { duplicateOf: id }.
export async function POST(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const body = await req.json().catch(() => ({}));
  const count = await db.studioEmailTemplate.count({ where: { userId: user.id } });
  if (count >= TEMPLATE_LIMITS.perUser) return NextResponse.json({ error: `You can keep up to ${TEMPLATE_LIMITS.perUser} email templates` }, { status: 400 });

  if (typeof body.duplicateOf === "string") {
    const src = await db.studioEmailTemplate.findFirst({ where: { id: body.duplicateOf, userId: user.id } });
    if (!src) return NextResponse.json({ error: "Not found" }, { status: 404 });
    const names = (await db.studioEmailTemplate.findMany({ where: { userId: user.id }, select: { name: true } })).map((t) => t.name);
    const copy = await db.studioEmailTemplate.create({
      data: { userId: user.id, name: duplicateName(src.name, names), subject: src.subject, body: src.body, category: src.category },
    });
    return NextResponse.json({ template: copy });
  }

  const v = validateTemplateInput(body);
  if ("error" in v) return NextResponse.json({ error: v.error }, { status: 400 });
  const t = await db.studioEmailTemplate.create({
    data: { userId: user.id, name: v.data.name!, subject: v.data.subject ?? "", body: v.data.body!, category: v.data.category ?? "GENERAL" },
  });
  return NextResponse.json({ template: t });
}
