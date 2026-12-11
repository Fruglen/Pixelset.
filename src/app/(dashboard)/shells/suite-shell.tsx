"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { NotificationBell } from "@/components/notification-bell";
import { PIXORA_WORDMARK } from "@/lib/brand-assets";
import { L, useDashT } from "@/components/dash-lang";
import { ChevronDownIcon, DashboardIcon, GalleryIcon, WebsiteIcon, StoreIcon, StudioIcon, EditorIcon, MobileIcon, HelpIcon } from "@/components/icons";

// Suite home shell: top bar only, no sidebar.
// Product switcher in the top bar: "Dashboard" with dropdown to all products.
// Suite shell: the account-wide dashboard layout.

const PRODUCTS = [
  { id: "gallery", label: "Client Gallery", href: "/collections", icon: GalleryIcon },
  { id: "website", label: "Website", href: "/website", icon: WebsiteIcon },
  { id: "store", label: "Store", href: "/store", icon: StoreIcon },
  { id: "studio", label: "Studio Manager", href: "/studio", icon: StudioIcon },
  { id: "mobile", label: "Mobile Gallery App", href: "/mobile-app", icon: MobileIcon },
  { id: "editor", label: "Photo Editor", href: "/editor", icon: EditorIcon },
];

function ProductSwitcherSuite() {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const pathname = usePathname();
  const { t } = useDashT();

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
        <DashboardIcon className="h-4 w-4 text-neutral-500" />
        <span><L>Dashboard</L></span>
        <ChevronDownIcon className="h-3.5 w-3.5 text-neutral-400" />
      </button>
      {open && (
        <div role="menu" className="absolute left-0 mt-2 w-56 rounded-lg border border-neutral-200 bg-white shadow-lift py-1 z-50">
          <Link href="/dashboard" className="flex items-center gap-2.5 px-4 py-2 text-sm hover:bg-neutral-50 transition-colors font-medium text-neutral-900">
            <DashboardIcon className="h-4 w-4 text-brand-600" /> <L>Dashboard</L>
          </Link>
          <div className="h-px bg-neutral-100 my-1" />
          {PRODUCTS.map((p) => {
            const Icon = p.icon;
            return (
              <Link
                key={p.id}
                href={p.href}
                className="flex items-center gap-2.5 px-4 py-2 text-sm text-neutral-600 hover:bg-neutral-50 transition-colors"
              >
                <Icon className="h-4 w-4 text-neutral-400" /> <L>{p.label}</L>
              </Link>
            );
          })}
        </div>
      )}
    </div>
  );
}

export function SuiteTopBar({ name, businessName, initial }: { name: string; businessName: string; initial: string }) {
  const router = useRouter();
  const { t } = useDashT();

  async function logout() {
    await fetch("/api/auth/logout", { method: "POST" });
    router.push("/login");
    router.refresh();
  }

  return (
    <header className="h-14 border-b border-neutral-200 bg-white flex items-center px-4 sm:px-6 gap-3 sm:gap-4 sticky top-0 z-20">
      <Link href="/dashboard" className="flex items-center gap-6 mr-auto sm:mr-4" aria-label="Home">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={PIXORA_WORDMARK} alt="Pixora" className="h-5 w-auto tracking-widest" />
      </Link>
      <ProductSwitcherSuite />
      <div className="flex-1" />
      <button className="text-neutral-400 hover:text-neutral-600 transition-colors" title="Help">
        <HelpIcon className="h-5 w-5" />
      </button>
      <NotificationBell />
      <div className="h-8 w-8 rounded-full bg-neutral-200 text-neutral-600 text-sm font-medium flex items-center justify-center">
        {initial}
      </div>
    </header>
  );
}

// Phone tab bar (design: B-Home). Mono caps, thin black rule on top, the
// current tab underlined in red. Wide screens use the top bar instead.
const TABS = [
  { label: "Home", href: "/dashboard" },
  { label: "Galleries", href: "/collections" },
  { label: "Bookings", href: "/studio/sessions" },
  { label: "Store", href: "/store" },
  { label: "Studio", href: "/studio" },
];

export function SuiteTabBar() {
  const pathname = usePathname();
  return (
    <nav aria-label="Main" className="md:hidden fixed bottom-0 inset-x-0 z-30 h-[68px] bg-white border-t-[1.5px] rule-ink flex pb-[env(safe-area-inset-bottom)]">
      {TABS.map((tab) => (
        <Link
          key={tab.href}
          href={tab.href}
          aria-current={pathname === tab.href ? "page" : undefined}
          className={`tabbar-item flex-1 min-w-0 flex items-center justify-center ${pathname === tab.href ? "is-active" : ""}`}
        >
          <L>{tab.label}</L>
        </Link>
      ))}
    </nav>
  );
}

export function SuiteShell({ children, name, businessName }: { children: React.ReactNode; name: string; businessName: string }) {
  const initial = (businessName || name || "P").charAt(0).toUpperCase();
  return (
    <div className="min-h-screen bg-white">
      <SuiteTopBar name={name} businessName={businessName} initial={initial} />
      <main className="p-4 sm:p-6 md:p-10 max-w-6xl mx-auto">
        {children}
      </main>
      <SuiteTabBar />
    </div>
  );
}
