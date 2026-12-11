import { db } from "./db";
import { templateById } from "./templates";
import { slugify } from "./utils";
import { publishSite } from "./site-publish";

// Create a website for a user from a template bundle.
export async function createWebsiteForUser(userId: string, opts: { slug: string; templateId: string; logoText: string }) {
  const template = templateById(opts.templateId) ?? templateById("lumen")!;

  let slug = slugify(opts.slug) || "studio";
  let candidate = slug;
  let i = 1;
  while (await db.website.findUnique({ where: { slug: candidate } })) {
    candidate = `${slug}-${++i}`;
  }
  slug = candidate;

  const website = await db.website.create({
    data: {
      userId,
      slug,
      template: template.id,
      palette: template.palette,
      fontTheme: template.fontTheme,
      headerStyle: template.headerStyle,
      logoText: opts.logoText,
      footerText: `© ${new Date().getFullYear()} ${opts.logoText}`.trim(),
    },
  });

  await buildTemplatePages(website.id, template.id);
  // A brand new site goes live as built; from then on edits are drafts until published.
  await publishSite(website.id);
  return website;
}

// Replace the DRAFT page set with a template's bundle (the live site keeps its
// published snapshot until the photographer publishes; blog posts are a separate
// table and survive; SEO fields are preserved for pages of the same type).
export async function applyTemplateToWebsite(websiteId: string, templateId: string) {
  const template = templateById(templateId);
  if (!template) throw new Error("Unknown template");

  const existing = await db.sitePage.findMany({ where: { websiteId, deletedAt: null } });
  const seoByType = new Map(existing.map((p) => [p.type, { seoTitle: p.seoTitle, seoDescription: p.seoDescription }]));

  // Pages in the trash stay there (website batch 2).
  await db.sitePage.deleteMany({ where: { websiteId, deletedAt: null } });
  await buildTemplatePages(websiteId, template.id, seoByType);

  await db.website.update({
    where: { id: websiteId },
    data: {
      template: template.id,
      palette: template.palette,
      fontTheme: template.fontTheme,
      headerStyle: template.headerStyle,
    },
  });
}

async function buildTemplatePages(
  websiteId: string,
  templateId: string,
  seoByType?: Map<string, { seoTitle: string; seoDescription: string }>
) {
  const template = templateById(templateId)!;
  const pages = template.pages();
  const idBySlug = new Map<string, string>();
  for (let order = 0; order < pages.length; order++) {
    const page = pages[order];
    const seo = seoByType?.get(page.type);
    const row = await db.sitePage.create({
      data: {
        websiteId,
        type: page.type,
        title: page.title,
        slug: page.slug,
        order,
        visible: page.visible ?? true,
        blocks: JSON.stringify(page.blocks),
        seoTitle: seo?.seoTitle ?? "",
        seoDescription: seo?.seoDescription ?? "",
        options: JSON.stringify(page.options ?? {}),
      },
    });
    idBySlug.set(page.slug, row.id);
  }
  // Website batch 2 (W18): category sub-pages nest under their parent page.
  for (const page of pages) {
    const parentId = page.parentSlug ? idBySlug.get(page.parentSlug) : undefined;
    const id = idBySlug.get(page.slug);
    if (parentId && id) await db.sitePage.update({ where: { id }, data: { parentId } });
  }
}

/**
 * Website batch 2 (W64): reset the draft site to a template. Current pages go
 * to the trash (restorable), the design returns to the template's look and
 * the header/footer layout options return to their defaults. Settings that
 * are not design (favicon, sharing image, search visibility, image
 * protection, badge, custom code), blog posts, messages, address and domain
 * stay. The live site keeps its published snapshot until the next publish.
 */
export async function resetWebsiteToTemplate(websiteId: string, templateId: string) {
  const template = templateById(templateId);
  if (!template) throw new Error("Unknown template");
  const { trashPage } = await import("./site-trash");
  const { parseSiteOptions, SITE_OPTIONS_DEFAULTS } = await import("./site-options");
  const current = await db.sitePage.findMany({ where: { websiteId, deletedAt: null }, select: { id: true } });
  for (const p of current) await trashPage(websiteId, p.id);
  await buildTemplatePages(websiteId, template.id);
  const website = await db.website.findUniqueOrThrow({ where: { id: websiteId } });
  const opts = parseSiteOptions(website.siteOptions);
  const siteOptions = {
    ...opts,
    headerSticky: SITE_OPTIONS_DEFAULTS.headerSticky,
    menuHeight: SITE_OPTIONS_DEFAULTS.menuHeight,
    menuSpacing: SITE_OPTIONS_DEFAULTS.menuSpacing,
    footerLayout: SITE_OPTIONS_DEFAULTS.footerLayout,
  };
  await db.website.update({
    where: { id: websiteId },
    data: {
      template: template.id,
      palette: template.palette,
      fontTheme: template.fontTheme,
      headerStyle: template.headerStyle,
      spacing: "regular",
      buttonShape: "square",
      arrowStyle: "none",
      animationStyle: "none",
      animationSpeed: "normal",
      fontDisplay: "",
      fontBody: "",
      siteOptions: JSON.stringify(siteOptions),
      activeDraftId: "",
      templateChosen: true,
    },
  });
  return { template, trashed: current.length };
}
