import Link from "next/link";
import { ADD_ON_PRICES, PLAN_PRICE_CENTS, PLAN_STORAGE_LABEL } from "@/lib/pricing";
import { requirePageUser } from "@/lib/auth";
import { GALLERY_TIERS, PAID_TIERS, STUDIO_TIERS, WEBSITE_TIERS, isFreePlan, parsePlan } from "@/lib/plans";
import { getBillingState, stripeBillingConnected } from "@/lib/billing";
import { PlanSwitcher } from "./plan-switcher";
import { SubscriptionCard } from "./subscription-card";
import { AddOnsCard } from "./addons-card";

export const dynamic = "force-dynamic";

export default async function PlanSettingsPage() {
  const user = (await requirePageUser());
  const plan = (await getBillingState(user.id)) ?? parsePlan(user.plan);
  return (
    <div className="space-y-6">
      <PlanSwitcher
        initial={plan}
        options={{ gallery: GALLERY_TIERS, website: WEBSITE_TIERS, studio: STUDIO_TIERS }}
        unlocks={{ studioPro: ["retainers collected at booking", "manual approval of booking requests"] }}
      />
      <SubscriptionCard
        initialTiers={{ gallery: plan.gallery, website: plan.website, studio: plan.studio }}
        billing={plan.billing}
        paidTiers={PAID_TIERS}
        planPrice={{ monthly: PLAN_PRICE_CENTS, annual: PLAN_PRICE_CENTS * 12 }}
        stripeConnected={stripeBillingConnected()}
      />
      <AddOnsCard initial={plan.billing.addOns} prices={ADD_ON_PRICES} galleryTier={plan.gallery} />
      <div className="card p-5 flex items-center justify-between gap-4 flex-wrap">
        <div>
          <h2 className="font-medium">Studio Manager Volume plans and account security</h2>
          <p className="text-sm text-neutral-500 mt-1">
            Volume plans ($48, $64 and $96 a month, billed annually) add IP whitelisting and unlimited login
            sessions. Manage the allowlist and your signed in sessions on the security page. Bandwidth is not
            metered for any account in Pixora, so volume plans carry no bandwidth restriction to lift.
          </p>
        </div>
        <Link href="/settings/security" className="btn-secondary shrink-0">
          Open security settings
        </Link>
      </div>
      <div className="card p-5 flex items-center justify-between gap-4 flex-wrap">
        <div>
          <h2 className="font-medium">
            Current plan: <span className="font-display">{isFreePlan(plan) ? "Free" : "Pixora"}</span>
          </h2>
          <p className="text-sm text-neutral-600 mt-1">
            Pixora is one plan at ${PLAN_PRICE_CENTS / 100} a month with {PLAN_STORAGE_LABEL} of storage and every
            feature included.
          </p>
        </div>
        <Link href="/pricing" target="_blank" className="btn-secondary shrink-0">
          View the pricing page
        </Link>
      </div>
    </div>
  );
}
