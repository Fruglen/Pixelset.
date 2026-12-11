import Link from "next/link";
import type { NavItem, SiteOptions } from "@/lib/site-options";
import { MENU_HEIGHTS, MENU_SPACINGS, navHref } from "@/lib/site-options";
import { DesktopNav, MobileNav, VerticalNav } from "./site-nav";

interface ChromeSite {
  slug: string;
  logoText: string;
  logoUrl: string;
  tagline: string;
  headerStyle: string;
  footerText: string;
  socialInstagram: string;
  socialFacebook: string;
  socialPinterest: string;
  customDomain: string;
}

const LINE = { borderColor: "color-mix(in srgb, var(--s-text) 12%, transparent)" };

function Logo({ site, basePath, large }: { site: ChromeSite; basePath: string; large?: boolean }) {
  return (
    <Link href={basePath || "/"} className="inline-block">
      {site.logoUrl ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={site.logoUrl} alt={site.logoText || "Logo"} className={large ? "h-14" : "h-9"} />
      ) : (
        <span className={`site-display ${large ? "text-3xl md:text-4xl" : "text-xl md:text-2xl"}`}>{site.logoText || "Studio"}</span>
      )}
    </Link>
  );
}

function socialsOf(site: ChromeSite) {
  return [
    { label: "Instagram", url: site.socialInstagram },
    { label: "Facebook", url: site.socialFacebook },
    { label: "Pinterest", url: site.socialPinterest },
  ].filter((s) => s.url);
}

// Website batch 2: header styles (left, center, stacked, minimal, sidebar),
// sticky header, menu height and menu spacing (W06, W17, W20).
export function SiteHeader({
  site,
  nav,
  activeSlug,
  basePath,
  options,
}: {
  site: ChromeSite;
  nav: NavItem[];
  activeSlug: string;
  basePath: string;
  options: SiteOptions;
}) {
  const style = site.headerStyle;
  const height = MENU_HEIGHTS.find((h) => h.id === options.menuHeight) ?? MENU_HEIGHTS[1];
  const spacing = MENU_SPACINGS.find((s) => s.id === options.menuSpacing) ?? MENU_SPACINGS[1];
  const sticky = options.headerSticky ? "sticky top-0 z-40 site-header-bg" : "relative z-30";

  if (style === "sidebar") {
    const socials = socialsOf(site);
    return (
      <>
        {/* phones and small tablets: a slim top bar with the Menu button */}
        <header className={`md:hidden px-5 ${height.py} flex items-center justify-between gap-4 border-b ${sticky}`} style={LINE}>
          <Logo site={site} basePath={basePath} />
          <MobileNav items={nav} basePath={basePath} activeSlug={activeSlug} />
        </header>
        {/* desktop: the fixed column on the left */}
        <aside className="hidden md:flex site-sidebar fixed inset-y-0 left-0 w-64 flex-col border-r px-8 py-10 overflow-y-auto z-40" style={LINE}>
          <Logo site={site} basePath={basePath} />
          {site.tagline ? <p className="site-subtle text-xs tracking-[0.2em] uppercase mt-3">{site.tagline}</p> : null}
          <div className="mt-10">
            <VerticalNav items={nav} basePath={basePath} activeSlug={activeSlug} gapClass={spacing.vgap} />
          </div>
          {socials.length ? (
            <div className="mt-auto pt-10 flex flex-col gap-1">
              {socials.map((s) => (
                <a key={s.label} href={s.url} target="_blank" rel="noreferrer" className="site-nav-link text-[0.8em]">
                  {s.label}
                </a>
              ))}
            </div>
          ) : null}
        </aside>
      </>
    );
  }

  if (style === "center" || style === "stacked") {
    return (
      <header className={`px-6 ${style === "stacked" ? height.pyStacked : height.py} text-center border-b ${sticky}`} style={LINE}>
        <Logo site={site} basePath={basePath} large={style === "stacked"} />
        {site.tagline ? <p className="site-subtle text-xs tracking-[0.2em] uppercase mt-2">{site.tagline}</p> : null}
        <DesktopNav items={nav} basePath={basePath} activeSlug={activeSlug} className={`hidden md:flex flex-wrap justify-center ${spacing.gap} gap-y-2 mt-5`} />
        <div className="mt-3">
          <MobileNav items={nav} basePath={basePath} activeSlug={activeSlug} align="center" />
        </div>
      </header>
    );
  }

  // left | minimal
  return (
    <header className={`px-6 md:px-10 ${style === "minimal" ? "py-3" : height.py} flex items-center justify-between gap-6 border-b ${sticky}`} style={LINE}>
      <Logo site={site} basePath={basePath} />
      <DesktopNav items={nav} basePath={basePath} activeSlug={activeSlug} className={`hidden md:flex flex-wrap justify-end ${spacing.gap} gap-y-2`} />
      <MobileNav items={nav} basePath={basePath} activeSlug={activeSlug} />
    </header>
  );
}

function FooterNav({ nav, basePath, className }: { nav: NavItem[]; basePath: string; className: string }) {
  return (
    <nav className={className} aria-label="Footer">
      {nav.map((p) => (
        <Link key={p.href || "home"} href={navHref(basePath, p.href)} className="site-nav-link inline-flex items-center min-h-[44px] md:min-h-0">
          {p.title}
        </Link>
      ))}
    </nav>
  );
}

function Socials({ site, className }: { site: ChromeSite; className: string }) {
  const socials = socialsOf(site);
  if (!socials.length) return null;
  return (
    <div className={className}>
      {socials.map((s) => (
        <a key={s.label} href={s.url} target="_blank" rel="noreferrer" className="site-nav-link inline-flex items-center min-h-[44px] md:min-h-0">
          {s.label}
        </a>
      ))}
    </div>
  );
}

// Website batch 2 (W22, W66): four footer layouts; the badge can be removed
// on paid website plans.
export function SiteFooter({
  site,
  nav,
  basePath,
  layout = "centered",
  showBadge = true,
}: {
  site: ChromeSite;
  nav: NavItem[];
  basePath: string;
  layout?: string;
  showBadge?: boolean;
}) {
  const copyright = site.footerText || `© ${new Date().getFullYear()} ${site.logoText}`;
  const badge = showBadge ? <p className="site-subtle text-[11px] mt-3 opacity-70" data-pixora-badge>Built with Pixora</p> : null;

  if (layout === "columns") {
    return (
      <footer className="mt-auto px-6 md:px-10 pt-12 pb-8 border-t" style={LINE} data-footer="columns">
        <div className="max-w-6xl mx-auto grid gap-8 md:grid-cols-3">
          <div>
            <p className="site-display text-xl">{site.logoText}</p>
            {site.tagline ? <p className="site-subtle text-sm mt-2">{site.tagline}</p> : null}
          </div>
          <FooterNav nav={nav} basePath={basePath} className="flex flex-col md:gap-2" />
          <Socials site={site} className="flex flex-col md:gap-2 md:items-end" />
        </div>
        <div className="max-w-6xl mx-auto mt-10 pt-5 border-t flex flex-wrap justify-between gap-2 items-baseline" style={LINE}>
          <p className="site-subtle text-xs">
            {copyright}
            {site.customDomain ? <span className="ml-2">{site.customDomain}</span> : null}
          </p>
          {badge}
        </div>
      </footer>
    );
  }

  if (layout === "minimal") {
    return (
      <footer className="mt-auto px-6 md:px-10 py-5 border-t" style={LINE} data-footer="minimal">
        <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2">
          <p className="site-subtle text-xs">{copyright}</p>
          <Socials site={site} className="flex flex-wrap gap-x-5" />
        </div>
        {badge}
      </footer>
    );
  }

  if (layout === "split") {
    return (
      <footer className="mt-auto px-6 md:px-10 py-14 border-t" style={LINE} data-footer="split">
        <div className="max-w-6xl mx-auto md:flex md:items-end md:justify-between gap-10">
          <div>
            <p className="site-display text-3xl md:text-5xl">{site.logoText}</p>
            {site.tagline ? <p className="site-subtle mt-3">{site.tagline}</p> : null}
          </div>
          <div className="mt-8 md:mt-0 md:text-right">
            <FooterNav nav={nav} basePath={basePath} className="flex flex-wrap md:justify-end gap-x-5" />
            <Socials site={site} className="flex flex-wrap md:justify-end gap-x-5 mt-2" />
          </div>
        </div>
        <div className="max-w-6xl mx-auto mt-10">
          <p className="site-subtle text-xs">{copyright}</p>
          {badge}
        </div>
      </footer>
    );
  }

  return (
    <footer className="mt-auto px-6 py-10 text-center border-t" style={LINE} data-footer="centered">
      <FooterNav nav={nav} basePath={basePath} className="flex flex-wrap justify-center gap-x-5 gap-y-2 mb-4" />
      <Socials site={site} className="flex flex-wrap justify-center gap-x-5 mb-4" />
      <p className="site-subtle text-xs">
        {copyright}
        {site.customDomain ? <span className="block mt-1">{site.customDomain}</span> : null}
      </p>
      {badge}
    </footer>
  );
}

export function OwnerPreviewBanner({ published, draftMode, slug }: { published: boolean; draftMode: boolean; slug: string }) {
  const toggle = `/api/website/preview?mode=${draftMode ? "live" : "draft"}&slug=${encodeURIComponent(slug)}`;
  return (
    <div className={`${draftMode ? "bg-amber-600" : "bg-neutral-900"} text-white text-center text-xs py-2 px-4`}>
      {draftMode
        ? "Draft preview, visitors do not see these changes until you publish them (Website, Publish changes). "
        : published
          ? "Owner preview, this is your live, published site. "
          : "Owner preview, your site is offline. Only you can see it (Website, Settings to put it online). "}
      <a href={toggle} className="underline ml-1">{draftMode ? "View the live site" : "Preview the draft"}</a>
    </div>
  );
}
