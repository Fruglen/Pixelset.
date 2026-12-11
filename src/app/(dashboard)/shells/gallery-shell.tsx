"use client";

import Link from "next/link";
import { SidebarFrame } from "./sidebar-frame";
import { useEffect, useRef, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { NotificationBell } from "@/components/notification-bell";
import { L, useDashT } from "@/components/dash-lang";
import {
  ChevronDownIcon,
  DashboardIcon,
  GalleryIcon,
  WebsiteIcon,
  StoreIcon,
  StudioIcon,
  EditorIcon,
  MobileIcon,
  HelpIcon,
  SettingsIcon,
} from "@/components/icons";

// Client Gallery shell: white sidebar ~300px, right border.
// Sidebar header: product icon + "Client Gallery" switcher, help, bell, avatar.
// Nav: Collections, Library, Starred, Trash, Homepage, Settings; "Tools" section; Marketing.
// Bottom: storage meter.
// Client Gallery shell: left sidebar with the gallery sections.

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
  { href: "/collections/storage", label: "Storage", icon: LibraryIcon },
  { href: "/collections/homepage", label: "Homepage", icon: HomepageIcon },
  { href: "/collections/settings", label: "Settings", icon: SettingsIcon },
];

const GALLERY_TOOLS = [
  { href: "/collections/marketing", label: "Marketing", icon: MarketingIcon },
];

const MARKETING_SUBNAV = [
  { href: "/collections/marketing", label: "Email Campaigns", exact: true },
  { href: "/collections/marketing/contacts", label: "Contacts" },
  { href: "/collections/marketing/signup", label: "Sign-up page" },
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
        <span><L>Client Gallery</L></span>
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
                <Icon className={`h-4 w-4 ${isCurrent ? "text-brand-600" : "text-neutral-400"}`} /> <L>{p.label}</L>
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
  const storagePercent = storageLimit > 0 ? Math.min(100, Math.round((storageUsed / storageLimit) * 100)) : 100;
  const fmtGb = (gb: number) => (gb >= 1024 ? `${(gb / 1024).toFixed(gb % 1024 === 0 ? 0 : 1)} TB` : gb >= 1 ? `${gb.toFixed(gb >= 100 ? 0 : 1)} GB` : `${Math.round(gb * 1024)} MB`);
  // G92: the left menu can be hidden on wide screens for a wider workspace.
  const [collapsed, setCollapsed] = useState(false);
  useEffect(() => {
    try {
      setCollapsed(window.localStorage.getItem("pixora-gallery-menu") === "hidden");
    } catch {}
  }, []);
  const toggleMenu = (hide: boolean) => {
    setCollapsed(hide);
    try {
      window.localStorage.setItem("pixora-gallery-menu", hide ? "hidden" : "shown");
    } catch {}
  };

  return (
    <SidebarFrame
      label="Client Gallery"
      sidebarClassName={collapsed ? "w-72 md:hidden" : "w-72"}
      background="bg-white"
      sidebar={
        <>
        {/* Sidebar header */}
        <div className="px-5 py-4 flex items-center gap-3">
          <ProductSwitcherGallery />
          <div className="flex-1" />
          <button
            type="button"
            onClick={() => toggleMenu(true)}
            className="hidden md:inline-flex text-neutral-400 hover:text-neutral-600 transition-colors"
            title="Hide menu"
            aria-label="Hide menu"
          >
            <svg className="h-5 w-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.5} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <rect x="3" y="4" width="18" height="16" rx="2" />
              <path d="M9 4v16M15 10l-2 2 2 2" />
            </svg>
          </button>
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
                <L>{item.label}</L>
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
                  <L>{item.label}</L>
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
                          <L>{sub.label}</L>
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
              <Link href="/collections/storage" className="block text-xs text-neutral-500 mt-1.5 hover:text-neutral-800 hover:underline">
                {fmtGb(storageUsed)} of {fmtGb(storageLimit)} used
              </Link>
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
        </>
      }
    >
      {collapsed && (
        <button
          type="button"
          onClick={() => toggleMenu(false)}
          className="hidden md:inline-flex fixed left-3 top-3 z-30 h-10 w-10 items-center justify-center rounded-lg border border-neutral-200 bg-white text-neutral-600 shadow-sm hover:bg-neutral-50"
          title="Show menu"
          aria-label="Show menu"
        >
          <svg className="h-5 w-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.75} strokeLinecap="round" aria-hidden="true">
            <path d="M4 7h16M4 12h16M4 17h16" />
          </svg>
        </button>
      )}
      <main className={`min-w-0 ${collapsed ? "md:pl-12" : ""}`}>
        <div className="p-4 sm:p-6 md:p-8 max-w-6xl">
          {children}
        </div>
      </main>
    </SidebarFrame>
  );
}
