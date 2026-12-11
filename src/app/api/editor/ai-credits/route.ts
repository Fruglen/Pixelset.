import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { geminiConfigured } from "@/lib/gemini";
import { getCredits } from "@/lib/editor/server";

export const runtime = "nodejs";

// Generative AI credits used this month (UTC) and the monthly limit
// (EDITOR_AI_CREDITS, default 500). Owner only.
export async function GET() {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const { used, limit } = await getCredits(user.id);
  return NextResponse.json({ used, limit, connected: geminiConfigured() });
}
