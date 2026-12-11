import { requirePageUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { readBusinessProfile, BUSINESS_TYPES } from "@/lib/account-prefs";
import { WorkspaceProfileClient } from "./profile-client";
import { CurrencyPicker } from "./currency-picker";
import { INVOICE_CURRENCIES, cleanCurrency } from "@/lib/invoice-math";

export const dynamic = "force-dynamic";

// GLE-217: Workspace Profile (inventory 2a).
export default async function WorkspaceProfilePage() {
  const user = (await requirePageUser());
  const profile = readBusinessProfile(user.businessProfile);
  // Studio Manager already holds business email/phone for older accounts.
  if (!profile.businessEmail || !profile.phone) {
    const studio = await db.studioProfile.findUnique({ where: { userId: user.id }, select: { businessEmail: true, businessPhone: true } });
    if (studio) {
      profile.businessEmail ||= studio.businessEmail;
      profile.phone ||= studio.businessPhone;
    }
  }
  return (
    <>
    <WorkspaceProfileClient
      initial={{
        businessName: user.businessName,
        website: user.marketingWebsite,
        profile,
        logoUrl: user.brandLogoUrl,
        brandColor: user.brandColor,
        brandAccent: user.brandAccent,
      }}
      businessTypes={BUSINESS_TYPES}
    />
    <CurrencyPicker initial={cleanCurrency(user.currency)} options={INVOICE_CURRENCIES.map((c) => ({ code: c.code, label: c.label }))} />
    </>
  );
}
