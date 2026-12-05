import { db } from "@/lib/db";

export const dynamic = "force-dynamic";

// GLE-225: public unsubscribe link carried in every campaign email
// (/unsubscribe?c=<campaignId>&e=<email>). Records the unsubscribe on the
// owner's Contact record so Marketing > Contacts > Unsubscribed shows it,
// and shows the owner's configured unsubscribe message.
export default async function UnsubscribePage({ searchParams }: { searchParams: { c?: string; e?: string } }) {
  const email = (searchParams.e || "").trim().toLowerCase();
  let message = "You have been unsubscribed and will no longer receive these emails.";

  const campaign = searchParams.c
    ? await db.campaign.findUnique({ where: { id: searchParams.c }, select: { userId: true } })
    : null;

  if (campaign && email) {
    await db.contact.updateMany({
      where: { userId: campaign.userId, email, unsubscribedAt: null },
      data: { unsubscribedAt: new Date() },
    });
    const owner = await db.user.findUnique({
      where: { id: campaign.userId },
      select: { marketingUnsubscribeMsg: true },
    });
    if (owner?.marketingUnsubscribeMsg) message = owner.marketingUnsubscribeMsg;
  }

  return (
    <main className="min-h-screen flex items-center justify-center bg-neutral-50 px-4">
      <div className="max-w-md text-center">
        <h1 className="text-2xl font-semibold text-neutral-900 mb-3">Unsubscribed</h1>
        <p className="text-sm text-neutral-600">{campaign && email ? message : "This unsubscribe link is incomplete, so nothing was changed."}</p>
      </div>
    </main>
  );
}
