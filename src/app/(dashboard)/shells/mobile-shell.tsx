"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import { L } from "@/components/dash-lang";
import { NotificationBell } from "@/components/notification-bell";
import { PIXORA_WORDMARK } from "@/lib/brand-assets";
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
} from "@/components/icons";

// GLE-218: Mobile Gallery App shell (inventory §7). Top bar with the PIXORA
// wordmark, the "Mobile Gallery App" product switcher (yellow icon),
// help, bell and avatar, then the Apps / Settings content tabs.

const PRODUCTS = [
  { id: "dashboard", label: "Dashboard", href: "/dashboard", icon: DashboardIcon },
  { id: "gallery", label: "Client Gallery", href: "/collections", icon: GalleryIcon },
  { id: "website", label: "Website", href: "/website", icon: WebsiteIcon },
  { id: "store", label: "Store", href: "/store", icon: StoreIcon },
  { id: "studio", label: "Studio Manager", href: "/studio", icon: StudioIcon },
  { id: "mobile", label: "Mobile Gallery App", href: "/mobile-app", icon: MobileIcon },
  { id: "editor", label: "Photo Editor", href: "/editor", icon: EditorIcon },
];

const MOBILE_TABS = [
  { href: "/mobile-app", label: "Apps" },
  { href: "/mobile-app/settings", label: "Settings" },
];

function ProductSwitcherMobile() {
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
        <MobileIcon className="h-4 w-4 text-amber-500" />
        <span><L>Mobile Gallery App</L></span>
        <ChevronDownIcon className="h-3.5 w-3.5 text-neutral-400" />
      </button>
      {open && (
        <div role="menu" className="absolute left-0 mt-2 w-56 rounded-lg border border-neutral-200 bg-white shadow-lift py-1 z-50">
          {PRODUCTS.map((p) => {
            const Icon = p.icon;
            const isCurrent = p.id === "mobile";
            return (
              <Link
                key={p.id}
                href={p.href}
                className={`flex items-center gap-2.5 px-4 py-2 text-sm hover:bg-neutral-50 transition-colors ${isCurrent ? "font-medium text-neutral-900" : "text-neutral-600"}`}
              >
                <Icon className={`h-4 w-4 ${isCurrent ? "text-amber-500" : "text-neutral-400"}`} /> <L>{p.label}</L>
              </Link>
            );
          })}
        </div>
      )}
    </div>
  );
}

function MobileTabs() {
  const pathname = usePathname();
  const onSettings = pathname === "/mobile-app/settings" || pathname.startsWith("/mobile-app/settings/");
  return (
    <div className="border-b border-neutral-200 flex gap-6 overflow-x-auto">
      {MOBILE_TABS.map((tab) => {
        const isActive = tab.label === "Settings" ? onSettings : !onSettings;
        return (
          <Link
            key={tab.href}
            href={tab.href}
            className={`pb-3 text-sm whitespace-nowrap border-b-2 transition-colors ${
              isActive ? "border-brand-500 text-neutral-900 font-medium" : "border-transparent text-neutral-500 hover:text-neutral-700"
            }`}
          >
            <L>{tab.label}</L>
          </Link>
        );
      })}
    </div>
  );
}

export function MobileShell({
  children,
  name,
  businessName,
}: {
  children: React.ReactNode;
  name: string;
  businessName: string;
}) {
  const initial = (businessName || name || "P").charAt(0).toUpperCase();

  return (
    <div className="min-h-screen bg-white">
      <header className="border-b border-neutral-200 bg-white sticky top-0 z-20">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 py-3 sm:py-4 flex items-center gap-3 sm:gap-4">
          <Link href="/dashboard" className="flex items-center mr-4" aria-label="Home">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={PIXORA_WORDMARK} alt="Pixora" className="h-5 w-auto" />
          </Link>
          <ProductSwitcherMobile />
          <div className="flex-1" />
          <Link href="/help" className="text-neutral-400 hover:text-neutral-600 transition-colors" title="Help">
            <HelpIcon className="h-5 w-5" />
          </Link>
          <NotificationBell />
          <div className="h-8 w-8 rounded-full bg-brand-100 text-brand-700 text-sm font-medium flex items-center justify-center">
            {initial}
          </div>
        </div>
        <div className="max-w-6xl mx-auto px-4 sm:px-6">
          <MobileTabs />
        </div>
      </header>

      <main className="max-w-6xl mx-auto p-4 sm:p-6">{children}</main>
    </div>
  );
}
