"use client";

import { usePathname } from "next/navigation";
import { SuiteShell } from "./shells/suite-shell";
import { GalleryShell } from "./shells/gallery-shell";
import { StudioShell } from "./shells/studio-shell";
import { StoreShell } from "./shells/store-shell";
import { WebsiteShell } from "./shells/website-shell";
import { MobileShell } from "./shells/mobile-shell";
import { Sidebar, TopBar } from "./nav";
import { PageFade } from "./page-fade";

// GLE-200: Per-product shells. The layout renders different chrome based on
// the current pathname:
// - /dashboard -> Suite shell (top bar only, no sidebar)
// - /collections/** -> Client Gallery sidebar shell
// - /studio/** -> Studio Manager sidebar shell
// - /store/** -> Store tabs-only shell
// - /website/** -> Website builder shell
// - /mobile-app/** -> Mobile Gallery App tabs shell (GLE-218)
// - Everything else -> keeps the existing global sidebar for now

interface ShellProviderProps {
  children: React.ReactNode;
  name: string;
  businessName: string;
  loginEmail: string;
  supportInbox: boolean;
  storageUsed: number;
  storageLimit: number;
  lang: string;
  unreadStudio?: number;
  newOrders?: number;
  hasWebsite?: boolean;
  websiteSlug?: string;
  websitePublished?: boolean;
  websiteHasChanges?: boolean;
}

export function DashShellProvider({
  children,
  name,
  businessName,
  loginEmail,
  supportInbox,
  storageUsed,
  storageLimit,
  lang,
  unreadStudio = 0,
  newOrders = 0,
  hasWebsite = false,
  websiteSlug,
  websitePublished = false,
  websiteHasChanges = false,
}: ShellProviderProps) {
  const pathname = usePathname();

  // Suite home: top bar only, no sidebar
  if (pathname === "/dashboard") {
    return (
      <SuiteShell name={name} businessName={businessName}>
        <PageFade>{children}</PageFade>
      </SuiteShell>
    );
  }

  // Client Gallery: product-specific sidebar shell
  if (pathname === "/collections" || pathname.startsWith("/collections/")) {
    return (
      <GalleryShell
        name={name}
        businessName={businessName}
        storageUsed={storageUsed}
        storageLimit={storageLimit}
      >
        <PageFade>{children}</PageFade>
      </GalleryShell>
    );
  }

  // Studio Manager: product-specific sidebar shell
  if (pathname === "/studio" || pathname.startsWith("/studio/")) {
    return (
      <StudioShell
        name={name}
        businessName={businessName}
        unreadInbox={unreadStudio}
      >
        <PageFade>{children}</PageFade>
      </StudioShell>
    );
  }

  // Store: tabs-only shell
  if (pathname === "/store" || pathname.startsWith("/store/")) {
    return (
      <StoreShell
        name={name}
        businessName={businessName}
        newOrders={newOrders}
      >
        <PageFade>{children}</PageFade>
      </StoreShell>
    );
  }

  // Website: builder shell
  if (pathname === "/website" || pathname.startsWith("/website/")) {
    return (
      <WebsiteShell
        name={name}
        businessName={businessName}
        hasWebsite={hasWebsite}
        siteSlug={websiteSlug}
        published={websitePublished}
        hasChanges={websiteHasChanges}
      >
        <PageFade>{children}</PageFade>
      </WebsiteShell>
    );
  }

  // Mobile Gallery App: top bar + Apps / Settings tabs (GLE-218)
  if (pathname === "/mobile-app" || pathname.startsWith("/mobile-app/")) {
    return (
      <MobileShell name={name} businessName={businessName}>
        <PageFade>{children}</PageFade>
      </MobileShell>
    );
  }

  // Default: existing global sidebar layout (for /editor, etc.)
  return (
    <div className="dash min-h-screen bg-white" lang={lang} data-dash-lang={lang}>
      <Sidebar supportInbox={supportInbox} />
      <div className="md:pl-60">
        <TopBar name={name} businessName={businessName} />
        <main className="p-4 md:p-8 lg:p-10 max-w-6xl mx-auto">
          <PageFade>{children}</PageFade>
        </main>
      </div>
    </div>
  );
}
