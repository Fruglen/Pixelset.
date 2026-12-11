import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth";
import { permissionError } from "@/lib/team";
import { CAMPAIGN_KINDS, validAudience } from "@/lib/campaigns";

const cleanUrl = (v: string, allowLocal: boolean) => {
  const u = v.trim().slice(0, 500);
  return /^https?:\/\/[^\s"<>]+$/i.test(u) || (allowLocal && /^\/(uploads|api\/preview)\/[^\s"<>]+$/.test(u)) ? u : "";
};

// Fix batch 2026-11-20: one campaign, read + edit (drafts only) + delete, with its per recipient send log.
export async function GET(_req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const campaign = await db.campaign.findFirst({
    where: { id: params.id, userId: user.id },
    include: { sends: { orderBy: { createdAt: "asc" } } },
  });
  if (!campaign) return NextResponse.json({ error: "Not found" }, { status: 404 });
  return NextResponse.json({ campaign });
}

export async function PATCH(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const denied = await permissionError("send_documents");
  if (denied) return NextResponse.json({ error: denied }, { status: 403 });
  const campaign = await db.campaign.findFirst({ where: { id: params.id, userId: user.id } });
  if (!campaign) return NextResponse.json({ error: "Not found" }, { status: 404 });
  if (campaign.status === "SENT") return NextResponse.json({ error: "Sent campaigns cannot be edited" }, { status: 409 });
  const body = await req.json().catch(() => ({}));
  const data: Record<string, unknown> = {};
  if (typeof body.name === "string" && body.name.trim()) data.name = body.name.trim().slice(0, 120);
  if (typeof body.subject === "string") data.subject = body.subject.slice(0, 200);
  if (typeof body.body === "string") data.body = body.body.slice(0, 20000);
  if (CAMPAIGN_KINDS.some((k) => k.id === body.kind)) data.kind = body.kind;
  // Gallery build 2026-12-11 (G105): cover image and button.
  if (typeof body.coverImageUrl === "string") data.coverImageUrl = cleanUrl(body.coverImageUrl, true);
  if (typeof body.buttonLabel === "string") data.buttonLabel = body.buttonLabel.trim().slice(0, 60);
  if (typeof body.buttonUrl === "string") data.buttonUrl = cleanUrl(body.buttonUrl, false);
  if (body.audience !== undefined) {
    if (!validAudience(body.audience)) return NextResponse.json({ error: "Unknown recipient source" }, { status: 400 });
    data.audience = body.audience;
  }
  // GLE-225: scheduling — a future time parks the campaign as SCHEDULED,
  // clearing it (or a time in the past) returns it to DRAFT.
  if ("scheduledFor" in body) {
    const when = body.scheduledFor ? new Date(body.scheduledFor) : null;
    const scheduled = when && !isNaN(when.getTime()) && when.getTime() > Date.now();
    data.scheduledFor = scheduled ? when : null;
    data.status = scheduled ? "SCHEDULED" : "DRAFT";
  }
  const updated = await db.campaign.update({ where: { id: campaign.id }, data });
  return NextResponse.json({ campaign: updated });
}

export async function DELETE(_req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const denied = await permissionError("delete");
  if (denied) return NextResponse.json({ error: denied }, { status: 403 });
  const campaign = await db.campaign.findFirst({ where: { id: params.id, userId: user.id } });
  if (!campaign) return NextResponse.json({ error: "Not found" }, { status: 404 });
  await db.campaign.delete({ where: { id: campaign.id } });
  return NextResponse.json({ ok: true });
}
