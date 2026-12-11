"use client";

import { useState } from "react";

export type AccordionPanel = {
  src: string;
  alt: string;
  /** Big label shown on the panel (gallery name / category). */
  label: string;
  /** Small quiet caption revealed when the panel is open. */
  caption: string;
};

/**
 * Image Accordion — the landing page's one signature effect (named effect #7
 * in Glen's website-design style reference, 2026-12-07): hover or tap a
 * photo and it stretches open while the others squeeze to make room.
 *
 * Desktop: horizontal strip, hover/focus expands. Mobile: vertical stack,
 * tap expands. Everything around it stays quiet — Pixora paper/ink palette (ported from the production tree),
 * EB Garamond labels, one bronze accent rule on the open panel.
 */
export default function ImageAccordion({
  panels,
  className = "h-[560px] md:h-[540px]",
}: {
  panels: AccordionPanel[];
  className?: string;
}) {
  const [active, setActive] = useState(0);

  return (
    <div
      className={`flex flex-col md:flex-row gap-1.5 w-full ${className}`}
      role="group"
      aria-label="Featured Pixora galleries"
    >
      {panels.map((panel, i) => {
        const open = i === active;
        return (
          <button
            key={panel.src}
            type="button"
            aria-expanded={open}
            aria-label={`${panel.label} — ${panel.caption}`}
            onMouseEnter={() => setActive(i)}
            onFocus={() => setActive(i)}
            onClick={() => setActive(i)}
            style={{ flexGrow: open ? 4.2 : 1 }}
            className="img-accordion-panel group relative min-h-0 min-w-0 overflow-hidden rounded-xl text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--mk-accent)]"
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={panel.src}
              alt={panel.alt}
              loading={i === 0 ? "eager" : "lazy"}
              className={`absolute inset-0 h-full w-full object-cover ${
                open ? "img-accordion-img-open" : "img-accordion-img-closed"
              }`}
            />
            {/* quiet scrim so the label always reads */}
            <span className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/55 via-black/0 to-black/10" />

            {/* Collapsed label: vertical on desktop, small horizontal on mobile */}
            <span
              aria-hidden={open}
              className={`pointer-events-none absolute bottom-4 left-4 text-white transition-opacity duration-300 ${
                open ? "opacity-0" : "opacity-100"
              }`}
            >
              <span className="hidden md:block mk-serif text-xl tracking-wide [writing-mode:vertical-rl] rotate-180">
                {panel.label}
              </span>
              <span className="md:hidden text-[11px] font-semibold uppercase tracking-[0.18em]">
                {panel.label}
              </span>
            </span>

            {/* Open panel: label + quiet caption + the single accent rule */}
            <span
              aria-hidden={!open}
              className={`pointer-events-none absolute bottom-0 left-0 right-0 p-5 transition-opacity delay-100 duration-500 ${
                open ? "opacity-100" : "opacity-0"
              }`}
            >
              <span className="mb-2 block h-px w-10 bg-[var(--mk-accent)]" />
              <span className="block mk-serif text-2xl md:text-3xl text-white leading-tight">
                {panel.label}
              </span>
              <span className="mt-1 block text-[13px] italic text-white/85">{panel.caption}</span>
            </span>
          </button>
        );
      })}
    </div>
  );
}
