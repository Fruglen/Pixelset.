"use client";

import { useEffect } from "react";

/**
 * Turns on scroll reveal for the public pages: `.mk-reveal` blocks rise and
 * fade, `.mk-lines` headings slide up line by line, and `[data-count]`
 * numbers count up once. Everything is fully visible without JS; the hidden
 * state only applies once `.mk-js` is added here, and reduced-motion users
 * get the final state straight away.
 */
export function RevealOnScroll() {
  useEffect(() => {
    const root = document.querySelector(".mkt");
    if (!root || !("IntersectionObserver" in window)) return;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    root.classList.add("mk-js");
    const els = Array.from(root.querySelectorAll<HTMLElement>(".mk-reveal, .mk-lines, [data-count]"));

    const countUp = (el: HTMLElement) => {
      const target = Number(el.dataset.count || "0");
      const prefix = el.dataset.prefix || "";
      const suffix = el.dataset.suffix || "";
      if (reduced || !Number.isFinite(target)) {
        el.textContent = `${prefix}${target.toLocaleString("en-US")}${suffix}`;
        return;
      }
      const start = performance.now();
      const dur = 1600;
      const step = (now: number) => {
        const k = Math.min(1, (now - start) / dur);
        const eased = 1 - Math.pow(1 - k, 4);
        el.textContent = `${prefix}${Math.round(target * eased).toLocaleString("en-US")}${suffix}`;
        if (k < 1) requestAnimationFrame(step);
      };
      requestAnimationFrame(step);
    };

    const show = (el: HTMLElement) => {
      el.classList.add("mk-in");
      if (el.dataset.count !== undefined && !el.dataset.counted) {
        el.dataset.counted = "1";
        countUp(el);
      }
    };

    const io = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          if (e.isIntersecting) {
            show(e.target as HTMLElement);
            io.unobserve(e.target);
          }
        }
      },
      { rootMargin: "0px 0px -8% 0px", threshold: 0.08 },
    );
    els.forEach((el) => {
      // Anything already on screen at load shows on the next frame, so the
      // entrance still plays.
      if (el.getBoundingClientRect().top < window.innerHeight * 0.92) requestAnimationFrame(() => requestAnimationFrame(() => show(el)));
      else io.observe(el);
    });
    return () => io.disconnect();
  }, []);
  return null;
}
