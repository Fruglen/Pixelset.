import { MarketingFonts } from "./fonts";
import { RevealOnScroll } from "./reveal";
import { SiteFooter } from "./site-footer";
import { SiteHeader } from "./site-header";
import { SmoothScroll } from "./landing/smooth-scroll";

/** Shared chrome for every public marketing page. */
export function PageShell({ children }: { children: React.ReactNode }) {
  return (
    <div className="mkt min-h-screen flex flex-col">
      <MarketingFonts />
      <RevealOnScroll />
      <SmoothScroll />
      <SiteHeader />
      <main id="main" className="flex-1">
        {children}
      </main>
      <SiteFooter />
    </div>
  );
}
