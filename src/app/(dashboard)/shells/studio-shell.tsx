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

// Studio Manager shell: white sidebar ~300px, right border.
// Sidebar header: product icon + "Studio Manager" switcher, help, bell, avatar.
// Nav: Home, Projects, Contacts, Inbox, Documents, Sessions, Payments, Bookings.
// Prominent "+ Create" menu at the top.
// Matches Pixieset's studio.pixieset.com layout exactly.

const PRODUCTS = [
  { id: "dashboard", label: "Dashboard", href: "/dashboard", icon: DashboardIcon },
  { id: "gallery", label: "Client Gallery", href: "/collections", icon: GalleryIcon },
  { id: "website", label: "Website", href: "/website", icon: WebsiteIcon },
  { id: "store", label: "Store", href: "/store", icon: StoreIcon },
  { id: "studio", label: "Studio Manager", href: "/studio", icon: StudioIcon },
  { id: "mobile", label: "Mobile Gallery App", href: "/mobile-app", icon: MobileIcon },
  { id: "editor", label: "Photo Editor", href: "/editor", icon: EditorIcon },
];

// Nav items for studio shell
const STUDIO_NAV = [
  { href: "/studio", label: "Home", icon: HomeIcon, exact: true },
  { href: "/studio/projects", label: "Projects", icon: ProjectsIcon },
  { href: "/studio/contacts", label: "Contacts", icon: ContactsIcon },
  { href: "/studio/inbox", label: "Inbox", icon: InboxIcon },
];

// Documents submenu (Pixieset §6g). Invoices live under Payments (§6e).
const STUDIO_DOCUMENTS = [
  { href: "/studio/contracts", label: "Contracts" },
  { href: "/studio/questionnaires", label: "Questionnaires" },
  { href: "/studio/quotes", label: "Quotes" },
  { href: "/studio/forms", label: "Lead Forms" },
];

const STUDIO_NAV_BOTTOM: { href: string; label: string; icon: (p: { className?: string }) => JSX.Element; also?: string[] }[] = [
  { href: "/studio/sessions", label: "Sessions", icon: SessionsIcon },
  // GLE-216: Payments sub-nav = Invoices / Payment Links / Transactions / Payouts / Reports.
  { href: "/studio/reports", label: "Payments", icon: PaymentsIcon, also: ["/studio/invoices"] },
  { href: "/studio/calendar", label: "Bookings", icon: BookingsIcon },
];

// GLE-216: Templates (Pixieset §6h), TOOLS grouping, after Documents.
const STUDIO_TEMPLATES = { href: "/studio/templates", label: "Templates" };

const STUDIO_SETTINGS = [
  { href: "/studio/settings", label: "Settings", icon: SettingsIcon },
  { href: "/studio/automations", label: "Automations", icon: AutomationsIcon },
];

// Create menu items
const CREATE_ITEMS = [
  { href: "/studio/projects?new=1", label: "Project" },
  { href: "/studio/invoices?new=1", label: "Invoice" },
  { href: "/studio/contracts?new=1", label: "Contract" },
  { href: "/studio/questionnaires?new=1", label: "Questionnaire" },
  { href: "/studio/quotes?new=1", label: "Quote" },
  { href: "/studio/sessions?new=1", label: "Session" },
];

// Simple icons for studio nav
function HomeIcon({ className }: { className?: string }) {
  return (
    <svg className={className ?? "h-5 w-5"} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.5} strokeLinecap="round" strokeLinejoin="round">
      <path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />
      <polyline points="9 22 9 12 15 12 15 22" />
    </svg>
  );
}

function ProjectsIcon({ className }: { className?: string }) {
  return (
    <svg className={className ?? "h-5 w-5"} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.5} strokeLinecap="round" strokeLinejoin="round">
      <rect x="3" y="3" width="7" height="7" />
      <rect x="14" y="3" width="7" height="7" />
      <rect x="14" y="14" width="7" height="7" />
      <rect x="3" y="14" width="7" height="7" />
    </svg>
  );
}

function ContactsIcon({ className }: { className?: string }) {
  return (
    <svg className={className ?? "h-5 w-5"} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.5} strokeLinecap="round" strokeLinejoin="round">
      <path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" />
      <circle cx="9" cy="7" r="4" />
      <path d="M23 21v-2a4 4 0 0 0-3-3.87" />
      <path d="M16 3.13a4 4 0 0 1 0 7.75" />
    </svg>
  );
}

function InboxIcon({ className }: { className?: string }) {
  return (
    <svg className={className ?? "h-5 w-5"} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.5} strokeLinecap="round" strokeLinejoin="round">
      <polyline points="22 12 16 12 14 15 10 15 8 12 2 12" />
      <path d="M5.45 5.11L2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.45-6.89A2 2 0 0 0 16.76 4H7.24a2 2 0 0 0-1.79 1.11z" />
    </svg>
  );
}

function DocumentsIcon({ className }: { className?: string }) {
  return (
    <svg className={className ?? "h-5 w-5"} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.5} strokeLinecap="round" strokeLinejoin="round">
      <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
      <polyline points="14 2 14 8 20 8" />
      <line x1="16" y1="13" x2="8" y2="13" />
      <line x1="16" y1="17" x2="8" y2="17" />
    </svg>
  );
}

function TemplatesIcon({ className }: { className?: string }) {
  return (
    <svg className={className ?? "h-5 w-5"} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.5} strokeLinecap="round" strokeLinejoin="round">
      <rect x="3" y="3" width="18" height="18" rx="2" />
      <line x1="3" y1="9" x2="21" y2="9" />
      <line x1="9" y1="21" x2="9" y2="9" />
    </svg>
  );
}

function SessionsIcon({ className }: { className?: string }) {
  return (
    <svg className={className ?? "h-5 w-5"} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.5} strokeLinecap="round" strokeLinejoin="round">
      <circle cx="12" cy="12" r="10" />
      <polyline points="12 6 12 12 16 14" />
    </svg>
  );
}

function PaymentsIcon({ className }: { className?: string }) {
  return (
    <svg className={className ?? "h-5 w-5"} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.5} strokeLinecap="round" strokeLinejoin="round">
      <line x1="12" y1="1" x2="12" y2="23" />
      <path d="M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6" />
    </svg>
  );
}

function BookingsIcon({ className }: { className?: string }) {
  return (
    <svg className={className ?? "h-5 w-5"} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.5} strokeLinecap="round" strokeLinejoin="round">
      <rect x="3" y="4" width="18" height="18" rx="2" ry="2" />
      <line x1="16" y1="2" x2="16" y2="6" />
      <line x1="8" y1="2" x2="8" y2="6" />
      <line x1="3" y1="10" x2="21" y2="10" />
    </svg>
  );
}

function AutomationsIcon({ className }: { className?: string }) {
  return (
    <svg className={className ?? "h-5 w-5"} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.5} strokeLinecap="round" strokeLinejoin="round">
      <polyline points="16 3 21 3 21 8" />
      <line x1="4" y1="20" x2="21" y2="3" />
      <polyline points="21 16 21 21 16 21" />
      <line x1="15" y1="15" x2="21" y2="21" />
      <line x1="4" y1="4" x2="9" y2="9" />
    </svg>
  );
}

function PlusIcon({ className }: { className?: string }) {
  return (
    <svg className={className ?? "h-4 w-4"} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
      <line x1="12" y1="5" x2="12" y2="19" />
      <line x1="5" y1="12" x2="19" y2="12" />
    </svg>
  );
}

function ProductSwitcherStudio() {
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
        <StudioIcon className="h-4 w-4 text-brand-600" />
        <span>Studio Manager</span>
        <ChevronDownIcon className="h-3.5 w-3.5 text-neutral-400" />
      </button>
      {open && (
        <div role="menu" className="absolute left-0 mt-2 w-56 rounded-lg border border-neutral-200 bg-white shadow-lift py-1 z-50">
          {PRODUCTS.map((p) => {
            const Icon = p.icon;
            const isCurrent = p.id === "studio";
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

function CreateMenu() {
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
        className="w-full flex items-center justify-center gap-2 px-4 py-2.5 bg-brand-500 hover:bg-brand-600 text-white text-sm font-medium rounded-lg transition-colors"
        aria-haspopup="menu"
        aria-expanded={open}
      >
        <PlusIcon className="h-4 w-4" />
        <span>Create</span>
      </button>
      {open && (
        <div role="menu" className="absolute left-0 right-0 mt-2 rounded-lg border border-neutral-200 bg-white shadow-lift py-1 z-50">
          {CREATE_ITEMS.map((item) => (
            <Link
              key={item.href}
              href={item.href}
              className="flex items-center px-4 py-2 text-sm text-neutral-600 hover:bg-neutral-50 transition-colors"
            >
              {item.label}
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}

function DocumentsDropdown({ unreadContracts = 0 }: { unreadContracts?: number }) {
  const [open, setOpen] = useState(false);
  const pathname = usePathname();
  const isActive = STUDIO_DOCUMENTS.some((d) => pathname.startsWith(d.href));

  return (
    <div>
      <button
        onClick={() => setOpen((o) => !o)}
        className={`w-full flex items-center gap-3 px-5 py-2.5 text-sm transition-colors ${
          isActive ? "bg-neutral-100 text-neutral-900 font-medium" : "text-neutral-600 hover:bg-neutral-50"
        }`}
      >
        <DocumentsIcon className={`h-5 w-5 ${isActive ? "text-neutral-700" : "text-neutral-400"}`} />
        <span className="flex-1 text-left">Documents</span>
        <ChevronDownIcon className={`h-3.5 w-3.5 text-neutral-400 transition-transform ${open ? "rotate-180" : ""}`} />
      </button>
      {open && (
        <div className="ml-8 border-l border-neutral-200">
          {STUDIO_DOCUMENTS.map((item) => {
            const isSubActive = pathname.startsWith(item.href);
            return (
              <Link
                key={item.href}
                href={item.href}
                className={`flex items-center pl-4 py-2 text-sm transition-colors ${
                  isSubActive ? "text-neutral-900 font-medium" : "text-neutral-500 hover:text-neutral-700"
                }`}
              >
                {item.label}
              </Link>
            );
          })}
        </div>
      )}
    </div>
  );
}

export function StudioShell({
  children,
  name,
  businessName,
  unreadInbox = 0,
}: {
  children: React.ReactNode;
  name: string;
  businessName: string;
  unreadInbox?: number;
}) {
  const pathname = usePathname();
  const initial = (businessName || name || "P").charAt(0).toUpperCase();
  // Mobile fix 2026-12-10: off-canvas drawer below lg (same pattern as the
  // Client Gallery shell), instead of a fixed 288px sidebar on phones.
  const [navOpen, setNavOpen] = useState(false);
  useEffect(() => setNavOpen(false), [pathname]);

  return (
    <div className="min-h-screen bg-white lg:flex">
      {/* Mobile top bar (hidden on desktop) */}
      <div className="lg:hidden sticky top-0 z-40 h-14 border-b border-neutral-200 bg-white flex items-center gap-3 px-4">
        <button onClick={() => setNavOpen(true)} aria-label="Open navigation" className="p-1 -ml-1 text-neutral-600">
          <MenuIcon className="h-6 w-6" />
        </button>
        <ProductSwitcherStudio />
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
          <ProductSwitcherStudio />
          <div className="flex-1" />
          <button className="text-neutral-400 hover:text-neutral-600 transition-colors" title="Help">
            <HelpIcon className="h-5 w-5" />
          </button>
          <NotificationBell />
          <div className="h-7 w-7 rounded-full bg-neutral-200 text-neutral-600 text-xs font-medium flex items-center justify-center">
            {initial}
          </div>
        </div>

        {/* Create menu */}
        <div className="px-5 mb-4">
          <CreateMenu />
        </div>

        {/* Nav */}
        <nav className="flex-1 py-2 overflow-y-auto">
          {STUDIO_NAV.map((item) => {
            const Icon = item.icon;
            const isActive = item.exact ? pathname === item.href : pathname.startsWith(item.href);
            const showBadge = item.label === "Inbox" && unreadInbox > 0;
            return (
              <Link
                key={item.href}
                href={item.href}
                className={`flex items-center gap-3 px-5 py-2.5 text-sm transition-colors ${
                  isActive ? "bg-neutral-100 text-neutral-900 font-medium" : "text-neutral-600 hover:bg-neutral-50"
                }`}
              >
                <Icon className={`h-5 w-5 ${isActive ? "text-neutral-700" : "text-neutral-400"}`} />
                <span className="flex-1">{item.label}</span>
                {showBadge && (
                  <span className="inline-flex items-center justify-center text-[10px] bg-neutral-900 text-white rounded-full px-1.5 py-0.5 min-w-[18px]">
                    {unreadInbox}
                  </span>
                )}
              </Link>
            );
          })}

          {/* Documents dropdown */}
          <DocumentsDropdown />

          {/* Templates (TOOLS, after Documents) */}
          {(() => {
            const isActive = pathname.startsWith(STUDIO_TEMPLATES.href);
            return (
              <Link
                href={STUDIO_TEMPLATES.href}
                className={`flex items-center gap-3 px-5 py-2.5 text-sm transition-colors ${
                  isActive ? "bg-neutral-100 text-neutral-900 font-medium" : "text-neutral-600 hover:bg-neutral-50"
                }`}
              >
                <TemplatesIcon className={`h-5 w-5 ${isActive ? "text-neutral-700" : "text-neutral-400"}`} />
                {STUDIO_TEMPLATES.label}
              </Link>
            );
          })()}

          {/* Bottom nav items */}
          <div className="mt-4 pt-4 border-t border-neutral-100">
            {STUDIO_NAV_BOTTOM.map((item) => {
              const Icon = item.icon;
              const isActive = pathname.startsWith(item.href) || (item.also ?? []).some((h) => pathname.startsWith(h));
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
          </div>

          {/* Settings section */}
          <div className="mt-6 px-5">
            <p className="text-[11px] font-medium uppercase tracking-wider text-neutral-400 mb-2">Settings</p>
          </div>
          {STUDIO_SETTINGS.map((item) => {
            const Icon = item.icon;
            const isActive = pathname.startsWith(item.href);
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
        </nav>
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
