import type { Metadata } from "next";
import { parsePageOptions, parseSiteOptions } from "./site-options";

// Website batch 2: head tags for public site pages.
// W27 favicon, W50 social sharing image (og:image + twitter card), W52 hide
// from search engines (robots noindex at site or page level).

export function absoluteFor(url: string, origin: string): string {
  if (!url) return "";
  if (/^https?:\/\//i.test(url)) return url;
  return `${origin.replace(/\/$/, "")}${url.startsWith("/") ? "" : "/"}${url}`;
}

export function siteHeadMetadata(opts: {
  website: Record<string, unknown>;
  page?: { options?: string } | null;
  title: string;
  description?: string;
  origin: string;
  imageFallback?: string; // e.g. a blog post cover
  type?: "website" | "article";
}): Metadata {
  const site = parseSiteOptions(opts.website.siteOptions);
  const page = parsePageOptions(opts.page?.options ?? "{}");
  const image = page.shareImageUrl || opts.imageFallback || site.shareImageUrl;
  const imageAbs = image ? absoluteFor(image, opts.origin) : "";
  const noindex = site.hideFromSearch || page.noindex;
  const siteName = String(opts.website.logoText || opts.website.slug || "");
  const md: Metadata = {
    title: opts.title,
    description: opts.description || undefined,
    openGraph: {
      title: opts.title,
      description: opts.description || undefined,
      siteName: siteName || undefined,
      type: opts.type ?? "website",
      ...(imageAbs ? { images: [{ url: imageAbs }] } : {}),
    },
    twitter: {
      card: imageAbs ? "summary_large_image" : "summary",
      title: opts.title,
      description: opts.description || undefined,
      ...(imageAbs ? { images: [imageAbs] } : {}),
    },
  };
  if (site.faviconUrl) md.icons = { icon: site.faviconUrl, shortcut: site.faviconUrl, apple: site.faviconUrl };
  if (noindex) md.robots = { index: false, follow: false, nocache: true, googleBot: { index: false, follow: false } };
  return md;
}

/** robots.txt body for a site (W52). */
export function robotsTxt(opts: { hideFromSearch: boolean; sitemapUrl: string; hiddenPaths: string[] }): string {
  if (opts.hideFromSearch) return "User-agent: *\nDisallow: /\n";
  const lines = ["User-agent: *", "Allow: /"];
  for (const p of opts.hiddenPaths) lines.push(`Disallow: ${p}`);
  lines.push("", `Sitemap: ${opts.sitemapUrl}`);
  return `${lines.join("\n")}\n`;
}

/** The origin the visitor used (custom domain, subdomain or app host). */
export function originFromHeaders(h: { get(name: string): string | null }): string {
  const host = (h.get("x-forwarded-host") || h.get("host") || "localhost").split(",")[0].trim();
  const proto = (h.get("x-forwarded-proto") || "").split(",")[0].trim() || (host.startsWith("localhost") || /^\d+\.\d+/.test(host) ? "http" : "https");
  return `${proto}://${host}`;
}
