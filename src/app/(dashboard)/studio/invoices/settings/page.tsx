import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { getStudioProfile } from "@/lib/studio";
import { cleanCurrency, cleanTerms, parseStudioFields } from "@/lib/invoice-math";
import { deliveryState } from "@/lib/invoices";
import { PaymentsTabs } from "../../payments-tabs";
import { InvoiceSettingsClient } from "./invoice-settings-client";

export const dynamic = "force-dynamic";

export default async function InvoiceSettingsPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  const profile = await getStudioProfile(user.id);
  const rates = await db.studioTaxRate.findMany({ where: { userId: user.id }, orderBy: [{ order: "asc" }, { createdAt: "asc" }] });
  return (
    <>
      <PaymentsTabs />
      <InvoiceSettingsClient
        initial={{
          currency: cleanCurrency(profile.invoiceCurrency),
          terms: cleanTerms(profile.invoiceTerms),
          fields: parseStudioFields(profile.invoiceFieldsJson),
          taxRates: rates.map((r) => ({ id: r.id, name: r.name, ratePct: r.ratePct, isDefault: r.isDefault })),
        }}
        legacyTaxId={profile.taxId}
        timezone={user.timezone || "America/Chicago"}
        delivery={await deliveryState(user.id)}
      />
    </>
  );
}
