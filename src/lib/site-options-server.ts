import { parseSiteOptions, canRemoveBadge, type SiteOptions } from "./site-options";
import { planFor, WEBSITE_LIMITS, tierLabel } from "./plans";
import { isMemberSession, permissionError } from "./team";

// Website batch 2: validates and merges a site options patch.
//  - hideBadge (W66) needs a paid website plan.
//  - headerCode / footerCode (W58) can only be set by the account owner
//    (never a team member login) on the Website Pro plan, like embed code.
export async function mergeSiteOptionsPatch(
  website: { userId: string; siteOptions: string },
  patch: Record<string, unknown>
): Promise<{ json: string; options: SiteOptions } | { error: string; status: number }> {
  const current = parseSiteOptions(website.siteOptions);
  const next = parseSiteOptions({ ...current, ...patch });
  const plan = await planFor(website.userId);
  if (next.hideBadge && !current.hideBadge && !canRemoveBadge(plan.website)) {
    return { error: "Removing the Pixora badge needs a paid Website plan (Plus or Pro). Upgrade in Settings > Plan.", status: 403 };
  }
  const codeChanged = next.headerCode !== current.headerCode || next.footerCode !== current.footerCode;
  if (codeChanged) {
    if ((await isMemberSession()) || (await permissionError("settings"))) {
      return { error: "Only the account owner can change custom header and footer code.", status: 403 };
    }
    if (!WEBSITE_LIMITS[plan.website].customCode && (next.headerCode || next.footerCode)) {
      return {
        error: `Custom header and footer code needs the Website Pro plan (your plan is ${tierLabel("website", plan.website)}). Upgrade in Settings > Plan.`,
        status: 403,
      };
    }
  }
  return { json: JSON.stringify(next), options: next };
}
