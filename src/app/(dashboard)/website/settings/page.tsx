import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { SiteSettingsClient } from "./settings-client";
import { aRecordTarget, cnameTarget, isApex, siteRootDomain } from "@/lib/site-domains";
import { instagramSource } from "@/lib/instagram";
import { siteExt } from "@/lib/site-ext";
import { geminiConfigured } from "@/lib/gemini";
import { parseSiteOptions } from "@/lib/site-options";
import { SiteExtrasSettings } from "../design/site-options-client";
import { ResetWebsiteCard } from "./reset-client";
import { TEMPLATES } from "@/lib/templates";
import { planFor, WEBSITE_LIMITS, tierLabel } from "@/lib/plans";
import { isMemberSession } from "@/lib/team";

export const dynamic = "force-dynamic";

export default async function WebsiteSettingsPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  const website = await db.website.findUnique({ where: { userId: user.id } });
  if (!website) redirect("/website");
  const ext = siteExt(website);
  // Website batch 2: custom code is owner only and on Website Pro.
  const plan = await planFor(user.id);
  const member = await isMemberSession();
  const proCode = WEBSITE_LIMITS[plan.website].customCode;
  const codeNote = member
    ? "Only the account owner can change custom code."
    : `Custom code needs the Website Pro plan (your plan is ${tierLabel("website", plan.website)}).`;

  return (
    <>
    <SiteSettingsClient
      website={{
        slug: website.slug,
        customDomain: website.customDomain,
        published: website.published,
        footerText: website.footerText,
        socialInstagram: website.socialInstagram,
        socialFacebook: website.socialFacebook,
        socialPinterest: website.socialPinterest,
        gaId: ext.gaId,
        fbPixelId: ext.fbPixelId,
        cookieBannerEnabled: ext.cookieBannerEnabled,
        cookieBannerText: ext.cookieBannerText,
        sitePassword: ext.sitePassword,
        aiConnected: geminiConfigured(),
      }}
      domain={{
        status: website.domainStatus,
        note: website.domainNote,
        token: website.domainToken,
        checkedAt: website.domainCheckedAt ? website.domainCheckedAt.toISOString() : null,
        apex: !!website.customDomain && isApex(website.customDomain),
        cnameTarget: cnameTarget(),
        aRecord: aRecordTarget(),
        rootDomain: siteRootDomain(),
      }}
      instagramSource={instagramSource(website)}
    />
    <div className="space-y-6 max-w-xl mt-6">
      <SiteExtrasSettings initial={parseSiteOptions(website.siteOptions)} canEditCode={!member && proCode} codeNote={codeNote} />
      <ResetWebsiteCard templates={TEMPLATES.map((t) => ({ id: t.id, name: t.name, family: t.family }))} current={website.template} />
    </div>
    </>
  );
}
