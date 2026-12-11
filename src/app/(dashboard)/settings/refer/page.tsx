import { requirePageUser } from "@/lib/auth";
import { referralSlug } from "@/lib/account-prefs";
import { ReferClient } from "./refer-client";

export const dynamic = "force-dynamic";

// GLE-217: Refer a Friend (inventory 2d). There is no referral model yet, so the
// stats are honest zeros until referral tracking exists.
export default async function ReferPage() {
  const user = (await requirePageUser());
  const appUrl = (process.env.NEXT_PUBLIC_APP_URL || "https://pixelset.onrender.com").replace(/\/$/, "");
  const link = `${appUrl}/?referral=${encodeURIComponent(referralSlug(user))}`;
  return <ReferClient link={link} />;
}
