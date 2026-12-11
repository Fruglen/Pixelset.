import Script from "next/script";
import { parseBlocks } from "@/lib/blocks";
import { siteThemeStyle } from "@/lib/site-data";
import { SiteHeader, SiteFooter, OwnerPreviewBanner } from "./chrome";
import { RenderBlocks, SiteCtx } from "./blocks";
import type { SiteWithPages } from "@/lib/site-data";
import { onePageNav } from "@/lib/templates";
import { siteExt, ANIMATION_SPEEDS } from "@/lib/site-ext";
import { resolveSiteFonts, googleFontsHref, fontFaceCss } from "@/lib/fonts";
import { withRealHeroPhotos } from "@/lib/site-photos";
import { CookieBanner } from "./cookie-banner";
import { AnalyticsConsent, CookieNotice } from "@/components/cookie-consent";
import { buildNavTree, parsePageOptions, parseSiteOptions, type NavItem } from "@/lib/site-options";
import { CustomCode } from "./custom-code";
import { ImageGuard, SiteBeacon } from "./site-runtime";

// Website batch 2: shared styles for the menu panels, the sidebar layout and
// image protection (kept here so the public site carries its own CSS).
const SHELL_CSS = `
.site-root .site-header-bg,.site-root .site-sidebar,.site-root .site-dropdown,.site-root .site-mobile-menu{background:var(--s-bg)}
.site-root .site-dropdown{border:1px solid color-mix(in srgb,var(--s-text) 12%,transparent);box-shadow:0 12px 30px -12px rgba(0,0,0,.25)}
.site-root .site-mobile-menu{box-shadow:0 18px 30px -18px rgba(0,0,0,.35);max-height:75vh;overflow-y:auto}
.site-root.site-protect img,.site-root.site-protect video{-webkit-touch-callout:none;-webkit-user-select:none;user-select:none;-webkit-user-drag:none}
`;

export function SiteShell({
  website,
  isOwner,
  draftMode = false,
  basePath,
  activeSlug,
  pageOptions,
  canHideBadge = false,
  children,
}: {
  website: SiteWithPages;
  isOwner: boolean;
  draftMode?: boolean;
  basePath: string;
  activeSlug: string;
  pageOptions?: string; // website batch 2: the page's options JSON (hide header / footer)
  canHideBadge?: boolean; // website batch 2: paid website plan
  children: React.ReactNode;
}) {
  // One page templates navigate by in-page anchors on the home page.
  const anchors = onePageNav(website.template, website.pages);
  // Website batch 2 (W17/W18): pages with a parent become dropdown items.
  const nav: NavItem[] = anchors
    ? anchors.filter((a) => a.visible).map((a) => ({ title: a.title, slug: a.slug, href: a.slug, children: [] }))
    : buildNavTree(website.pages.map((p) => ({ id: p.id, title: p.title, slug: p.slug, visible: p.visible, parentId: p.parentId ?? "", type: p.type })));
  const opts = parseSiteOptions((website as Record<string, unknown>).siteOptions);
  const pageOpts = parsePageOptions(pageOptions ?? "{}");
  const sidebar = website.headerStyle === "sidebar" && !pageOpts.hideHeader;
  // Night build: extended settings drive tracking, the cookie banner, the
  // entrance animation and the font library picks on public pages.
  const ext = siteExt(website);
  const fonts = resolveSiteFonts(website);
  const gaId = /^[A-Za-z0-9-]{4,40}$/.test(ext.gaId) ? ext.gaId : "";
  const pixelId = /^\d{5,25}$/.test(ext.fbPixelId) ? ext.fbPixelId : "";
  const animSpeed = ANIMATION_SPEEDS.find((s) => s.id === ext.animationSpeed)?.seconds ?? 0.7;
  const themeStyle = siteThemeStyle(website) as Record<string, string>;
  if (ext.animationStyle !== "none") themeStyle["--s-anim-speed"] = `${animSpeed}s`;
  return (
    <div className={`site-root${opts.rightClickProtect ? " site-protect" : ""}`} style={themeStyle} data-anim={ext.animationStyle !== "none" ? ext.animationStyle : undefined}>
      <style dangerouslySetInnerHTML={{ __html: SHELL_CSS }} />
      {opts.headerCode && !isOwner ? <CustomCode code={opts.headerCode} place="head" /> : null}
      {fonts.googleFamilies.length > 0 ? (
        <>
          <link rel="preconnect" href="https://fonts.googleapis.com" />
          <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
          <link rel="stylesheet" href={googleFontsHref(fonts.googleFamilies)} />
        </>
      ) : null}
      {fonts.faces.length > 0 ? <style>{fontFaceCss(fonts.faces)}</style> : null}
      {/* Plans build (P21): analytics wait for the visitor's OK. */}
      {(gaId || pixelId) && !(ext.cookieBannerEnabled && !isOwner) ? <CookieNotice /> : null}
      {gaId ? (
        <AnalyticsConsent>
          <Script src={`https://www.googletagmanager.com/gtag/js?id=${gaId}`} strategy="afterInteractive" />
          <Script id="pxs-ga" strategy="afterInteractive">
            {`window.dataLayer = window.dataLayer || []; function gtag(){dataLayer.push(arguments);} gtag('js', new Date()); gtag('config', '${gaId}');`}
          </Script>
        </AnalyticsConsent>
      ) : null}
      {pixelId ? (
        <AnalyticsConsent>
        <Script id="pxs-fbpixel" strategy="afterInteractive">
          {`!function(f,b,e,v,n,t,s){if(f.fbq)return;n=f.fbq=function(){n.callMethod?n.callMethod.apply(n,arguments):n.queue.push(arguments)};if(!f._fbq)f._fbq=n;n.push=n;n.loaded=!0;n.version='2.0';n.queue=[];t=b.createElement(e);t.async=!0;t.src=v;s=b.getElementsByTagName(e)[0];s.parentNode.insertBefore(t,s)}(window, document,'script','https://connect.facebook.net/en_US/fbevents.js'); fbq('init', '${pixelId}'); fbq('track', 'PageView');`}
        </Script>
        </AnalyticsConsent>
      ) : null}
      {isOwner ? <OwnerPreviewBanner published={website.published} draftMode={draftMode} slug={website.slug} /> : null}
      {pageOpts.hideHeader ? null : <SiteHeader site={website} nav={nav} activeSlug={activeSlug} basePath={basePath} options={opts} />}
      <div className={sidebar ? "md:pl-64 flex-1 flex flex-col min-h-screen" : "contents"}>
        <main className="flex-1">{children}</main>
        {pageOpts.hideFooter ? null : (
          <SiteFooter site={website} nav={nav} basePath={basePath} layout={opts.footerLayout} showBadge={!(opts.hideBadge && canHideBadge)} />
        )}
      </div>
      {ext.cookieBannerEnabled && !isOwner ? <CookieBanner siteSlug={website.slug} text={ext.cookieBannerText} /> : null}
      {opts.rightClickProtect && !isOwner ? <ImageGuard /> : null}
      {!isOwner && !draftMode ? <SiteBeacon slug={website.slug} basePath={basePath} /> : null}
      {opts.footerCode && !isOwner ? <CustomCode code={opts.footerCode} place="footer" /> : null}
    </div>
  );
}

export async function SitePageBlocks({ website, page, basePath }: { website: SiteWithPages; page: { id?: string; blocks: string }; basePath: string }) {
  const ctx: SiteCtx = {
    websiteId: website.id,
    userId: website.userId,
    siteSlug: website.slug,
    basePath,
    instagramToken: website.instagramToken,
    pages: website.pages.map((pg) => ({ id: pg.id, title: pg.title, slug: pg.slug, parentId: pg.parentId ?? "", blocks: pg.blocks, type: pg.type })),
    pageId: page.id,
  };
  // GLE-159: heroes still carrying template placeholder art render with the
  // photographer's real public photos once any exist.
  const blocks = await withRealHeroPhotos(parseBlocks(page.blocks), website.userId);
  return <RenderBlocks blocks={blocks} ctx={ctx} />;
}
