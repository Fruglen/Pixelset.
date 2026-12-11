"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { Wordmark } from "./wordmark";
import { Arrow } from "./ui";

const NAV = [
  { href: "/features", label: "Client Gallery" },
  { href: "/#video", label: "Video delivery" },
  { href: "/pricing", label: "Pricing" },
  { href: "/#faq", label: "FAQ" },
];

export function SiteHeader() {
  const [open, setOpen] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  const pathname = usePathname();

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 8);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  useEffect(() => setOpen(false), [pathname]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("keydown", onKey);
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = "";
    };
  }, [open]);

  return (
    <header
      className={`mk-header sticky top-0 z-40 border-b ${
        scrolled || open ? "mk-glass border-black/[.06]" : "bg-transparent border-transparent"
      }`}
    >
      <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-3 mk-btn mk-btn-dark">
        Skip to content
      </a>
      <div className="mk-container h-[68px] flex items-center justify-between gap-6">
        <Link href="/" aria-label="Pixora home" className="mk-focus rounded">
          <Wordmark />
        </Link>
        <nav aria-label="Main" className="hidden lg:flex items-center gap-9">
          {NAV.map((n) => (
            <Link
              key={n.href}
              href={n.href}
              className="mk-navlink mk-focus rounded"
              aria-current={pathname === n.href ? "page" : undefined}
            >
              {n.label}
            </Link>
          ))}
        </nav>
        <div className="hidden lg:flex items-center gap-3">
          <Link href="/login" className="mk-navlink mk-focus rounded mr-3">
            Log in
          </Link>
          <Link href="/signup" className="mk-btn mk-btn-dark !min-h-[38px] !px-[1.1rem] text-[0.84rem]">
            Start free <Arrow />
          </Link>
        </div>
        <button
          type="button"
          className="lg:hidden mk-focus -mr-2 h-11 w-11 inline-flex items-center justify-center rounded-full"
          aria-expanded={open}
          aria-controls="mk-mobile-nav"
          aria-label={open ? "Close menu" : "Open menu"}
          onClick={() => setOpen((v) => !v)}
        >
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
            {open ? <path d="M6 6l12 12M18 6L6 18" /> : <path d="M4 8h16M4 16h16" />}
          </svg>
        </button>
      </div>
      {open && (
        <div id="mk-mobile-nav" className="lg:hidden border-t border-black/[.06] bg-white/95 backdrop-blur-xl h-[calc(100dvh-68px)] overflow-y-auto">
          <nav aria-label="Mobile" className="mk-container py-6 flex flex-col mk-rise">
            {NAV.map((n) => (
              <Link key={n.href} href={n.href} className="text-[2rem] font-semibold tracking-[-0.04em] py-3.5 border-b border-[var(--mk-line)] flex items-center justify-between">
                {n.label}
              </Link>
            ))}
            <div className="mt-8 grid gap-3">
              <Link href="/signup" className="mk-btn mk-btn-dark w-full">
                Start free
              </Link>
              <Link href="/login" className="mk-btn mk-btn-ghost w-full">
                Log in
              </Link>
            </div>
          </nav>
        </div>
      )}
    </header>
  );
}
