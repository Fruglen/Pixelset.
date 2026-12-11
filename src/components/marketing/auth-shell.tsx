import Link from "next/link";
import { MarketingFonts } from "./fonts";
import { Wordmark } from "./wordmark";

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
    <div className="mkt min-h-[100dvh] grid lg:grid-cols-[minmax(0,1fr)_minmax(0,1.05fr)]">
      <MarketingFonts />
      <div className="flex flex-col min-h-[100dvh]">
        <header className="px-5 sm:px-10 h-[68px] flex items-center justify-between">
          <Link href="/" aria-label="Pixora home" className="mk-focus rounded">
            <Wordmark />
          </Link>
          <Link href="/pricing" className="mk-focus rounded text-[0.9rem] font-semibold text-[var(--mk-ink-2)] hover:text-[var(--mk-ink)]">
            Pricing
          </Link>
        </header>
        <main id="main" className="flex-1 flex items-start sm:items-center justify-center px-5 sm:px-10 py-8 sm:py-12">
          <div className="w-full max-w-[420px] mk-rise">{children}</div>
        </main>
        <footer className="px-5 sm:px-10 py-6 text-[0.8rem] mk-muted">© {new Date().getFullYear()} Pixora</footer>
      </div>
      <aside className="relative hidden lg:block m-3 ml-0 overflow-hidden rounded">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={image} alt={imageAlt} className="absolute inset-0 h-full w-full object-cover" />
        <div className="absolute inset-0 bg-gradient-to-t from-black/60 via-black/5 to-transparent" />
        <div className="absolute bottom-0 left-0 right-0 p-10 text-white">
          <span className="block h-px w-10 bg-[var(--mk-accent)] mb-5" />
          <p className="mk-serif text-[2.1rem] leading-[1.15] max-w-md">{quote.line}</p>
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
