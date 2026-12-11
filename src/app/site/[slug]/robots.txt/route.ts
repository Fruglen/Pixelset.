import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { liveView } from "@/lib/site-publish";
import { parsePageOptions, parseSiteOptions, childHref } from "@/lib/site-options";
import { robotsTxt } from "@/lib/site-meta";

export const dynamic = "force-dynamic";

// Website batch 2 (W52): per site robots.txt. "Hide from search engines"
// disallows the whole site; pages hidden one by one are listed as Disallow.
export async function GET(req: NextRequest, props: { params: Promise<{ slug: string }> }) {
  const params = await props.params;
  const website = await db.website.findUnique({
    where: { slug: params.slug },
    include: { pages: { where: { deletedAt: null }, orderBy: { order: "asc" } } },
  });
  if (!website || !website.published) return new NextResponse("Not found", { status: 404 });
  const live = liveView(website, website.pages);
  const opts = parseSiteOptions(live.website.siteOptions);
  const hostRouted = req.headers.get("x-pixora-site-host") === "1";
  const base = hostRouted ? "" : `/site/${website.slug}`;
  const byId = new Map(live.pages.map((p) => [p.id, p]));
  const hiddenPaths = live.pages
    .filter((p) => parsePageOptions(p.options ?? "{}").noindex && p.slug)
    .flatMap((p) => {
      const parent = p.parentId ? byId.get(p.parentId) : undefined;
      return parent ? [`${base}/${p.slug}`, `${base}/${childHref(parent.slug, p.slug)}`] : [`${base}/${p.slug}`];
    });
  const origin = `${req.headers.get("x-forwarded-proto") || req.nextUrl.protocol.replace(":", "")}://${req.headers.get("x-forwarded-host") || req.headers.get("host") || req.nextUrl.host}`;
  const body = robotsTxt({ hideFromSearch: opts.hideFromSearch, sitemapUrl: `${origin}${base}/sitemap.xml`, hiddenPaths });
  return new NextResponse(body, { headers: { "Content-Type": "text/plain; charset=utf-8" } });
}
