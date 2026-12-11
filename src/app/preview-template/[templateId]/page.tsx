import { redirect, notFound } from "next/navigation";
import { getCurrentUser } from "@/lib/auth";
import { templateById } from "@/lib/templates";
import { SiteShell, SitePageBlocks } from "@/components/site/page-shell";
import type { SiteWithPages } from "@/lib/site-data";

export const dynamic = "force-dynamic";

export default async function PreviewTemplatePage(props: { params: Promise<{ templateId: string }> }) {
  const params = await props.params;
  const user = await getCurrentUser();
  if (!user) redirect("/login");

  const template = templateById(params.templateId);
  if (!template) notFound();

  const pages = template.pages();
  const home = pages.find((p) => p.type === "HOME") ?? pages[0];
  if (!home) notFound();

  // Build a synthetic SiteWithPages object for rendering without DB writes.
  const syntheticPages = pages.map((p, i) => ({
    id: `preview-${template.id}-${i}`,
    type: p.type,
    title: p.title,
    slug: p.slug,
    order: i,
    visible: p.visible !== false,
    blocks: JSON.stringify(p.blocks),
    seoTitle: "",
    seoDescription: "",
    // Website batch 2: category sub-pages nest under their parent in the menu.
    parentId: p.parentSlug ? `preview-${template.id}-${pages.findIndex((x) => x.slug === p.parentSlug)}` : "",
    options: JSON.stringify(p.options ?? {}),
  }));

  const website: SiteWithPages = {
    id: `preview-${template.id}`,
    userId: user.id,
    user: { id: user.id, name: user.name ?? "", businessName: user.businessName ?? "", brandLogoUrl: user.brandLogoUrl ?? "" },
    slug: "preview",
    template: template.id,
    palette: template.palette,
    fontTheme: template.fontTheme,
    headerStyle: template.headerStyle,
    logoText: `${template.name} Studio`,
    logoUrl: "",
    tagline: template.tagline,
    footerText: "",
    socialInstagram: "",
    socialFacebook: "",
    socialPinterest: "",
    customDomain: "",
    published: false,
    publishedSnapshot: "",
    publishedAt: null,
    spacing: "regular",
    buttonShape: "square",
    arrowStyle: "none",
    instagramToken: "",
    domainStatus: "NONE",
    domainToken: "",
    domainCheckedAt: null,
    domainNote: "",
    templateChosen: true,
    createdAt: new Date(),
    updatedAt: new Date(),
    gaId: "",
    fbPixelId: "",
    cookieBannerEnabled: false,
    cookieBannerText: "",
    animationStyle: "none",
    animationSpeed: "normal",
    sitePassword: "",
    customFonts: "[]",
    fontDisplay: "",
    fontBody: "",
    siteOptions: "{}",
    activeDraftId: "",
    pages: syntheticPages,
  };

  const homePage = syntheticPages.find((p) => p.type === "HOME") ?? syntheticPages[0];

  return (
    <SiteShell website={website} isOwner={false} draftMode={false} basePath="" activeSlug="">
      <SitePageBlocks website={website} page={homePage} basePath="" />
    </SiteShell>
  );
}
