"use client";

import { useEffect } from "react";
import { usePathname } from "next/navigation";

// Website batch 2 client helpers for the public site.

/** W53: blocks the right-click menu, long-press save and dragging on site
 *  images and videos while the owner has protection switched on. */
export function ImageGuard() {
  useEffect(() => {
    const isMedia = (t: EventTarget | null) => {
      const el = t as HTMLElement | null;
      if (!el || !el.closest || !el.closest(".site-root")) return false;
      return el.tagName === "IMG" || el.tagName === "VIDEO" || el.tagName === "PICTURE" || !!el.closest("[data-protect]");
    };
    const block = (e: Event) => {
      if (isMedia(e.target)) e.preventDefault();
    };
    document.addEventListener("contextmenu", block);
    document.addEventListener("dragstart", block);
    return () => {
      document.removeEventListener("contextmenu", block);
      document.removeEventListener("dragstart", block);
    };
  }, []);
  return null;
}

/** W55: counts a page view with a cookie free beacon. The server keeps only
 *  a daily hash for unique visitors, never the IP address. */
export function SiteBeacon({ slug, basePath }: { slug: string; basePath: string }) {
  const pathname = usePathname();
  useEffect(() => {
    let path = pathname || "/";
    if (basePath && path.startsWith(basePath)) path = path.slice(basePath.length) || "/";
    const body = JSON.stringify({ path, ref: document.referrer || "", w: window.innerWidth });
    const url = `/api/site/${encodeURIComponent(slug)}/view`;
    try {
      if (navigator.sendBeacon) {
        navigator.sendBeacon(url, new Blob([body], { type: "application/json" }));
        return;
      }
    } catch {
      // fall through to fetch
    }
    fetch(url, { method: "POST", body, headers: { "Content-Type": "application/json" }, keepalive: true }).catch(() => undefined);
  }, [pathname, slug, basePath]);
  return null;
}
