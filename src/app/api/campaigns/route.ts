import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth";
import { permissionError } from "@/lib/team";
import { CAMPAIGN_KINDS, validAudience } from "@/lib/campaigns";
import { campaignAllowance } from "@/lib/plans";

// Fix batch 2026-11-20: email campaigns, list + create.
export async function GET() {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const [campaigns, allowance] = await Promise.all([
    db.campaign.findMany({
      where: { userId: user.id },
      orderBy: { createdAt: "desc" },
      include: { _count: { select: { sends: true } } },
    }),
    campaignAllowance(user.id),
  ]);
  return NextResponse.json({
    campaigns,
    allowance: { limit: allowance.limit, used: allowance.used, remaining: allowance.remaining },
  });
}

export async function POST(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const denied = await permissionError("send_documents");
  if (denied) return NextResponse.json({ error: denied }, { status: 403 });
  const body = await req.json().catch(() => ({}));
  const name = typeof body.name === "string" ? body.name.trim().slice(0, 120) : "";
  if (!name) return NextResponse.json({ error: "Give the campaign a name" }, { status: 400 });
  const kind = CAMPAIGN_KINDS.some((k) => k.id === body.kind) ? body.kind : "CUSTOM";
  const audience = validAudience(body.audience) ? body.audience : "OPT_INS";
  // GLE-225: a future scheduledFor parks the campaign as SCHEDULED; the
  // immediate-send path refuses SCHEDULED campaigns until the time passes.
  const scheduledFor = body.scheduledFor ? new Date(body.scheduledFor) : null;
  const scheduled = scheduledFor && !isNaN(scheduledFor.getTime()) && scheduledFor.getTime() > Date.now();
  const campaign = await db.campaign.create({
    data: {
      userId: user.id,
      name,
      kind,
      audience,
      subject: typeof body.subject === "string" ? body.subject.slice(0, 200) : "",
      body: typeof body.body === "string" ? body.body.slice(0, 20000) : "",
      coverImageUrl: typeof body.coverImageUrl === "string" && (/^https?:\/\/[^\s"<>]+$/i.test(body.coverImageUrl.trim()) || /^\/(uploads|api\/preview)\/[^\s"<>]+$/.test(body.coverImageUrl.trim())) ? body.coverImageUrl.trim().slice(0, 500) : "",
      buttonLabel: typeof body.buttonLabel === "string" ? body.buttonLabel.trim().slice(0, 60) : "",
      buttonUrl: typeof body.buttonUrl === "string" && /^https?:\/\/[^\s"<>]+$/i.test(body.buttonUrl.trim()) ? body.buttonUrl.trim().slice(0, 500) : "",
      scheduledFor: scheduled ? scheduledFor : null,
      status: scheduled ? "SCHEDULED" : "DRAFT",
    },
  });
  return NextResponse.json({ campaign });
}
