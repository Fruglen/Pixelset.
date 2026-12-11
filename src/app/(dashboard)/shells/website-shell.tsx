"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import { NotificationBell } from "@/components/notification-bell";
import {
  ChevronDownIcon,
  DashboardIcon,
  GalleryIcon,
  WebsiteIcon,
  StoreIcon,
  StudioIcon,
  EditorIcon,
  MenuIcon,
  MobileIcon,
  HelpIcon,
  SettingsIcon,
} from "@/components/icons";

// Website shell: Pixieset-style builder chrome.
// When no website exists: template gallery entry.
// When website exists: builder with left panel (Pages/Design/Settings) + canvas.
// Product switcher in header, Publish button top-right.

const PRODUCTS = [
  { id: "dashboard", label: "Dashboard", href: "/dashboard", icon: DashboardIcon },
  { id: "gallery", label: "Client Gallery", href: "/collections", icon: GalleryIcon },
  { id: "website", label: "Website", href: "/website", icon: WebsiteIcon },
  { id: "store", label: "Store", href: "/store", icon: StoreIcon },
  { id: "studio", label: "Studio Manager", href: "/studio", icon: StudioIcon },
  { id: "mobile", label: "Mobile Gallery App", href: "/mobile-app", icon: MobileIcon },
  { id: "editor", label: "Photo Editor", href: "/editor", icon: EditorIcon },
];

// Builder nav items
const WEBSITE_NAV = [
  { href: "/website", label: "Pages", icon: PagesIcon, exact: true },
  { href: "/website/design", label: "Design", icon: DesignIcon },
  { href: "/website/settings", label: "Settings", icon: SettingsIcon },
];

// Additional builder pages (accessible but not in main nav)
const WEBSITE_EXTRAS = [
  { href: "/website/blog", label: "Blog" },
  { href: "/website/seo", label: "SEO" },
  { href: "/website/messages", label: "Messages" },
];

// Icons
function PagesIcon({ className }: { className?: string }) {
  return (
    <svg className={className ?? "h-5 w-5"} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.5} strokeLinecap="round" strokeLinejoin="round">
      <rect x="3" y="3" width="18" height="18" rx="2" />
      <path d="M3 9h18" />
      <path d="M9 21V9" />
    </svg>
  );
}

function DesignIcon({ className }: { className?: string }) {
  return (
    <svg className={className ?? "h-5 w-5"} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.5} strokeLinecap="round" strokeLinejoin="round">
      <circle cx="13.5" cy="6.5" r="2.5" />
      <circle cx="17.5" cy="10.5" r="2.5" />
      <circle cx="8.5" cy="7.5" r="2.5" />
      <circle cx="6.5" cy="12.5" r="2.5" />
      <path d="M12 2C6.5 2 2 6.5 2 12s4.5 10 10 10c.926 0 1.648-.746 1.648-1.688 0-.437-.18-.835-.437-1.125-.29-.289-.438-.652-.438-1.125a1.64 1.64 0 0 1 1.668-1.668h1.996c3.051 0 5.555-2.503 5.555-5.555C21.965 6.012 17.461 2 12 2z" />
    </svg>
  );
}

function ProductSwitcherWebsite() {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const pathname = usePathname();

  useEffect(() => setOpen(false), [pathname]);
  useEffect(() => {
    const close = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, []);

  return (
    <div className="relative" ref={ref}>
      <button
        onClick={() => setOpen((o) => !o)}
        className="flex items-center gap-2 text-sm font-medium text-neutral-700 hover:text-neutral-900 transition-colors"
        aria-haspopup="menu"
        aria-expanded={open}
      >
        <WebsiteIcon className="h-4 w-4 text-brand-600" />
        <span>Website</span>
        <ChevronDownIcon className="h-3.5 w-3.5 text-neutral-400" />
      </button>
      {open && (
        <div role="menu" className="absolute left-0 mt-2 w-56 rounded-lg border border-neutral-200 bg-white shadow-lift py-1 z-50">
          {PRODUCTS.map((p) => {
            const Icon = p.icon;
            const isCurrent = p.id === "website";
            return (
              <Link
                key={p.id}
                href={p.href}
                className={`flex items-center gap-2.5 px-4 py-2 text-sm hover:bg-neutral-50 transition-colors ${isCurrent ? "font-medium text-neutral-900" : "text-neutral-600"}`}
              >
                <Icon className={`h-4 w-4 ${isCurrent ? "text-brand-600" : "text-neutral-400"}`} /> {p.label}
              </Link>
            );
          })}
        </div>
      )}
    </div>
  );
}

export function WebsiteShell({
  children,
  name,
  businessName,
  hasWebsite = false,
  siteSlug,
  published = false,
  hasChanges = false,
}: {
  children: React.ReactNode;
  name: string;
  businessName: string;
  hasWebsite?: boolean;
  siteSlug?: string;
  published?: boolean;
  hasChanges?: boolean;
}) {
  const pathname = usePathname();
  const initial = (businessName || name || "P").charAt(0).toUpperCase();
  // Mobile fix 2026-12-10: the builder sidebar becomes an off-canvas drawer
  // below lg (same pattern as the Client Gallery shell).
  const [navOpen, setNavOpen] = useState(false);
  useEffect(() => setNavOpen(false), [pathname]);

  // If no website, show entry/template gallery (no builder sidebar)
  if (!hasWebsite) {
    return (
      <div className="min-h-screen bg-white">
        <header className="border-b border-neutral-200 bg-white sticky top-0 z-20">
          <div className="max-w-6xl mx-auto px-6 py-4 flex items-center gap-4">
            <ProductSwitcherWebsite />
            <div className="flex-1" />
            <button className="text-neutral-400 hover:text-neutral-600 transition-colors" title="Help">
              <HelpIcon className="h-5 w-5" />
            </button>
            <NotificationBell />
            <div className="h-8 w-8 rounded-full bg-neutral-200 text-neutral-600 text-sm font-medium flex items-center justify-center">
              {initial}
            </div>
          </div>
        </header>
        <main className="max-w-6xl mx-auto p-6">
          {children}
        </main>
      </div>
    );
  }

  // Builder chrome: sidebar + canvas
  return (
    <div className="min-h-screen bg-neutral-50 lg:flex">
      {navOpen && <div className="fixed inset-0 z-40 bg-black/30 lg:hidden" onClick={() => setNavOpen(false)} />}
      {/* Builder sidebar */}
      <aside
        className={`${
          navOpen ? "flex fixed" : "hidden lg:flex lg:sticky"
        } inset-y-0 left-0 z-50 lg:z-auto w-64 max-w-[85vw] border-r border-neutral-200 bg-white flex-col shrink-0 top-0 h-screen overflow-y-auto`}
      >
        {/* Sidebar header */}
        <div className="px-4 py-4 flex items-center gap-3 border-b border-neutral-100">
          <ProductSwitcherWebsite />
        </div>

        {/* Nav */}
        <nav className="flex-1 py-4">
          {WEBSITE_NAV.map((item) => {
            const Icon = item.icon;
            const isActive = item.exact
              ? pathname === item.href
              : pathname.startsWith(item.href);
            return (
              <Link
                key={item.href}
                href={item.href}
                className={`flex items-center gap-3 px-4 py-2.5 text-sm transition-colors ${
                  isActive ? "bg-neutral-100 text-neutral-900 font-medium" : "text-neutral-600 hover:bg-neutral-50"
                }`}
              >
                <Icon className={`h-5 w-5 ${isActive ? "text-neutral-700" : "text-neutral-400"}`} />
                {item.label}
              </Link>
            );
          })}

          {/* Extras section */}
          <div className="mt-6 px-4">
            <p className="text-[11px] font-medium uppercase tracking-wider text-neutral-400 mb-2">More</p>
          </div>
          {WEBSITE_EXTRAS.map((item) => {
            const isActive = pathname.startsWith(item.href);
            return (
              <Link
                key={item.href}
                href={item.href}
                className={`flex items-center gap-3 px-4 py-2.5 text-sm transition-colors ${
                  isActive ? "bg-neutral-100 text-neutral-900 font-medium" : "text-neutral-600 hover:bg-neutral-50"
                }`}
              >
                {item.label}
              </Link>
            );
          })}
        </nav>

        {/* View site link */}
        {siteSlug && (
          <div className="px-4 py-4 border-t border-neutral-100">
            <a
              href={`/site/${siteSlug}`}
              target="_blank"
              rel="noreferrer"
              className="text-sm text-neutral-500 hover:text-neutral-700 underline"
            >
              View site ↗
            </a>
          </div>
        )}
      </aside>

      {/* Main area */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Top bar with Publish button */}
        <header className="h-14 border-b border-neutral-200 bg-white flex items-center px-4 lg:px-6 gap-3 lg:gap-4 sticky top-0 z-10">
          <button onClick={() => setNavOpen(true)} aria-label="Open navigation" className="lg:hidden p-1 -ml-1 text-neutral-600">
            <MenuIcon className="h-6 w-6" />
          </button>
          <div className="flex-1">
            <span className={`text-sm ${published ? "text-emerald-600" : "text-amber-600"}`}>
              {published ? "Published" : "Offline"}
            </span>
            {hasChanges && (
              <span className="ml-2 inline-flex h-2 w-2 rounded-full bg-amber-500" title="Unpublished changes" />
            )}
          </div>
          <button className="text-neutral-400 hover:text-neutral-600 transition-colors" title="Help">
            <HelpIcon className="h-5 w-5" />
          </button>
          <NotificationBell />
          <div className="h-8 w-8 rounded-full bg-neutral-200 text-neutral-600 text-sm font-medium flex items-center justify-center">
            {initial}
          </div>
          <button className="btn-primary text-sm px-4 py-2">
            Publish
          </button>
        </header>

        {/* Content */}
        <main className="flex-1 p-4 sm:p-6">
          {children}
        </main>
      </div>
    </div>
  );
}
