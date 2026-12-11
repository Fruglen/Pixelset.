import { db } from "./db";
import { createWebsiteForUser } from "./site-service";
import { DEFAULT_BILLING, serializePlan } from "./plans";
import { STARTER_CONTRACT_TEMPLATES } from "./contract-templates";
import { DEFAULT_INVITE_SUBJECT, DEFAULT_INVITE_BODY } from "./invites";
import { recordReferral } from "./referrals";

// Plans build 2026-12-11: one way to open a photographer account, used by the
// sign-up form and by Sign in with Apple, so both get the same starter site,
// templates and referral credit.
export async function createPhotographerAccount(input: {
  name: string;
  businessName?: string;
  email: string;
  passwordHash: string;
  appleSub?: string;
  referralCode?: string;
}): Promise<{ user: { id: string; teamOwnerId: string | null; totpEnabledAt: Date | null }; subdomain: string }> {
  const name = input.name;
  const businessName = input.businessName;
  const normalized = input.email;
  const user = await db.user.create({
    data: {
      email: normalized,
      name: name.trim(),
      businessName: typeof businessName === "string" ? businessName.trim() : "",
      watermarkText: typeof businessName === "string" && businessName.trim() ? businessName.trim() : name.trim(),
      passwordHash: input.passwordHash,
      ...(input.appleSub ? { appleSub: input.appleSub } : {}),
      // Night build (Pricing lane): new accounts start on the Free plans, so
      // the researched caps and paywall unlocks are real from day one. The
      // seeded demo account keeps its top tiers.
      plan: serializePlan({ gallery: "free", website: "free", studio: "free", billing: DEFAULT_BILLING, security: { ipAllowlist: [] } }),
    },
  });
  // Phase 5B platform: sign up issues a free subdomain right away. A starter
  // website (default template, published) reserves <slug>.<SITE_ROOT_DOMAIN>,
  // which the host based routing in src/middleware.ts serves. The website setup
  // checklist then asks the photographer to pick their template.
  let subdomain = "";
  try {
    const label = (typeof businessName === "string" && businessName.trim()) || name.trim();
    const site = await createWebsiteForUser(user.id, { slug: label, templateId: "lumen", logoText: label });
    subdomain = site.slug;
    await db.website.update({ where: { id: site.id }, data: { templateChosen: false } });
  } catch {
    // the account still works without a site; the Website area offers to create one
  }

  // GLE-193: Seed starter contract templates for new accounts
  try {
    for (const starter of STARTER_CONTRACT_TEMPLATES) {
      await db.contractTemplate.create({
        data: { userId: user.id, name: starter.name, body: starter.body },
      });
    }
  } catch {
    // contracts still work without templates
  }

  // GLE-193: Seed gallery email templates (invite starters)
  try {
    await db.galleryEmailTemplate.createMany({
      data: [
        { userId: user.id, name: "Gallery Ready", subject: DEFAULT_INVITE_SUBJECT, body: DEFAULT_INVITE_BODY },
        {
          userId: user.id,
          name: "Download Reminder",
          subject: "Don't forget to download: {gallery_name}",
          body: `Hi {client_name},

Just a reminder that your gallery "{gallery_name}" is ready for you. Don't miss out on downloading your favorite images!

{gallery_link}

{business_name}`,
        },
      ],
    });
  } catch {
    // gallery invites still work without templates
  }

  if (input.referralCode) await recordReferral(user.id, input.referralCode).catch(() => false);
  return { user, subdomain };
}
