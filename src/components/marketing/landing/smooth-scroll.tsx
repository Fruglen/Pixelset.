"use client";

import { useEffect } from "react";

/**
 * Smooth scrolling and Apple-style scroll motion for the public pages.
 * Lenis drives the scroll, GSAP's ticker drives Lenis, and ScrollTrigger runs:
 *  - [data-rise]      blocks lift and fade into place once
 *  - [data-drift]     slow parallax for background photos
 *  - [data-parallax]  depth parallax, value = strength (e.g. "0.15")
 *  - [data-zoom]      a pinned section whose photo grows from a rounded
 *                     card to full bleed while the caption fades in
 *  - [data-scale-in]  product shots that scale up as they arrive
 *  - [data-words]     a statement whose words light up as you read
 *  - [data-hero-fade] hero copy that eases away as you scroll past
 * Nothing runs for people who ask for reduced motion; the page is complete
 * without it.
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
      const lenis = new Lenis({ duration: 1.15, smoothWheel: true, anchors: { offset: -72 } });
      const onTick = (time: number) => lenis.raf(time * 1000);
      lenis.on("scroll", ScrollTrigger.update);
      gsap.ticker.add(onTick);
      gsap.ticker.lagSmoothing(0);

      const ctx = gsap.context(() => {
        gsap.utils.toArray<HTMLElement>("[data-rise]").forEach((el) => {
          gsap.fromTo(
            el,
            { y: 48, opacity: 0, scale: 0.985 },
            { y: 0, opacity: 1, scale: 1, duration: 1.2, ease: "expo.out", scrollTrigger: { trigger: el, start: "top 90%", once: true } },
          );
        });

        gsap.utils.toArray<HTMLElement>("[data-drift]").forEach((el) => {
          gsap.to(el, { yPercent: -30, ease: "none", scrollTrigger: { trigger: el, start: "top bottom", end: "bottom top", scrub: true } });
        });

        gsap.utils.toArray<HTMLElement>("[data-parallax]").forEach((el) => {
          const k = Number(el.dataset.parallax || "0.15");
          gsap.fromTo(
            el,
            { yPercent: k * 50 },
            { yPercent: -k * 50, ease: "none", scrollTrigger: { trigger: el, start: "top bottom", end: "bottom top", scrub: true } },
          );
        });

        gsap.utils.toArray<HTMLElement>("[data-scale-in]").forEach((el) => {
          gsap.fromTo(
            el,
            { scale: 0.82, y: 80, opacity: 0.4 },
            { scale: 1, y: 0, opacity: 1, ease: "none", scrollTrigger: { trigger: el, start: "top 95%", end: "top 30%", scrub: 0.6 } },
          );
        });

        gsap.utils.toArray<HTMLElement>("[data-hero-fade]").forEach((el) => {
          gsap.to(el, {
            opacity: 0,
            y: -80,
            scale: 0.96,
            ease: "none",
            scrollTrigger: { trigger: el.closest("section") || el, start: "top top", end: "60% top", scrub: true },
          });
        });

        // Pinned zoom: the photo opens from a rounded card to full bleed.
        gsap.utils.toArray<HTMLElement>("[data-zoom]").forEach((section) => {
          const frame = section.querySelector<HTMLElement>(".mk-zoom-frame");
          const img = section.querySelector<HTMLElement>(".mk-zoom-frame img");
          const caption = section.querySelectorAll<HTMLElement>("[data-zoom-caption]");
          if (!frame) return;
          const narrow = window.innerWidth < 768;
          const tl = gsap.timeline({
            scrollTrigger: { trigger: section, start: "top top", end: "+=120%", pin: true, scrub: 0.8, anticipatePin: 1 },
          });
          tl.fromTo(
            frame,
            { clipPath: narrow ? "inset(14% 6% 14% 6% round 24px)" : "inset(12% 18% 12% 18% round 28px)" },
            { clipPath: "inset(0% 0% 0% 0% round 0px)", ease: "none", duration: 1 },
            0,
          );
          if (img) tl.fromTo(img, { scale: 1.3 }, { scale: 1, ease: "none", duration: 1 }, 0);
          if (caption.length) tl.fromTo(caption, { opacity: 0, y: 40 }, { opacity: 1, y: 0, stagger: 0.12, duration: 0.45, ease: "power2.out" }, 0.55);
        });

        // Words light up as you read (Apple's statement paragraphs).
        gsap.utils.toArray<HTMLElement>("[data-words]").forEach((el) => {
          if (!el.dataset.split) {
            el.dataset.split = "1";
            const walk = (node: Node) => {
              Array.from(node.childNodes).forEach((child) => {
                if (child.nodeType === Node.TEXT_NODE) {
                  const parts = (child.textContent || "").split(/(\s+)/);
                  const frag = document.createDocumentFragment();
                  parts.forEach((p) => {
                    if (!p) return;
                    if (/^\s+$/.test(p)) frag.appendChild(document.createTextNode(p));
                    else {
                      const s = document.createElement("span");
                      s.className = "mk-word";
                      s.textContent = p;
                      frag.appendChild(s);
                    }
                  });
                  child.replaceWith(frag);
                } else if (child.nodeType === Node.ELEMENT_NODE && !(child as HTMLElement).dataset.keep) {
                  walk(child);
                }
              });
            };
            walk(el);
          }
          const words = el.querySelectorAll<HTMLElement>(".mk-word");
          gsap.fromTo(
            words,
            { color: "#c7c7cc" },
            { color: "#1d1d1f", stagger: 0.1, ease: "none", scrollTrigger: { trigger: el, start: "top 80%", end: "bottom 45%", scrub: true } },
          );
        });
      });

      // Images that finish loading late change the page height.
      const refresh = () => ScrollTrigger.refresh();
      window.addEventListener("load", refresh);
      const t = window.setTimeout(refresh, 1200);

      cleanup = () => {
        window.removeEventListener("load", refresh);
        window.clearTimeout(t);
        ctx.revert();
        gsap.ticker.remove(onTick);
        lenis.destroy();
      };
    })().catch(() => undefined);
    return () => {
      cancelled = true;
      cleanup();
    };
  }, []);
  return null;
}
