import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { parseBlocks, collectImages } from "@/lib/blocks";
import { SeoClient } from "./seo-client";
import { LinkChecker } from "./link-checker";
import { SubdirectoryCard } from "./subdirectory-card";
import { subdomainUrl } from "@/lib/site-domains";
import { auditSite } from "@/lib/seo-audit";
import { SeoAuditCard } from "./seo-audit-card";

export const dynamic = "force-dynamic";

export default async function WebsiteSeoPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  const website = await db.website.findUnique({
    where: { userId: user.id },
    include: { pages: { where: { deletedAt: null }, orderBy: { order: "asc" } }, redirects: { orderBy: { createdAt: "desc" } } },
  });
  if (!website) redirect("/website");

  const posts = await db.blogPost.findMany({
    where: { websiteId: website.id },
    select: { id: true, title: true, status: true, seoDescription: true, excerpt: true, coverUrl: true, coverAlt: true, body: true },
  });
  const audit = auditSite({ website, pages: website.pages, posts });

  const pages = website.pages.map((p) => {
    const blocks = parseBlocks(p.blocks);
    return {
      id: p.id,
      title: p.title,
      slug: p.slug,
      type: p.type,
      seoTitle: p.seoTitle,
      seoDescription: p.seoDescription,
      blocks,
      images: collectImages(blocks),
    };
  });

  return (
    <div className="space-y-6">
    <SeoAuditCard score={audit.score} issues={audit.issues} checked={audit.checked} />
    <SeoClient
      siteSlug={website.slug}
      logoText={website.logoText}
      pages={pages}
      redirects={website.redirects.map((r) => ({ id: r.id, fromPath: r.fromPath, toPath: r.toPath }))}
    />
      <LinkChecker />
      <SubdirectoryCard upstream={subdomainUrl(website.slug)} />
    </div>
  );
}
