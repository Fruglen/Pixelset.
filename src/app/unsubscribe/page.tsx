import { db } from "@/lib/db";
import { unsubscribeEmail } from "@/lib/subscribers";
import { checkUnsubscribeSig } from "@/lib/sales-emails";

export const dynamic = "force-dynamic";

// Public unsubscribe link carried in every campaign email. New emails use
// /unsubscribe?t=<token> (one per recipient); older ones used
// ?c=<campaignId>&e=<email>. Either way the address is taken off the
// photographer's marketing list and marked on their contact record.
export default async function UnsubscribePage(
  props: { searchParams: Promise<{ c?: string; e?: string; t?: string; u?: string; s?: string }> }
) {
  const searchParams = await props.searchParams;
  let message = "You have been unsubscribed and will no longer receive these emails.";
  let userId = "";
  let email = "";

  if (searchParams.t && /^[\w-]{10,60}$/.test(searchParams.t)) {
    const send = await db.campaignSend.findUnique({ where: { token: searchParams.t }, select: { id: true, email: true, campaign: { select: { userId: true } } } });
    if (send) {
      userId = send.campaign.userId;
      email = send.email;
      await db.campaignSend.update({ where: { id: send.id }, data: { unsubscribedAt: new Date() } });
    }
  } else if (searchParams.u && searchParams.e && searchParams.s) {
    // Complaint fix 1: the signed link in automatic sales emails.
    const e = searchParams.e.trim().toLowerCase();
    if (checkUnsubscribeSig(searchParams.u, e, searchParams.s)) {
      const owner = await db.user.findUnique({ where: { id: searchParams.u }, select: { id: true } });
      if (owner) {
        userId = owner.id;
        email = e;
        // A contact row makes the opt-out stick even for someone who never joined the list.
        const sub = await db.subscriber.findUnique({ where: { userId_email: { userId, email } } });
        if (!sub) await db.subscriber.create({ data: { userId, email, source: "REGISTRATION", status: "UNSUBSCRIBED", unsubscribedAt: new Date() } });
      }
    }
  } else if (searchParams.c && searchParams.e) {
    const campaign = await db.campaign.findUnique({ where: { id: searchParams.c }, select: { userId: true } });
    const e = searchParams.e.trim().toLowerCase();
    // Only an address this campaign was really sent to can be unsubscribed this way.
    const sent = campaign ? await db.campaignSend.findFirst({ where: { campaignId: searchParams.c, email: e }, select: { id: true } }) : null;
    if (campaign && sent) {
      userId = campaign.userId;
      email = e;
      await db.campaignSend.update({ where: { id: sent.id }, data: { unsubscribedAt: new Date() } });
    }
  }

  if (userId && email) {
    await unsubscribeEmail(userId, email);
    const owner = await db.user.findUnique({ where: { id: userId }, select: { marketingUnsubscribeMsg: true } });
    if (owner?.marketingUnsubscribeMsg) message = owner.marketingUnsubscribeMsg;
  }

  return (
    <main className="min-h-screen flex items-center justify-center bg-neutral-50 px-4">
      <div className="max-w-md text-center">
        <h1 className="text-2xl font-semibold text-neutral-900 mb-3">{userId ? "Unsubscribed" : "Link not recognised"}</h1>
        <p className="text-sm text-neutral-600">{userId ? message : "This unsubscribe link is incomplete or out of date, so nothing was changed."}</p>
      </div>
    </main>
  );
}
