import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth";
import { paymentRows } from "@/lib/studio-payments";
import { PaymentsTabs } from "../../payments-tabs";
import { TransactionsClient } from "./transactions-client";

export const dynamic = "force-dynamic";

// GLE-216: Payments > Transactions (inventory §6e). Reads the existing studio
// payment ledger (photographer-confirmed invoice instalments, retainers,
// payment links, refunds). Read-only: nothing here changes payment status.
export default async function StudioTransactionsPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  const rows = await paymentRows(user.id);
  return (
    <>
      <PaymentsTabs />
      <TransactionsClient rows={rows} />
    </>
  );
}
