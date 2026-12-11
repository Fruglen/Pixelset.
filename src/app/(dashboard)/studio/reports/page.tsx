import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth";
import { outstandingCents, paymentRows } from "@/lib/studio-payments";
import { PaymentsTabs } from "../payments-tabs";
import { PaymentsClient } from "./payments-client";

export const dynamic = "force-dynamic";

// GLE-216: Payments > Reports ("Payment Summary"). Payment links moved to
// /studio/reports/links; transactions and payouts have their own views.
export default async function StudioPaymentsReportsPage(props: { searchParams: Promise<{ from?: string; to?: string }> }) {
  const searchParams = await props.searchParams;
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  const [rows, outstanding] = await Promise.all([paymentRows(user.id), outstandingCents(user.id)]);
  return (
    <>
      <PaymentsTabs />
      <PaymentsClient view="report" rows={rows} outstandingCents={outstanding} from={searchParams.from ?? ""} to={searchParams.to ?? ""} links={[]} />
    </>
  );
}
