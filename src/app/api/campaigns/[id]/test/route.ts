import { NextRequest, NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { permissionError } from "@/lib/team";
import { sendTestCampaign } from "@/lib/campaigns";
import { resendConnected } from "@/lib/mailer";

// Gallery build 2026-12-11 (G105): send one test copy of a campaign.
export async function POST(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const denied = await permissionError("send_documents");
  if (denied) return NextResponse.json({ error: denied }, { status: 403 });
  const body = await req.json().catch(() => ({}));
  const out = await sendTestCampaign(user.id, params.id, typeof body.to === "string" && body.to.trim() ? body.to : undefined);
  if (!out.ok) return NextResponse.json({ error: out.error }, { status: out.status });
  return NextResponse.json({
    ok: true,
    to: out.to,
    delivered: out.delivered,
    message: out.delivered
      ? `Test sent to ${out.to}.`
      : resendConnected()
        ? `The test to ${out.to} was not delivered.`
        : `No email service is connected yet, so the test to ${out.to} was not sent. Connect email in Settings to send real tests.`,
  });
}
