import Link from "next/link";
import { Wordmark } from "./wordmark";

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
      { href: "/pricing#compare", label: "Compare products" },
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
    <footer className="bg-[var(--mk-ink)] text-[#d9d2c7]">
      <div className="mk-container pt-16 pb-10">
        <div className="grid gap-12 md:grid-cols-[1.4fr_repeat(3,1fr)]">
          <div className="max-w-xs">
            <Wordmark tone="light" />
            <p className="mt-4 text-[0.92rem] leading-relaxed text-[#b4ab9e]">
              Client galleries for photographers and filmmakers. Deliver photos and films your clients keep coming back to.
            </p>
          </div>
          {COLS.map((c) => (
            <div key={c.title}>
              <p className="text-[0.72rem] font-bold uppercase tracking-[0.22em] text-[#8f8679]">{c.title}</p>
              <ul className="mt-4 space-y-2.5 text-[0.95rem]">
                {c.links.map((l) => (
                  <li key={l.href + l.label}>
                    <Link href={l.href} className="mk-focus rounded hover:text-white transition-colors">
                      {l.label}
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
        <div className="mt-14 pt-6 border-t border-white/10 flex flex-col sm:flex-row gap-3 justify-between text-[0.82rem] text-[#8f8679]">
          <p>© {new Date().getFullYear()} Pixora. All rights reserved.</p>
          <p>Sample photography by Future MK Photos, Dallas–Fort Worth.</p>
        </div>
      </div>
    </footer>
  );
}
