import { collectImages, parseBlocks } from "./blocks";
import { parsePageOptions, parseSiteOptions } from "./site-options";
import { pageText } from "./seo-suggest";

// Website batch 2 (W44): a plain SEO check of the draft site. Every issue
// carries a link to the exact place where it can be fixed.

export type AuditLevel = "error" | "warning" | "tip";
export interface AuditIssue {
  id: string;
  level: AuditLevel;
  title: string;
  detail: string;
  fixHref: string;
  fixLabel: string;
}

export interface AuditInput {
  website: { siteOptions: string; logoText: string; published: boolean; publishedAt: Date | string | null };
  pages: { id: string; title: string; slug: string; type: string; seoTitle: string; seoDescription: string; blocks: string; options: string }[];
  posts: { id: string; title: string; status: string; seoDescription: string; excerpt: string; coverUrl: string; coverAlt: string; body: string }[];
}

const WEIGHT: Record<AuditLevel, number> = { error: 12, warning: 5, tip: 1 };

export function auditSite(input: AuditInput): { score: number; issues: AuditIssue[]; checked: number } {
  const issues: AuditIssue[] = [];
  const opts = parseSiteOptions(input.website.siteOptions);
  let checked = 0;
  const add = (i: AuditIssue) => issues.push(i);

  checked++;
  if (opts.hideFromSearch) {
    add({ id: "site-hidden", level: "error", title: "Your whole site is hidden from search engines", detail: "Search engines are asked not to list any page. Turn this off when you want to be found.", fixHref: "/website/settings#search-engines", fixLabel: "Open search settings" });
  }
  checked++;
  if (!input.website.publishedAt) {
    add({ id: "not-published", level: "error", title: "The site has never been published", detail: "Search engines can only list what is live.", fixHref: "/website", fixLabel: "Go to pages and publish" });
  }
  checked++;
  if (!opts.shareImageUrl) {
    add({ id: "no-share-image", level: "warning", title: "No sharing image", detail: "Links to your site shared in messages and social apps show no picture.", fixHref: "/website/settings#sharing", fixLabel: "Add a sharing image" });
  }
  checked++;
  if (!opts.faviconUrl) {
    add({ id: "no-favicon", level: "tip", title: "No favicon", detail: "A small icon helps your site stand out in browser tabs and some search results.", fixHref: "/website/design#favicon", fixLabel: "Add a favicon" });
  }

  const titles = new Map<string, string[]>();
  const descs = new Map<string, string[]>();
  for (const p of input.pages) {
    const po = parsePageOptions(p.options);
    const blocks = parseBlocks(p.blocks);
    const effTitle = (p.seoTitle || p.title).trim();
    const seo = `/website/seo#seo-page-${p.id}`;
    checked += 5;
    if (po.noindex) {
      add({ id: `noindex-${p.id}`, level: "tip", title: `"${p.title}" is hidden from search`, detail: "That is fine for thank you or private pages. Turn it off in the page settings if you want it found.", fixHref: "/website", fixLabel: "Open page settings" });
      continue;
    }
    titles.set(effTitle.toLowerCase(), [...(titles.get(effTitle.toLowerCase()) ?? []), p.title]);
    if (effTitle.length > 60) {
      add({ id: `title-long-${p.id}`, level: "warning", title: `"${p.title}" has a long search title`, detail: `It is ${effTitle.length} characters; search results cut titles after about 60.`, fixHref: seo, fixLabel: "Edit the listing" });
    }
    const d = p.seoDescription.trim();
    if (!d) {
      add({ id: `desc-missing-${p.id}`, level: "warning", title: `"${p.title}" has no meta description`, detail: "Search engines will pick their own snippet. A one or two sentence summary usually gets more clicks.", fixHref: seo, fixLabel: "Write or suggest one" });
    } else {
      descs.set(d.toLowerCase(), [...(descs.get(d.toLowerCase()) ?? []), p.title]);
      if (d.length < 50) add({ id: `desc-short-${p.id}`, level: "tip", title: `"${p.title}" has a very short description`, detail: `${d.length} characters. Aim for 120 to 155.`, fixHref: seo, fixLabel: "Edit the listing" });
      if (d.length > 160) add({ id: `desc-long-${p.id}`, level: "tip", title: `"${p.title}" has a long description`, detail: `${d.length} characters; results cut it after about 155.`, fixHref: seo, fixLabel: "Edit the listing" });
    }
    const missingAlt = collectImages(blocks).filter((im) => !im.alt.trim() && !im.url.startsWith("/api/placeholder")).length;
    if (missingAlt) {
      add({ id: `alt-${p.id}`, level: "warning", title: `${missingAlt} image${missingAlt === 1 ? "" : "s"} on "${p.title}" without alt text`, detail: "Alt text describes photos for search engines and screen readers.", fixHref: `/website/seo#alt-page-${p.id}`, fixLabel: "Add alt text" });
    }
    const words = pageText(blocks).join(" ").split(/\s+/).filter(Boolean).length;
    if (p.type !== "BLOG" && p.type !== "CLIENT_AREA" && words < 40) {
      add({ id: `thin-${p.id}`, level: "tip", title: `"${p.title}" has very little text`, detail: `About ${words} words. A short paragraph about the work helps search engines understand the page.`, fixHref: `/website/pages/${p.id}`, fixLabel: "Edit the page" });
    }
  }
  for (const pages of Array.from(titles.values())) {
    if (pages.length > 1) add({ id: `dup-title-${pages.join("|")}`, level: "warning", title: "Pages share the same search title", detail: `${pages.join(", ")} use the same title, so search engines may treat them as one.`, fixHref: "/website/seo", fixLabel: "Edit listings" });
  }
  for (const pages of Array.from(descs.values())) {
    if (pages.length > 1) add({ id: `dup-desc-${pages.join("|")}`, level: "tip", title: "Pages share the same description", detail: `${pages.join(", ")} use the same description.`, fixHref: "/website/seo", fixLabel: "Edit listings" });
  }

  for (const post of input.posts.filter((x) => x.status === "PUBLISHED")) {
    checked += 2;
    if (!post.seoDescription.trim() && !post.excerpt.trim()) {
      add({ id: `post-desc-${post.id}`, level: "warning", title: `Blog post "${post.title}" has no description or excerpt`, detail: "Add an excerpt or a search description.", fixHref: `/website/blog/${post.id}`, fixLabel: "Edit the post" });
    }
    if (post.coverUrl && !post.coverAlt.trim()) {
      add({ id: `post-alt-${post.id}`, level: "tip", title: `Blog post "${post.title}" cover has no alt text`, detail: "Describe the cover photo.", fixHref: `/website/blog/${post.id}`, fixLabel: "Edit the post" });
    }
  }

  const order: Record<AuditLevel, number> = { error: 0, warning: 1, tip: 2 };
  issues.sort((a, b) => order[a.level] - order[b.level]);
  const penalty = issues.reduce((n, i) => n + WEIGHT[i.level], 0);
  return { score: Math.max(0, Math.min(100, 100 - penalty)), issues, checked };
}
