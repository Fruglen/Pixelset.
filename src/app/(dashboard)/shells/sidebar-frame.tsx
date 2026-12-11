"use client";

import { useEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";

// Shared frame for the dashboard areas that have a left sidebar.
// Wide screens: the sidebar sits beside the page, as before.
// Phones and small tablets: a top bar with a menu button opens the same
// sidebar as a drawer. The drawer closes on navigation, on Escape and on a
// tap outside, and the page behind it doesn't scroll while it is open.
export function SidebarFrame({
  label,
  sidebar,
  sidebarClassName = "w-72",
  background = "bg-white",
  children,
}: {
  label: React.ReactNode;
  sidebar: React.ReactNode;
  sidebarClassName?: string;
  background?: string;
  children: React.ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const pathname = usePathname();
  const menuButton = useRef<HTMLButtonElement>(null);
  const drawer = useRef<HTMLElement>(null);

  useEffect(() => setOpen(false), [pathname]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setOpen(false);
        menuButton.current?.focus();
      }
    };
    document.addEventListener("keydown", onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    drawer.current?.querySelector<HTMLElement>("a, button")?.focus();
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = prev;
    };
  }, [open]);

  return (
    <div className={`min-h-screen ${background} md:flex`}>
      <div className="md:hidden sticky top-0 z-30 h-14 flex items-center gap-2 px-2 border-b border-neutral-200 bg-white">
        <button
          ref={menuButton}
          type="button"
          onClick={() => setOpen(true)}
          aria-label="Open menu"
          aria-expanded={open}
          aria-controls="dashboard-drawer"
          className="h-11 w-11 inline-flex items-center justify-center rounded-lg text-neutral-700 hover:bg-neutral-100 active:bg-neutral-200"
        >
          <svg className="h-6 w-6" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.75} strokeLinecap="round" aria-hidden="true">
            <path d="M4 7h16M4 12h16M4 17h16" />
          </svg>
        </button>
        <div className="min-w-0 flex-1 truncate text-sm font-medium text-neutral-900">{label}</div>
      </div>

      {open && (
        <div className="md:hidden fixed inset-0 z-40 bg-black/40" onClick={() => setOpen(false)} aria-hidden="true" />
      )}

      <aside
        id="dashboard-drawer"
        ref={drawer}
        aria-label="Main menu"
        className={`${sidebarClassName} max-w-[85vw] border-r border-neutral-200 bg-white flex flex-col shrink-0
          fixed inset-y-0 left-0 z-50 h-[100dvh] overflow-y-auto transition-transform duration-200 ease-out
          md:sticky md:top-0 md:z-auto md:h-screen md:max-w-none md:translate-x-0 md:visible
          ${open ? "translate-x-0 visible shadow-2xl" : "-translate-x-full invisible"}`}
      >
        {sidebar}
      </aside>

      <div className="flex-1 min-w-0">{children}</div>
    </div>
  );
}
