"use client";

import { useEffect } from "react";

/**
 * Smooth scrolling and scroll-linked reveals, the same setup as the FutureMK
 * site: Lenis drives the scroll, GSAP's ticker drives Lenis, and ScrollTrigger
 * lifts each `[data-rise]` block into place as it arrives. Nothing runs for
 * people who ask for reduced motion.
 */
export function SmoothScroll() {
  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    let cancelled = false;
    let cleanup = () => {};
    (async () => {
      const [{ default: Lenis }, { gsap }, { ScrollTrigger }] = await Promise.all([
        import("lenis"),
        import("gsap"),
        import("gsap/ScrollTrigger"),
      ]);
      if (cancelled) return;
      gsap.registerPlugin(ScrollTrigger);
      const lenis = new Lenis({ duration: 1.1, smoothWheel: true, anchors: { offset: -72 } });
      const onTick = (time: number) => lenis.raf(time * 1000);
      lenis.on("scroll", ScrollTrigger.update);
      gsap.ticker.add(onTick);
      gsap.ticker.lagSmoothing(0);

      const els = gsap.utils.toArray<HTMLElement>("[data-rise]");
      const tweens = els.map((el) =>
        gsap.fromTo(
          el,
          { y: 40, opacity: 0 },
          {
            y: 0,
            opacity: 1,
            duration: 1,
            ease: "power3.out",
            scrollTrigger: { trigger: el, start: "top 88%", once: true },
          },
        ),
      );
      // Section numbers drift a little slower than the page.
      const drifts = gsap.utils.toArray<HTMLElement>("[data-drift]").map((el) =>
        gsap.to(el, { yPercent: -30, ease: "none", scrollTrigger: { trigger: el, start: "top bottom", end: "bottom top", scrub: true } }),
      );
      cleanup = () => {
        tweens.forEach((t) => t.scrollTrigger?.kill());
        drifts.forEach((t) => t.scrollTrigger?.kill());
        tweens.forEach((t) => t.kill());
        drifts.forEach((t) => t.kill());
        gsap.ticker.remove(onTick);
        lenis.destroy();
        els.forEach((el) => gsap.set(el, { clearProps: "all" }));
      };
    })().catch(() => undefined);
    return () => {
      cancelled = true;
      cleanup();
    };
  }, []);
  return null;
}
