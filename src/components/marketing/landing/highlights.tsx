"use client";

/* eslint-disable @next/next/no-img-element */
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { Arrow, px } from "../ui";

export type Highlight = { label: string; title: string; img: string; href: string; dark?: boolean };

/** Apple-style highlights rail: tall photo cards that snap, with arrow buttons. */
export function Highlights({ items }: { items: Highlight[] }) {
  const rail = useRef<HTMLDivElement>(null);
  const [atStart, setAtStart] = useState(true);
  const [atEnd, setAtEnd] = useState(false);

  useEffect(() => {
    const el = rail.current;
    if (!el) return;
    const update = () => {
      setAtStart(el.scrollLeft < 8);
      setAtEnd(el.scrollLeft + el.clientWidth > el.scrollWidth - 8);
    };
    update();
    el.addEventListener("scroll", update, { passive: true });
    window.addEventListener("resize", update);
    return () => {
      el.removeEventListener("scroll", update);
      window.removeEventListener("resize", update);
    };
  }, []);

  const go = (dir: number) => {
    const el = rail.current;
    if (!el) return;
    const card = el.querySelector<HTMLElement>(".mk-rail-card");
    const step = card ? card.offsetWidth + 20 : el.clientWidth * 0.8;
    el.scrollBy({ left: dir * step, behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
  };

  return (
    <div>
      <div ref={rail} className="mk-rail" role="list" aria-label="Pixora highlights">
        {items.map((it, i) => (
          <Link key={it.title} href={it.href} role="listitem" className="mk-rail-card mk-focus group block" data-rise>
            <img src={px(it.img)} alt="" loading="lazy" className="absolute inset-0 h-full w-full object-cover" />
            <div className="absolute inset-0 bg-gradient-to-b from-black/55 via-black/0 to-black/40" />
            <div className="relative flex h-full flex-col justify-between p-6 text-white md:p-7">
              <div>
                <p className="mk-frame-label opacity-85">
                  {String(i + 1).padStart(2, "0")}A · {it.label}
                </p>
                <p className="mt-3 text-[1.55rem] font-semibold leading-[1.1] tracking-[-0.03em] md:text-[1.8rem]">{it.title}</p>
              </div>
              <span className="inline-flex items-center gap-2 self-start rounded-full bg-white/18 px-4 py-2 text-[.85rem] font-semibold backdrop-blur-md transition-colors group-hover:bg-white group-hover:text-[var(--mk-ink)]">
                Learn more <Arrow />
              </span>
            </div>
          </Link>
        ))}
      </div>
      <div className="mk-container flex justify-end gap-3">
        <button type="button" className="mk-icon-btn mk-focus" aria-label="Previous" disabled={atStart} onClick={() => go(-1)}>
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><path d="M15 5l-7 7 7 7" /></svg>
        </button>
        <button type="button" className="mk-icon-btn mk-focus" aria-label="Next" disabled={atEnd} onClick={() => go(1)}>
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><path d="M9 5l7 7-7 7" /></svg>
        </button>
      </div>
    </div>
  );
}
