import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { getSiteBySlug } from "@/lib/site-data";
import { SiteShell, SitePageBlocks } from "@/components/site/page-shell";
import { siteExt } from "@/lib/site-ext";
import { readSiteGate } from "@/lib/site-gate";
import { GateScreen } from "@/components/site/gate-screen";
import { headers } from "next/headers";
import { originFromHeaders, siteHeadMetadata } from "@/lib/site-meta";

export const dynamic = "force-dynamic";

export async function generateMetadata(props: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const params = await props.params;
  const site = await getSiteBySlug(params.slug);
  if (!site) return { title: "Site not found" };
  const home = site.website.pages.find((p) => p.type === "HOME");
  return siteHeadMetadata({
    website: site.website as unknown as Record<string, unknown>,
    page: home,
    title: home?.seoTitle || site.website.logoText || site.website.slug,
    description: home?.seoDescription || site.website.tagline || undefined,
    origin: originFromHeaders(await headers()),
  });
}

export default async function SiteHomePage(props: { params: Promise<{ slug: string }> }) {
  const params = await props.params;
  const site = await getSiteBySlug(params.slug);
  if (!site) notFound();
  const { website, isOwner, draftMode, basePath, canHideBadge } = site;
  const home = website.pages.find((p) => p.type === "HOME") ?? website.pages[0];
  if (!home) notFound();

  // Night build: password gates (owner is never gated).
  if (!isOwner) {
    const ext = siteExt(website);
    const gate = await readSiteGate(website.id);
    if (ext.sitePassword && !gate.site) {
      return <GateScreen website={website} label="This site is private" />;
    }
    const homePassword = String((home as unknown as Record<string, unknown>).password ?? "");
    if (homePassword && !gate.site && !gate.pages.includes(home.id)) {
      return <GateScreen website={website} pageId={home.id} label="This page is private" />;
    }
  }

  return (
    <SiteShell website={website} isOwner={isOwner} draftMode={draftMode} basePath={basePath} activeSlug="" pageOptions={home.options} canHideBadge={canHideBadge}>
      <SitePageBlocks website={website} page={home} basePath={basePath} />
    </SiteShell>
  );
}
