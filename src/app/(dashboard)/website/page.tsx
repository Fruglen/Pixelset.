import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { parseBlocks } from "@/lib/blocks";
import { parsePageOptions } from "@/lib/site-options";
import { TEMPLATES, LANDING_PAGES, TEMPLATE_FAMILIES } from "@/lib/templates";
import { SITE_PALETTES } from "@/lib/website";
import { CreateWebsite, PagesList } from "./website-client";

export const dynamic = "force-dynamic";

// GLE-206: Website entry with template gallery + builder chrome

export default async function WebsitePage() {
  const user = await getCurrentUser();
  if (!user) redirect("/login");

  const website = await db.website.findUnique({
    where: { userId: user.id },
    include: { pages: { where: { deletedAt: null }, orderBy: { order: "asc" } } },
  });

  if (!website) {
    const templates = TEMPLATES.map((t) => ({
      id: t.id,
      name: t.name,
      tagline: t.tagline,
      desc: t.desc,
      family: t.family,
      palette: SITE_PALETTES.find((p) => p.id === t.palette) ?? SITE_PALETTES[0],
    }));
    const families = TEMPLATE_FAMILIES.map((f) => ({
      id: f.id,
      name: f.name,
      desc: f.desc,
    }));
    return (
      <CreateWebsite
        templates={templates}
        families={families}
        defaultName={user.businessName || user.name}
      />
    );
  }

  const pages = website.pages.map((p) => ({
    id: p.id,
    type: p.type,
    title: p.title,
    slug: p.slug,
    visible: p.visible,
    blockCount: parseBlocks(p.blocks).length,
    parentId: p.parentId,
    options: (({ hideHeader, hideFooter, noindex, shareImageUrl }) => ({ hideHeader, hideFooter, noindex, shareImageUrl }))(parsePageOptions(p.options)),
  }));

  return (
    <PagesList
      pages={pages}
      siteSlug={website.slug}
      landings={LANDING_PAGES.map((l) => ({ id: l.id, name: l.name, desc: l.desc }))}
    />
  );
}
