"use client";

import { useEffect } from "react";

/**
 * Turns on scroll reveal for every `.mk-reveal` inside the public page root.
 * Content is fully visible without JS; the hidden state only applies once
 * `.mk-js` is added here, and reduced-motion users never see the motion.
 */
export function RevealOnScroll() {
  useEffect(() => {
    const root = document.querySelector(".mkt");
    if (!root || !("IntersectionObserver" in window)) return;
    root.classList.add("mk-js");
    const els = Array.from(root.querySelectorAll<HTMLElement>(".mk-reveal"));
    const io = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          if (e.isIntersecting) {
            e.target.classList.add("mk-in");
            io.unobserve(e.target);
          }
        }
      },
      { rootMargin: "0px 0px -8% 0px", threshold: 0.08 },
    );
    els.forEach((el) => {
      // Anything already on screen at load shows immediately.
      if (el.getBoundingClientRect().top < window.innerHeight) el.classList.add("mk-in");
      else io.observe(el);
    });
    return () => io.disconnect();
  }, []);
  return null;
}
