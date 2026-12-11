import Link from "next/link";
import { ADD_ON_PRICES, PLAN_PRICE_CENTS, PLAN_STORAGE_LABEL } from "@/lib/pricing";
import { requirePageUser } from "@/lib/auth";
import { GALLERY_TIERS, PAID_TIERS, STUDIO_TIERS, WEBSITE_TIERS, STUDIO_LIMITS, campaignAllowance, effectiveGalleryLimits, fmtLimit, isFreePlan, parsePlan, videoHoursUsed } from "@/lib/plans";
import { formatStorage, storageUsage } from "@/lib/storage-meter";
import { db } from "@/lib/db";
import { getBillingState, stripeBillingConnected } from "@/lib/billing";
import { PlanSwitcher } from "./plan-switcher";
import { approxInCurrency, usdRates } from "@/lib/fx";
import { SubscriptionCard } from "./subscription-card";
import { AddOnsCard } from "./addons-card";

export const dynamic = "force-dynamic";

export default async function PlanSettingsPage() {
  const user = (await requirePageUser());
  const plan = (await getBillingState(user.id)) ?? parsePlan(user.plan);
  const [usage, sends, video, limits, sessionTypes] = await Promise.all([
    storageUsage(user.id),
    campaignAllowance(user.id),
    videoHoursUsed(user.id),
    effectiveGalleryLimits(user.id),
    db.sessionType.count({ where: { userId: user.id } }),
  ]);
  const sessionLimit = STUDIO_LIMITS[plan.studio].sessionTypes;
  // Complaint fix 5: plan prices in the photographer's own currency, as an estimate.
  const fx = user.currency && user.currency !== "USD" ? await usdRates() : null;
  const localPrice = approxInCurrency(PLAN_PRICE_CENTS, user.currency, fx?.rates ?? null);
  const localStorage = approxInCurrency(ADD_ON_PRICES.storageBlock, user.currency, fx?.rates ?? null);
  const meters = [
    { label: "Storage", used: formatStorage(usage.usedBytes), limit: formatStorage(usage.limitBytes), pct: usage.percent, href: "/collections/storage" },
    { label: "Campaign emails this month", used: sends.used.toLocaleString("en-US"), limit: sends.limit.toLocaleString("en-US"), pct: sends.limit > 0 ? Math.min(100, Math.round((sends.used / sends.limit) * 100)) : 100, href: "/studio/campaigns" },
    { label: "Video", used: `${video.toFixed(1)} h`, limit: limits.limits.videoHours > 0 ? `${limits.limits.videoHours} h` : "not included", pct: limits.limits.videoHours > 0 ? Math.min(100, Math.round((video / limits.limits.videoHours) * 100)) : 0, href: "/collections/storage" },
    { label: "Session types", used: String(sessionTypes), limit: fmtLimit(sessionLimit), pct: Number.isFinite(sessionLimit) ? Math.min(100, Math.round((sessionTypes / sessionLimit) * 100)) : 0, href: "/studio" },
  ];
  return (
    <div className="space-y-6">
      <div className="card p-5" data-testid="plan-usage">
        <h2 className="font-medium">What you are using</h2>
        <p className="text-sm text-neutral-500 mt-1">Your limits on the {isFreePlan(plan) ? "Free" : "Pixora"} plan, with any add-ons counted in.</p>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mt-4">
          {meters.map((m) => (
            <Link key={m.label} href={m.href} className="rounded-lg bg-neutral-50 p-3 block min-h-[44px]">
              <p className="text-sm text-neutral-500">{m.label}</p>
              <p className="text-sm"><span className="font-medium">{m.used}</span> of {m.limit}</p>
              <div className="h-2 rounded-full bg-neutral-200 mt-2 overflow-hidden">
                <div className={`h-full ${m.pct >= 100 ? "bg-red-500" : m.pct >= 90 ? "bg-amber-500" : "bg-brand-500"}`} style={{ width: `${m.pct}%` }} />
              </div>
            </Link>
          ))}
        </div>
      </div>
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
      <AddOnsCard
        initial={plan.billing.addOns}
        prices={ADD_ON_PRICES}
        galleryTier={plan.gallery}
        storage={{ used: formatStorage(usage.usedBytes), limit: formatStorage(usage.limitBytes), planLabel: isFreePlan(plan) ? "3 GB" : PLAN_STORAGE_LABEL, percent: usage.percent }}
      />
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
            feature included. Extra storage is ${ADD_ON_PRICES.storageBlock / 100} a month per 1 TB.
          </p>
          {localPrice && (
            <p className="text-sm text-neutral-600 mt-1" data-testid="plan-local-price">
              In {user.currency} that is {localPrice} a month{localStorage ? `, and ${localStorage} per extra 1 TB` : ""}. Billing is in US dollars, so your bank may show a slightly different amount{fx?.date ? ` (rate of ${fx.date})` : ""}.
            </p>
          )}
        </div>
        <Link href="/pricing" target="_blank" className="btn-secondary shrink-0">
          View the pricing page
        </Link>
      </div>
    </div>
  );
}
