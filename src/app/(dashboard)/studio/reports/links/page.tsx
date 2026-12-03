import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { PaymentsTabs } from "../../payments-tabs";
import { PaymentsClient } from "../payments-client";

export const dynamic = "force-dynamic";

// GLE-216: Payments > Payment Links (inventory §6e). Same data and API as the
// former payment-links section of /studio/reports.
export default async function StudioPaymentLinksPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  const [links, ledger] = await Promise.all([
    db.paymentLink.findMany({ where: { userId: user.id }, orderBy: { createdAt: "desc" } }),
    db.studioPayment.groupBy({ by: ["sourceId"], where: { userId: user.id, source: "PAYMENT_LINK" }, _sum: { amountCents: true }, _count: true }),
  ]);
  return (
    <>
      <PaymentsTabs />
      <PaymentsClient
        view="links"
        rows={[]}
        outstandingCents={0}
        from=""
        to=""
        links={links.map((l) => {
          const g = ledger.find((x) => x.sourceId === l.id);
          return {
            id: l.id,
            title: l.title,
            description: l.description,
            amountCents: l.amountCents,
            token: l.token,
            active: l.active,
            payments: g?._count ?? 0,
            collectedCents: g?._sum.amountCents ?? 0,
          };
        })}
      />
    </>
  );
}
