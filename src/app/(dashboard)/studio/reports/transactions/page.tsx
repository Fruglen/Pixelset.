import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth";
import { paymentRows } from "@/lib/studio-payments";
import { PaymentsTabs } from "../../payments-tabs";
import { TransactionsClient } from "./transactions-client";

export const dynamic = "force-dynamic";

// Payments > Transactions: every payment, refund and dispute. Refunds are
// started here; card refunds go back through Stripe.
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
