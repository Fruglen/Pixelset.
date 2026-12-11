import Link from "next/link";
import { MarketingFonts } from "./fonts";
import { Wordmark } from "./wordmark";

const EXTRA = [
  { src: "/marketing/px/wd-kiss.webp", alt: "" },
  { src: "/marketing/px/pt-blue-gown.webp", alt: "" },
  { src: "/marketing/px/wd-terence.webp", alt: "" },
];

/** Split-screen frame for sign in / sign up: form left, real photo right. */
export function AuthShell({
  children,
  image,
  imageAlt,
  quote,
}: {
  children: React.ReactNode;
  image: string;
  imageAlt: string;
  quote: { line: string; caption: string };
}) {
  return (
    <div className="mkt relative min-h-[100dvh] grid lg:grid-cols-[minmax(0,1fr)_minmax(0,1.05fr)]">
      <MarketingFonts />
      <div className="relative flex flex-col min-h-[100dvh] overflow-hidden">
        <div className="mk-mesh opacity-40" aria-hidden="true" />
        <header className="relative px-5 sm:px-10 h-[68px] flex items-center justify-between">
          <Link href="/" aria-label="Pixora home" className="mk-focus rounded">
            <Wordmark />
          </Link>
          <Link href="/pricing" className="mk-focus rounded text-[0.9rem] font-semibold text-[var(--mk-ink-2)] hover:text-[var(--mk-ink)]">
            Pricing
          </Link>
        </header>
        <main id="main" className="flex-1 flex items-start sm:items-center justify-center px-5 sm:px-10 py-8 sm:py-12">
          <div className="relative w-full max-w-[420px] mk-rise rounded-[var(--mk-radius)] border border-[var(--mk-line)] bg-white/80 p-6 shadow-[var(--mk-shadow-2)] backdrop-blur-xl sm:p-9">
            {children}
          </div>
        </main>
        <footer className="relative px-5 sm:px-10 py-6 text-[0.8rem] mk-muted">© {new Date().getFullYear()} Pixora</footer>
      </div>
      <aside className="relative hidden lg:block m-3 ml-0 overflow-hidden rounded-[var(--mk-radius)] bg-black">
        {[{ src: image, alt: imageAlt }, ...EXTRA.filter((e) => e.src !== image)].slice(0, 3).map((p, i) => (
          <div key={p.src} className="mk-kb" style={{ animationDelay: `${i * 6}s` }}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={p.src} alt={i === 0 ? p.alt : ""} style={{ animationDelay: `${i * 6}s` }} />
          </div>
        ))}
        <div className="absolute inset-0 bg-gradient-to-t from-black/70 via-black/5 to-black/10" />
        <p className="mk-frame-label absolute left-8 top-8 rounded-full bg-black/30 px-3 py-1 text-white/85 backdrop-blur">Pixora · Client gallery</p>
        <div className="absolute bottom-0 left-0 right-0 p-10 text-white">
          <span className="mb-5 block h-[3px] w-12 rounded-full" style={{ background: "var(--mk-grad)" }} />
          <p className="max-w-md text-[2.2rem] font-bold leading-[1.08] tracking-[-0.04em]">{quote.line}</p>
          <p className="mt-3 text-[0.85rem] text-white/75">{quote.caption}</p>
        </div>
      </aside>
    </div>
  );
}

/** Password input with a show/hide toggle. */
export function PasswordToggleIcon({ shown }: { shown: boolean }) {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
      <path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z" />
      <circle cx="12" cy="12" r="3" />
      {shown && <path d="M4 4l16 16" />}
    </svg>
  );
}

export function Spinner() {
  return (
    <svg className="animate-spin" width="16" height="16" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <circle cx="12" cy="12" r="9" stroke="currentColor" strokeOpacity=".3" strokeWidth="3" />
      <path d="M21 12a9 9 0 00-9-9" stroke="currentColor" strokeWidth="3" strokeLinecap="round" />
    </svg>
  );
}
