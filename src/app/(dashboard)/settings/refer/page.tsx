import { requirePageUser } from "@/lib/auth";
import { ensureReferralCode, referralSummary } from "@/lib/referrals";
import { ReferClient } from "./refer-client";

export const dynamic = "force-dynamic";

// GLE-217: Refer a Friend. Plans build 2026-12-11 (P20): the link now carries
// a real code that sign-up remembers, and the numbers below are real.
export default async function ReferPage() {
  const user = (await requirePageUser());
  const appUrl = (process.env.NEXT_PUBLIC_APP_URL || "https://pixelset.onrender.com").replace(/\/$/, "");
  const code = await ensureReferralCode(user);
  const link = `${appUrl}/signup?ref=${encodeURIComponent(code)}`;
  const summary = await referralSummary(user.id);
  return <ReferClient link={link} summary={summary} creditsReady={!!process.env.STRIPE_SECRET_KEY} />;
}
