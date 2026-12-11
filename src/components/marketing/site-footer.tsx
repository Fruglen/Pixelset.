import Link from "next/link";
import { Wordmark } from "./wordmark";
import { PIXORA_LOGO } from "@/lib/brand-logo";
import { Arrow } from "./ui";

const COLS = [
  {
    title: "Product",
    links: [
      { href: "/features", label: "Client Gallery" },
      { href: "/#video", label: "Video delivery" },
      { href: "/features#store", label: "Print store" },
      { href: "/features#studio", label: "Website & Studio" },
    ],
  },
  {
    title: "Plans",
    links: [
      { href: "/pricing", label: "Pricing" },
      { href: "/signup", label: "Start free" },
    ],
  },
  {
    title: "Account",
    links: [
      { href: "/login", label: "Log in" },
      { href: "/signup", label: "Create account" },
      { href: "/#faq", label: "FAQ" },
    ],
  },
];

export function SiteFooter() {
  return (
    <footer className="relative overflow-hidden bg-[#0b0b0c] text-[var(--mk-on-ink-2)]">
      <div className="mk-mesh mk-mesh-dark opacity-60" aria-hidden="true" />
      <div className="relative mk-container pt-20 pb-10">
        <div className="mb-16 flex flex-col gap-6 border-b border-white/10 pb-14 md:flex-row md:items-end md:justify-between">
          <p className="max-w-xl text-[clamp(1.9rem,3.6vw,3rem)] font-semibold leading-[1.05] tracking-[-0.04em] text-white">
            Your next gallery could be live <span className="mk-grad-text">tonight.</span>
          </p>
          <Link href="/signup" className="mk-btn mk-btn-light self-start md:self-auto">
            Start free <Arrow />
          </Link>
        </div>
        <div className="grid gap-12 md:grid-cols-[1.4fr_repeat(3,1fr)]">
          <div className="max-w-xs">
            <Wordmark tone="light" />
            <p className="mt-4 text-[0.92rem] leading-relaxed text-[var(--mk-on-ink-muted)]">
              Client galleries for photographers and filmmakers. Deliver photos and films your clients keep coming back to.
            </p>
          </div>
          {COLS.map((c) => (
            <div key={c.title}>
              <p className="mk-mono text-[var(--mk-on-ink-muted)]">{c.title}</p>
              <ul className="mt-4 space-y-2.5 text-[0.95rem]">
                {c.links.map((l) => (
                  <li key={l.href + l.label}>
                    <Link href={l.href} className="mk-focus rounded transition-colors hover:text-white">
                      {l.label}
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={PIXORA_LOGO.wordmarkLight} alt="" aria-hidden="true" className="mt-20 w-full select-none opacity-[.07]" draggable={false} />
        <div className="mt-8 pt-6 border-t border-white/10 flex flex-col sm:flex-row gap-3 justify-between text-[0.82rem] text-[var(--mk-on-ink-muted)]">
          <p>© {new Date().getFullYear()} Pixora. All rights reserved.</p>
          <p>Sample photography by Future MK Photos, Dallas–Fort Worth.</p>
        </div>
      </div>
    </footer>
  );
}
