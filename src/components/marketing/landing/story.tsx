"use client";

/* eslint-disable @next/next/no-img-element */
import { useEffect, useRef, useState } from "react";
import { px } from "../ui";

export type StoryStep = { label: string; title: string; body: string; img: string; alt: string; pos?: string };

/**
 * Apple-style sticky storytelling: the photo stays pinned while the steps
 * scroll past, and it changes to match the step you are reading.
 */
export function Story({ steps }: { steps: StoryStep[] }) {
  const [active, setActive] = useState(0);
  const refs = useRef<(HTMLDivElement | null)[]>([]);

  useEffect(() => {
    const io = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          if (e.isIntersecting) setActive(Number((e.target as HTMLElement).dataset.step));
        }
      },
      { rootMargin: window.innerWidth < 1024 ? "-62% 0px -22% 0px" : "-45% 0px -45% 0px" },
    );
    refs.current.forEach((r) => r && io.observe(r));
    return () => io.disconnect();
  }, []);

  return (
    <div className="mk-container flex flex-col lg:grid lg:grid-cols-[1fr_1.15fr] lg:gap-20">
      <div className="order-2 lg:order-1">
        {steps.map((s, i) => (
          <div
            key={s.title}
            ref={(el) => {
              refs.current[i] = el;
            }}
            data-step={i}
            className="flex min-h-[70vh] items-end pb-[10vh] lg:min-h-[86vh] lg:items-center lg:pb-0"
          >
            <div className={`transition-opacity duration-700 ${active === i ? "opacity-100" : "opacity-30"}`}>
              <p className="mk-eyebrow">
                {String(i + 1).padStart(2, "0")} · {s.label}
              </p>
              <h3 className="mt-4 text-[clamp(1.9rem,3.4vw,2.9rem)] font-bold leading-[1.06] tracking-[-0.04em]">{s.title}</h3>
              <p className="mk-lead mt-5 max-w-md">{s.body}</p>
            </div>
          </div>
        ))}
      </div>
      <div className="sticky top-[60px] z-10 order-1 bg-white pb-3 pt-2 lg:static lg:order-2 lg:bg-transparent lg:p-0">
        <div className="h-[42vh] lg:sticky lg:top-[12vh] lg:h-[76vh]">
          <div className="relative h-full overflow-hidden rounded-[28px] bg-[var(--mk-paper-2)] shadow-[var(--mk-shadow-2)]">
            {steps.map((s, i) => (
              <img
                key={s.img}
                src={px(s.img)}
                alt={active === i ? s.alt : ""}
                aria-hidden={active === i ? undefined : true}
                loading="lazy"
                className="absolute inset-0 h-full w-full object-cover transition-[opacity,transform] duration-[1100ms] ease-[cubic-bezier(.32,.72,0,1)]"
                style={{ opacity: active === i ? 1 : 0, transform: active === i ? "scale(1)" : "scale(1.08)", objectPosition: s.pos || "50% 35%" }}
              />
            ))}
            <div className="pointer-events-none absolute inset-x-0 bottom-0 flex items-end justify-between bg-gradient-to-t from-black/45 to-transparent p-5 text-white">
              <span className="mk-frame-label">Frame {String(active * 7 + 11).padStart(3, "0")}</span>
              <span className="flex gap-1.5" aria-hidden="true">
                {steps.map((_, i) => (
                  <span key={i} className={`h-1.5 rounded-full transition-all duration-500 ${active === i ? "w-6 bg-white" : "w-1.5 bg-white/50"}`} />
                ))}
              </span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
