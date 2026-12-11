"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import type { NavItem } from "@/lib/site-options";

// Website batch 2 (W17, W18, W06): the public site menu. Pages with sub-pages
// open a dropdown (hover or tap on the caret on desktop); phones get a Menu
// button with large tap targets and the sub-pages listed under their parent.

export function navHref(basePath: string, href: string): string {
  if (href.startsWith("#")) return `${basePath}/${href}`;
  return href ? `${basePath}/${href}` : basePath || "/";
}

function isActive(item: NavItem, activeSlug: string): boolean {
  return item.slug === activeSlug || item.children.some((c) => c.slug === activeSlug);
}

function Dropdown({ item, basePath, activeSlug }: { item: NavItem; basePath: string; activeSlug: string }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const pathname = usePathname();
  useEffect(() => setOpen(false), [pathname]);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("mousedown", close);
      document.removeEventListener("keydown", esc);
    };
  }, [open]);
  return (
    <div ref={ref} className="relative flex items-center" onMouseEnter={() => setOpen(true)} onMouseLeave={() => setOpen(false)}>
      <Link href={navHref(basePath, item.href)} className={`site-nav-link ${isActive(item, activeSlug) ? "active" : ""}`}>
        {item.title}
      </Link>
      <button
        type="button"
        aria-label={`Show ${item.title} pages`}
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        className="site-nav-link ml-0.5 px-1 text-[10px]"
      >
        ▾
      </button>
      {open ? (
        <div className="absolute left-0 top-full pt-2 z-50 min-w-[13rem]">
          <div className="site-dropdown py-2 text-left">
            {item.children.map((c) => (
              <Link key={c.href} href={navHref(basePath, c.href)} className={`site-nav-link block px-4 py-2.5 ${c.slug === activeSlug ? "active" : ""}`}>
                {c.title}
              </Link>
            ))}
          </div>
        </div>
      ) : null}
    </div>
  );
}

/** Horizontal menu for tablets and desktops. */
export function DesktopNav({ items, basePath, activeSlug, className }: { items: NavItem[]; basePath: string; activeSlug: string; className?: string }) {
  return (
    <nav className={className} aria-label="Main">
      {items.map((item) =>
        item.children.length ? (
          <Dropdown key={item.href || "home"} item={item} basePath={basePath} activeSlug={activeSlug} />
        ) : (
          <Link key={item.href || "home"} href={navHref(basePath, item.href)} className={`site-nav-link ${item.slug === activeSlug ? "active" : ""}`}>
            {item.title}
          </Link>
        )
      )}
    </nav>
  );
}

/** Vertical menu for the sidebar header; sub-pages sit under their parent. */
export function VerticalNav({ items, basePath, activeSlug, gapClass }: { items: NavItem[]; basePath: string; activeSlug: string; gapClass: string }) {
  return (
    <nav className={gapClass} aria-label="Main">
      {items.map((item) => (
        <div key={item.href || "home"}>
          <Link href={navHref(basePath, item.href)} className={`site-nav-link block py-1 ${isActive(item, activeSlug) ? "active" : ""}`}>
            {item.title}
          </Link>
          {item.children.length ? (
            <div className="pl-4 mt-1 space-y-1 border-l" style={{ borderColor: "color-mix(in srgb, var(--s-text) 15%, transparent)" }}>
              {item.children.map((c) => (
                <Link key={c.href} href={navHref(basePath, c.href)} className={`site-nav-link block py-1 text-[0.85em] ${c.slug === activeSlug ? "active" : ""}`}>
                  {c.title}
                </Link>
              ))}
            </div>
          ) : null}
        </div>
      ))}
    </nav>
  );
}

/** Phone menu: a 44px Menu button that opens a full width list. */
export function MobileNav({ items, basePath, activeSlug, align = "right" }: { items: NavItem[]; basePath: string; activeSlug: string; align?: "right" | "center" }) {
  const [open, setOpen] = useState(false);
  const pathname = usePathname();
  useEffect(() => setOpen(false), [pathname]);
  if (items.length === 0) return null;
  return (
    <div className={`md:hidden ${align === "center" ? "flex flex-col items-center" : ""}`}>
      <button
        type="button"
        aria-expanded={open}
        aria-label={open ? "Close menu" : "Open menu"}
        onClick={() => setOpen((o) => !o)}
        className="site-nav-link inline-flex items-center justify-center gap-2 min-h-[44px] min-w-[44px] px-2"
      >
        <span aria-hidden className="text-lg leading-none">{open ? "✕" : "☰"}</span>
        <span>Menu</span>
      </button>
      {open ? (
        <div className="site-mobile-menu fixed left-0 right-0 z-50 px-6 pb-6 pt-2 text-left" style={{ top: "auto" }}>
          {items.map((item) => (
            <div key={item.href || "home"} className="border-b" style={{ borderColor: "color-mix(in srgb, var(--s-text) 10%, transparent)" }}>
              <Link href={navHref(basePath, item.href)} onClick={() => setOpen(false)} className={`site-nav-link flex items-center min-h-[48px] ${isActive(item, activeSlug) ? "active" : ""}`}>
                {item.title}
              </Link>
              {item.children.map((c) => (
                <Link key={c.href} href={navHref(basePath, c.href)} onClick={() => setOpen(false)} className={`site-nav-link flex items-center min-h-[44px] pl-5 text-[0.9em] ${c.slug === activeSlug ? "active" : ""}`}>
                  {c.title}
                </Link>
              ))}
            </div>
          ))}
        </div>
      ) : null}
    </div>
  );
}
