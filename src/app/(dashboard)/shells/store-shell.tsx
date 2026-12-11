"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import { L } from "@/components/dash-lang";
import { NotificationBell } from "@/components/notification-bell";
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

// Store shell: tabs-only layout (no sidebar).
// Header row with product switcher, then tabs below.
// Tabs: Get Started / Orders / Customers / Products / Taxes / Shipping / Coupons / Settings.

const PRODUCTS = [
  { id: "dashboard", label: "Dashboard", href: "/dashboard", icon: DashboardIcon },
  { id: "gallery", label: "Client Gallery", href: "/collections", icon: GalleryIcon },
  { id: "website", label: "Website", href: "/website", icon: WebsiteIcon },
  { id: "store", label: "Store", href: "/store", icon: StoreIcon },
  { id: "studio", label: "Studio Manager", href: "/studio", icon: StudioIcon },
  { id: "mobile", label: "Mobile Gallery App", href: "/mobile-app", icon: MobileIcon },
  { id: "editor", label: "Photo Editor", href: "/editor", icon: EditorIcon },
];

// Store tabs
const STORE_TABS = [
  { href: "/store", label: "Get Started", exact: true },
  { href: "/store/orders", label: "Orders" },
  { href: "/store/customers", label: "Customers" },
  { href: "/store/products", label: "Products" },
  { href: "/store/previews", label: "Previews" },
  { href: "/store/albums", label: "Albums" },
  { href: "/store/taxes", label: "Taxes" },
  { href: "/store/shipping", label: "Shipping" },
  { href: "/store/coupons", label: "Coupons" },
  { href: "/store/settings", label: "Settings" },
];

function ProductSwitcherStore() {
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
        <StoreIcon className="h-4 w-4 text-brand-600" />
        <span><L>Store</L></span>
        <ChevronDownIcon className="h-3.5 w-3.5 text-neutral-400" />
      </button>
      {open && (
        <div role="menu" className="absolute left-0 mt-2 w-56 rounded-lg border border-neutral-200 bg-white shadow-lift py-1 z-50">
          {PRODUCTS.map((p) => {
            const Icon = p.icon;
            const isCurrent = p.id === "store";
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

function StoreTabs({ newOrders = 0 }: { newOrders?: number }) {
  const pathname = usePathname();

  return (
    <div className="border-b border-neutral-200 flex gap-6 overflow-x-auto">
      {STORE_TABS.map((tab) => {
        const isActive = tab.exact
          ? pathname === tab.href
          : pathname.startsWith(tab.href) ||
            (tab.href === "/store/products" && pathname.startsWith("/store/price-sheets")) ||
            (tab.href === "/store/coupons" && pathname.startsWith("/store/gift-cards"));
        return (
          <Link
            key={tab.href}
            href={tab.href}
            className={`pb-3 text-sm whitespace-nowrap border-b-2 transition-colors ${
              isActive
                ? "border-brand-500 text-neutral-900 font-medium"
                : "border-transparent text-neutral-500 hover:text-neutral-700"
            }`}
          >
            <L>{tab.label}</L>
            {tab.label === "Orders" && newOrders > 0 && (
              <span className="ml-1.5 inline-flex items-center justify-center text-[10px] bg-neutral-900 text-white rounded-full px-1.5 py-0.5 min-w-[18px]">
                {newOrders}
              </span>
            )}
          </Link>
        );
      })}
    </div>
  );
}

export function StoreShell({
  children,
  name,
  businessName,
  newOrders = 0,
}: {
  children: React.ReactNode;
  name: string;
  businessName: string;
  newOrders?: number;
}) {
  const initial = (businessName || name || "P").charAt(0).toUpperCase();

  return (
    <div className="min-h-screen bg-white">
      {/* Header */}
      <header className="border-b border-neutral-200 bg-white sticky top-0 z-20">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 py-3 sm:py-4 flex items-center gap-3 sm:gap-4">
          <ProductSwitcherStore />
          <div className="flex-1" />
          <button className="text-neutral-400 hover:text-neutral-600 transition-colors" title="Help">
            <HelpIcon className="h-5 w-5" />
          </button>
          <NotificationBell />
          <div className="h-8 w-8 rounded-full bg-neutral-200 text-neutral-600 text-sm font-medium flex items-center justify-center">
            {initial}
          </div>
        </div>
        <div className="max-w-6xl mx-auto px-4 sm:px-6">
          <StoreTabs newOrders={newOrders} />
        </div>
      </header>

      {/* Main content */}
      <main className="max-w-6xl mx-auto p-4 sm:p-6">
        {children}
      </main>
    </div>
  );
}
