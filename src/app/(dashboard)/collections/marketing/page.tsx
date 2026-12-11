import { db } from "@/lib/db";
import { requirePageUser } from "@/lib/auth";
import CampaignListClient from "./campaign-list-client";
import { sendDueCampaigns } from "@/lib/campaigns";

export const dynamic = "force-dynamic";

// GLE-210: Client Gallery > Tools > Marketing > Email Campaigns. Lists the
// account's real campaigns (the same Campaign records Studio > Campaigns uses).
export default async function EmailCampaignsPage() {
  const user = (await requirePageUser());
  await sendDueCampaigns(user.id).catch(() => []);
  const campaigns = await db.campaign.findMany({
    where: { userId: user.id },
    orderBy: { updatedAt: "desc" },
    select: { id: true, name: true, subject: true, status: true, scheduledFor: true, sentAt: true, updatedAt: true, _count: { select: { sends: true } }, sends: { select: { status: true, openedAt: true } } },
  });
  return (
    <CampaignListClient
      campaigns={campaigns.map((c) => ({
        id: c.id,
        name: c.name,
        subject: c.subject,
        status: c.status,
        scheduledFor: c.scheduledFor ? c.scheduledFor.toISOString() : null,
        sentAt: c.sentAt ? c.sentAt.toISOString() : null,
        updatedAt: c.updatedAt.toISOString(),
        recipients: c._count.sends,
        openRate: (() => {
          const sent = c.sends.filter((x) => x.status !== "FAILED").length;
          return sent > 0 ? Math.round((c.sends.filter((x) => x.openedAt).length / sent) * 1000) / 10 : 0;
        })(),
      }))}
    />
  );
}
