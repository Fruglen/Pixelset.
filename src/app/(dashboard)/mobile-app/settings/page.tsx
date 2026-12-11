import { requirePageUser } from "@/lib/auth";
import { getStudioProfile } from "@/lib/studio";
import { GALLERY_LIMITS, parsePlan } from "@/lib/plans";
import MobileSettingsClient from "./mobile-settings-client";

export const dynamic = "force-dynamic";

// GLE-218: Mobile Gallery App > Settings (inventory §7d): Profile / Branding.
// Profile reuses the account fields (business name, website) and the Studio
// business profile (email, phone); Branding reuses the account brand logo.
export default async function MobileAppSettingsPage(props: { searchParams?: Promise<{ tab?: string }> }) {
  const searchParams = await props.searchParams;
  const user = (await requirePageUser());
  const profile = await getStudioProfile(user.id);
  const limits = GALLERY_LIMITS[parsePlan(user.plan).gallery];
  return (
    <MobileSettingsClient
      initialTab={searchParams?.tab === "branding" ? "branding" : "profile"}
      profile={{
        businessName: user.businessName,
        businessEmail: profile.businessEmail,
        website: user.marketingWebsite,
        phone: profile.businessPhone,
      }}
      logoUrl={user.brandLogoUrl}
      brandingOn={!limits.removeBranding}
    />
  );
}
