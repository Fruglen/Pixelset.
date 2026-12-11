import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth";
import { permissionError } from "@/lib/team";
import { resetWebsiteToTemplate } from "@/lib/site-service";
import { templateById } from "@/lib/templates";

// Website batch 2 (W64): reset the draft website to a template.
// Body: { templateId, confirm: "RESET" }.
export async function POST(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const denied = await permissionError("settings");
  if (denied) return NextResponse.json({ error: denied }, { status: 403 });
  const website = await db.website.findUnique({ where: { userId: user.id } });
  if (!website) return NextResponse.json({ error: "No website" }, { status: 404 });
  const body = await req.json().catch(() => ({}));
  if (String(body.confirm ?? "").trim().toUpperCase() !== "RESET") {
    return NextResponse.json({ error: "Type RESET to confirm" }, { status: 400 });
  }
  const templateId = String(body.templateId ?? "");
  if (!templateById(templateId)) return NextResponse.json({ error: "Choose a template" }, { status: 400 });
  const res = await resetWebsiteToTemplate(website.id, templateId);
  return NextResponse.json({ ok: true, templateName: res.template.name, trashed: res.trashed });
}
