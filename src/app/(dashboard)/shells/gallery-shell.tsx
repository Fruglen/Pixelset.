"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { NotificationBell } from "@/components/notification-bell";
import { useDashT } from "@/components/dash-lang";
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

// Client Gallery shell: white sidebar ~300px, right border.
// Sidebar header: product icon + "Client Gallery" switcher, help, bell, avatar.
// Nav: Collections, Library, Starred, Trash, Homepage, Settings; "Tools" section; Marketing.
// Bottom: storage meter.
// Matches Pixieset's galleries.pixieset.com layout exactly.

const PRODUCTS = [
  { id: "dashboard", label: "Dashboard", href: "/dashboard", icon: DashboardIcon },
  { id: "gallery", label: "Client Gallery", href: "/collections", icon: GalleryIcon },
  { id: "website", label: "Website", href: "/website", icon: WebsiteIcon },
  { id: "store", label: "Store", href: "/store", icon: StoreIcon },
  { id: "studio", label: "Studio Manager", href: "/studio", icon: StudioIcon },
  { id: "mobile", label: "Mobile Gallery App", href: "/mobile-app", icon: MobileIcon },
  { id: "editor", label: "Photo Editor", href: "/editor", icon: EditorIcon },
];

// Nav items for gallery shell
const GALLERY_NAV = [
  { href: "/collections", label: "Collections", icon: CollectionsIcon, exact: true },
  { href: "/collections/library", label: "Library", icon: LibraryIcon },
  { href: "/collections/starred", label: "Starred", icon: StarredIcon },
  { href: "/collections/trash", label: "Trash", icon: TrashIcon },
  { href: "/collections/homepage", label: "Homepage", icon: HomepageIcon },
  { href: "/collections/settings", label: "Settings", icon: SettingsIcon },
];

const GALLERY_TOOLS = [
  { href: "/collections/marketing", label: "Marketing", icon: MarketingIcon },
];

const MARKETING_SUBNAV = [
  { href: "/collections/marketing", label: "Email Campaigns", exact: true },
  { href: "/collections/marketing/contacts", label: "Contacts" },
  { href: "/collections/marketing/settings", label: "Settings" },
];

// Simple icons for gallery nav (minimal Lucide-style)
function CollectionsIcon({ className }: { className?: string }) {
  return (
    <svg className={className ?? "h-5 w-5"} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.5} strokeLinecap="round" strokeLinejoin="round">
      <rect x="3" y="3" width="7" height="7" rx="1" />
      <rect x="14" y="3" width="7" height="7" rx="1" />
      <rect x="14" y="14" width="7" height="7" rx="1" />
      <rect x="3" y="14" width="7" height="7" rx="1" />
    </svg>
  );
}

function LibraryIcon({ className }: { className?: string }) {
  return (
    <svg className={className ?? "h-5 w-5"} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.5} strokeLinecap="round" strokeLinejoin="round">
      <rect x="3" y="3" width="18" height="18" rx="2" />
      <circle cx="9" cy="9" r="2" />
      <path d="m21 15-3.086-3.086a2 2 0 0 0-2.828 0L6 21" />
    </svg>
  );
}

function StarredIcon({ className }: { className?: string }) {
  return (
    <svg className={className ?? "h-5 w-5"} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.5} strokeLinecap="round" strokeLinejoin="round">
      <polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2" />
    </svg>
  );
}

function TrashIcon({ className }: { className?: string }) {
  return (
    <svg className={className ?? "h-5 w-5"} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.5} strokeLinecap="round" strokeLinejoin="round">
      <path d="M3 6h18" />
      <path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6" />
      <path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2" />
    </svg>
  );
}

function HomepageIcon({ className }: { className?: string }) {
  return (
    <svg className={className ?? "h-5 w-5"} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.5} strokeLinecap="round" strokeLinejoin="round">
      <rect x="3" y="3" width="18" height="18" rx="2" />
      <path d="M3 9h18" />
    </svg>
  );
}

function MarketingIcon({ className }: { className?: string }) {
  return (
    <svg className={className ?? "h-5 w-5"} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.5} strokeLinecap="round" strokeLinejoin="round">
      <path d="m3 11 18-5v12L3 14v-3z" />
      <path d="M11.6 16.8a3 3 0 1 1-5.8-1.6" />
    </svg>
  );
}

function PlusCircleIcon({ className }: { className?: string }) {
  return (
    <svg className={className ?? "h-5 w-5"} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.5} strokeLinecap="round" strokeLinejoin="round">
      <circle cx="12" cy="12" r="10" />
      <path d="M8 12h8" />
      <path d="M12 8v8" />
    </svg>
  );
}

function ProductSwitcherGallery() {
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
        <GalleryIcon className="h-4 w-4 text-brand-600" />
        <span>Client Gallery</span>
        <ChevronDownIcon className="h-3.5 w-3.5 text-neutral-400" />
      </button>
      {open && (
        <div role="menu" className="absolute left-0 mt-2 w-56 rounded-lg border border-neutral-200 bg-white shadow-lift py-1 z-50">
          {PRODUCTS.map((p) => {
            const Icon = p.icon;
            const isCurrent = p.id === "gallery";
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

export function GalleryShell({
  children,
  name,
  businessName,
  storageUsed = 0,
  storageLimit = 3,
}: {
  children: React.ReactNode;
  name: string;
  businessName: string;
  storageUsed?: number;
  storageLimit?: number;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const initial = (businessName || name || "P").charAt(0).toUpperCase();
  const storagePercent = Math.min(100, Math.round((storageUsed / storageLimit) * 100));
  // Mobile fix 2026-12-10: below lg the sidebar is an off-canvas drawer opened
  // from a slim top bar; before this it stayed 288px wide on phones and
  // squeezed every page into a sliver.
  const [navOpen, setNavOpen] = useState(false);
  useEffect(() => setNavOpen(false), [pathname]);

  return (
    <div className="min-h-screen bg-white lg:flex">
      {/* Mobile top bar (hidden on desktop) */}
      <div className="lg:hidden sticky top-0 z-40 h-14 border-b border-neutral-200 bg-white flex items-center gap-3 px-4">
        <button onClick={() => setNavOpen(true)} aria-label="Open navigation" className="p-1 -ml-1 text-neutral-600">
          <MenuIcon className="h-6 w-6" />
        </button>
        <ProductSwitcherGallery />
        <div className="flex-1" />
        <NotificationBell />
        <div className="h-7 w-7 rounded-full bg-neutral-200 text-neutral-600 text-xs font-medium flex items-center justify-center">
          {initial}
        </div>
      </div>
      {navOpen && <div className="fixed inset-0 z-40 bg-black/30 lg:hidden" onClick={() => setNavOpen(false)} />}
      {/* Sidebar */}
      <aside
        className={`${
          navOpen ? "flex fixed" : "hidden lg:flex lg:sticky"
        } inset-y-0 left-0 z-50 lg:z-auto w-72 max-w-[85vw] border-r border-neutral-200 bg-white flex-col shrink-0 top-0 h-screen overflow-y-auto`}
      >
        {/* Sidebar header */}
        <div className="px-5 py-4 flex items-center gap-3">
          <ProductSwitcherGallery />
          <div className="flex-1" />
          <button className="text-neutral-400 hover:text-neutral-600 transition-colors" title="Help">
            <HelpIcon className="h-5 w-5" />
          </button>
          <NotificationBell />
          <div className="h-7 w-7 rounded-full bg-neutral-200 text-neutral-600 text-xs font-medium flex items-center justify-center">
            {initial}
          </div>
        </div>

        {/* Nav */}
        <nav className="flex-1 py-2">
          {GALLERY_NAV.map((item) => {
            const Icon = item.icon;
            const isActive = item.exact ? pathname === item.href : pathname.startsWith(item.href);
            return (
              <Link
                key={item.href}
                href={item.href}
                className={`flex items-center gap-3 px-5 py-2.5 text-sm transition-colors ${
                  isActive ? "bg-neutral-100 text-neutral-900 font-medium" : "text-neutral-600 hover:bg-neutral-50"
                }`}
              >
                <Icon className={`h-5 w-5 ${isActive ? "text-neutral-700" : "text-neutral-400"}`} />
                {item.label}
              </Link>
            );
          })}

          {/* Tools section */}
          <div className="mt-6 px-5">
            <p className="text-[11px] font-medium uppercase tracking-wider text-neutral-400 mb-2">Tools</p>
          </div>
          {GALLERY_TOOLS.map((item) => {
            const Icon = item.icon;
            const isActive = pathname.startsWith(item.href);
            return (
              <div key={item.href}>
                <Link
                  href={item.href}
                  className={`flex items-center gap-3 px-5 py-2.5 text-sm transition-colors ${
                    isActive ? "text-neutral-900 font-medium" : "text-neutral-600 hover:bg-neutral-50"
                  }`}
                >
                  <Icon className={`h-5 w-5 ${isActive ? "text-neutral-700" : "text-neutral-400"}`} />
                  {item.label}
                </Link>
                {/* GLE-210: Tools > Marketing expands into its three pages */}
                {item.href === "/collections/marketing" && isActive && (
                  <div className="pb-1">
                    {MARKETING_SUBNAV.map((sub) => {
                      const subActive = sub.exact ? pathname === sub.href : pathname.startsWith(sub.href);
                      return (
                        <Link
                          key={sub.href}
                          href={sub.href}
                          className={`block pl-[52px] pr-5 py-2 text-sm transition-colors ${
                            subActive ? "bg-neutral-100 text-neutral-900 font-medium" : "text-neutral-600 hover:bg-neutral-50"
                          }`}
                        >
                          {sub.label}
                        </Link>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })}
        </nav>

        {/* Storage meter */}
        <div className="px-5 py-4 border-t border-neutral-100">
          <div className="flex items-center gap-3">
            <div className="flex-1">
              <div className="h-1.5 bg-neutral-100 rounded-full overflow-hidden">
                <div
                  className="h-full bg-brand-500 rounded-full transition-all"
                  style={{ width: `${storagePercent}%` }}
                />
              </div>
              <p className="text-xs text-neutral-500 mt-1.5">
                {storageUsed.toFixed(1)} GB of {storageLimit} GB used
              </p>
            </div>
            <Link
              href="/collections?new=1"
              className="h-8 w-8 rounded-full border border-neutral-200 flex items-center justify-center text-neutral-400 hover:text-brand-600 hover:border-brand-300 transition-colors"
              title="New collection"
            >
              <PlusCircleIcon className="h-5 w-5" />
            </Link>
          </div>
        </div>
      </aside>

      {/* Main content */}
      <main className="flex-1 min-w-0">
        <div className="p-4 sm:p-6 lg:p-8 max-w-6xl">
          {children}
        </div>
      </main>
    </div>
  );
}
