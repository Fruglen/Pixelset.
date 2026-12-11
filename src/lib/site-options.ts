// Website batch 2 (2026-12-11): site wide and per page options.
// Client safe (no server imports). Site options live in Website.siteOptions
// (JSON) and travel in the published snapshot with the other design keys, so
// they go live when the photographer publishes. Page options live in
// SitePage.options (JSON).

export interface SiteOptions {
  headerSticky: boolean; // W20: header stays at the top while scrolling
  menuHeight: string; // W20: compact | regular | tall
  menuSpacing: string; // W20: tight | regular | wide
  footerLayout: string; // W22: centered | columns | minimal | split
  faviconUrl: string; // W27
  shareImageUrl: string; // W50: site wide social sharing image
  hideFromSearch: boolean; // W52: noindex the whole site + robots.txt disallow
  rightClickProtect: boolean; // W53
  hideBadge: boolean; // W66: remove "Built with Pixora" (paid website plans)
  headerCode: string; // W58: custom code placed in <head> (owner only)
  footerCode: string; // W58: custom code placed before </body> (owner only)
}

export const SITE_OPTIONS_DEFAULTS: SiteOptions = {
  headerSticky: false,
  menuHeight: "regular",
  menuSpacing: "regular",
  footerLayout: "centered",
  faviconUrl: "",
  shareImageUrl: "",
  hideFromSearch: false,
  rightClickProtect: false,
  hideBadge: false,
  headerCode: "",
  footerCode: "",
};

export const MENU_HEIGHTS = [
  { id: "compact", name: "Compact", py: "py-3", pyStacked: "py-5" },
  { id: "regular", name: "Regular", py: "py-6", pyStacked: "py-10" },
  { id: "tall", name: "Tall", py: "py-9", pyStacked: "py-14" },
] as const;

export const MENU_SPACINGS = [
  { id: "tight", name: "Tight", gap: "gap-x-4", vgap: "space-y-1" },
  { id: "regular", name: "Regular", gap: "gap-x-6", vgap: "space-y-2" },
  { id: "wide", name: "Wide", gap: "gap-x-10", vgap: "space-y-4" },
] as const;

export const FOOTER_LAYOUTS = [
  { id: "centered", name: "Centered", desc: "Menu, social links and copyright stacked in the middle" },
  { id: "columns", name: "Three columns", desc: "Logo and tagline, menu, then social links side by side" },
  { id: "minimal", name: "Minimal line", desc: "One slim line: copyright on the left, social links on the right" },
  { id: "split", name: "Big sign off", desc: "Large logo and tagline on the left, menu and socials on the right" },
] as const;

const bool = (v: unknown, d: boolean) => (typeof v === "boolean" ? v : d);
const str = (v: unknown, d: string, max = 500) => (typeof v === "string" ? v.slice(0, max) : d);
const oneOf = (v: unknown, list: readonly { id: string }[], d: string) =>
  typeof v === "string" && list.some((x) => x.id === v) ? v : d;

export function parseSiteOptions(raw: unknown): SiteOptions {
  let v: unknown = raw;
  if (typeof raw === "string") {
    try {
      v = raw ? JSON.parse(raw) : {};
    } catch {
      v = {};
    }
  }
  const r = (v && typeof v === "object" ? v : {}) as Record<string, unknown>;
  const d = SITE_OPTIONS_DEFAULTS;
  return {
    headerSticky: bool(r.headerSticky, d.headerSticky),
    menuHeight: oneOf(r.menuHeight, MENU_HEIGHTS, d.menuHeight),
    menuSpacing: oneOf(r.menuSpacing, MENU_SPACINGS, d.menuSpacing),
    footerLayout: oneOf(r.footerLayout, FOOTER_LAYOUTS, d.footerLayout),
    faviconUrl: safeAssetUrl(str(r.faviconUrl, "")),
    shareImageUrl: safeAssetUrl(str(r.shareImageUrl, "")),
    hideFromSearch: bool(r.hideFromSearch, d.hideFromSearch),
    rightClickProtect: bool(r.rightClickProtect, d.rightClickProtect),
    hideBadge: bool(r.hideBadge, d.hideBadge),
    headerCode: str(r.headerCode, "", 20000),
    footerCode: str(r.footerCode, "", 20000),
  };
}

/** Images used in <head> must be site relative or https. */
export function safeAssetUrl(url: string): string {
  const u = (url || "").trim();
  if (!u) return "";
  if (/^https:\/\/[^\s"'<>]+$/i.test(u)) return u;
  if (/^\/[^\s"'<>]*$/.test(u) && !u.startsWith("//")) return u;
  return "";
}

export interface PageOptions {
  hideHeader: boolean; // W21
  hideFooter: boolean; // W21
  noindex: boolean; // W52
  shareImageUrl: string; // W50
  trashedSlug?: string; // W65: the slug the page had before it went to the trash
}

export const PAGE_OPTIONS_DEFAULTS: PageOptions = { hideHeader: false, hideFooter: false, noindex: false, shareImageUrl: "" };

export function parsePageOptions(raw: unknown): PageOptions {
  let v: unknown = raw;
  if (typeof raw === "string") {
    try {
      v = raw ? JSON.parse(raw) : {};
    } catch {
      v = {};
    }
  }
  const r = (v && typeof v === "object" ? v : {}) as Record<string, unknown>;
  const out: PageOptions = {
    hideHeader: bool(r.hideHeader, false),
    hideFooter: bool(r.hideFooter, false),
    noindex: bool(r.noindex, false),
    shareImageUrl: safeAssetUrl(str(r.shareImageUrl, "")),
  };
  if (typeof r.trashedSlug === "string") out.trashedSlug = r.trashedSlug;
  return out;
}

// ------------------------------------------------------------ navigation tree
// W17 / W18: a page with a parent appears in its parent's dropdown (and as a
// category of a portfolio page). One level of nesting keeps menus usable on
// phones. Children link to /<parent>/<child>; the flat /<child> also works.

export interface NavInput {
  id?: string;
  title: string;
  slug: string;
  visible: boolean;
  parentId?: string;
  type?: string;
}

export interface NavItem {
  title: string;
  slug: string; // slug used to mark the active page
  href: string; // path below the site's base path ("" = home, "#x" anchor)
  children: NavItem[];
}

export function childHref(parentSlug: string, childSlug: string): string {
  return parentSlug ? `${parentSlug}/${childSlug}` : childSlug;
}

export function buildNavTree(pages: NavInput[]): NavItem[] {
  const visible = pages.filter((p) => p.visible);
  const byId = new Map(visible.filter((p) => p.id).map((p) => [p.id as string, p]));
  const isChild = (p: NavInput) => {
    const parent = p.parentId ? byId.get(p.parentId) : undefined;
    return !!parent && !parent.parentId && parent.slug !== "" && !parent.slug.startsWith("#");
  };
  const top: NavItem[] = [];
  for (const p of visible) {
    if (isChild(p)) continue;
    const children = visible
      .filter((c) => isChild(c) && c.parentId === p.id)
      .map((c) => ({ title: c.title, slug: c.slug, href: childHref(p.slug, c.slug), children: [] }));
    top.push({ title: p.title, slug: p.slug, href: p.slug, children });
  }
  return top;
}

/** Can this page be chosen as a parent? Home and the blog cannot, nor a child. */
export function canBeParent(p: { slug: string; type: string; parentId?: string }): boolean {
  return p.slug !== "" && p.type !== "HOME" && p.type !== "BLOG" && !p.parentId;
}

// W66: only paid website plans may remove the badge.
export function canRemoveBadge(websiteTier: string): boolean {
  return websiteTier !== "free";
}

/** Link target for a nav item under a site's base path. Plain helper so server and client code can share it. */
export function navHref(basePath: string, href: string): string {
  if (href.startsWith("#")) return `${basePath}/${href}`;
  return href ? `${basePath}/${href}` : basePath || "/";
}
