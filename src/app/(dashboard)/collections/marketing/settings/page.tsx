import { requirePageUser } from "@/lib/auth";
import { getStudioProfile } from "@/lib/studio";
import MarketingSettingsClient from "./marketing-settings-client";

export const dynamic = "force-dynamic";

// GLE-210: Marketing > Settings. Sender + footer fields are the account's
// existing business details (shared with Studio Manager); Website and the
// unsubscribe message are stored on the account.
export default async function MarketingSettingsPage() {
  const user = (await requirePageUser());
  const profile = await getStudioProfile(user.id);
  return (
    <MarketingSettingsClient
      initial={{
        fromName: user.businessName || user.name,
        fromEmail: user.mailFrom,
        replyTo: profile.businessEmail || user.email,
        address: profile.businessAddress,
        phone: profile.businessPhone,
        website: user.marketingWebsite,
        unsubscribeMsg: user.marketingUnsubscribeMsg,
      }}
    />
  );
}
