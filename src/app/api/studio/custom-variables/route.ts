import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth";
import { getStudioProfile } from "@/lib/studio";
import { normalizeCustomVariables, parseCustomVariables } from "@/lib/contract-vars";

// M60: the photographer's custom document variables ({{custom.key}}).
export async function GET() {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const profile = await getStudioProfile(user.id);
  return NextResponse.json({ variables: parseCustomVariables(profile.customVariablesJson) });
}

export async function PUT(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const body = await req.json().catch(() => ({}));
  if (!Array.isArray(body.variables)) return NextResponse.json({ error: "Send a list of variables" }, { status: 400 });
  const variables = normalizeCustomVariables(body.variables);
  await getStudioProfile(user.id);
  await db.studioProfile.update({ where: { userId: user.id }, data: { customVariablesJson: JSON.stringify(variables) } });
  return NextResponse.json({ ok: true, variables });
}
