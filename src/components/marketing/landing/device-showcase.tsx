/* eslint-disable @next/next/no-img-element */
import { px } from "../ui";

const GRID = ["wd-groomsmen", "wd-kiss", "wd-navy", "pt-arlette", "liquid-events", "ev-table", "pt-lilac", "face-3", "pt-blue-gown", "ev-vera", "hs-white-suit", "pt-daisy"];
const PHONE = ["wd-kiss", "wd-navy", "pt-arlette", "pt-lilac", "face-3", "ev-table"];

/**
 * Apple-style product hero: the client gallery on a laptop and a phone,
 * built from real photos, with Stripe-style floating detail cards.
 */
export function DeviceShowcase() {
  return (
    <div className="relative mx-auto max-w-[1100px]" role="img" aria-label="A Pixora client gallery shown on a laptop and a phone: a wedding cover photo above a grid of photos, with favorites and a print order.">
      <div className="mk-laptop mx-auto w-[92%] md:w-[86%]" data-scale-in>
        <div className="mk-laptop-screen">
          <div>
            <div className="relative h-[34%] min-h-[120px] md:min-h-[230px]">
              <img src={px("wd-terence")} alt="" className="absolute inset-0 h-full w-full object-cover object-[50%_38%]" loading="lazy" />
              <div className="absolute inset-0 bg-gradient-to-t from-black/60 via-black/10 to-transparent" />
              <div className="absolute bottom-0 left-0 p-4 text-white md:p-8">
                <p className="mk-frame-label opacity-80">June 14, 2026</p>
                <p className="mt-1 text-[1.2rem] font-semibold tracking-[-0.03em] md:text-[2.4rem]">Amara &amp; David</p>
              </div>
            </div>
            <div className="flex items-center gap-4 border-b border-black/5 px-4 py-2.5 md:px-8 md:py-3.5">
              <span className="mk-frame-label border-b-[1.5px] border-[var(--mk-ink)] pb-1 text-[9px] md:text-[11px]">Ceremony</span>
              <span className="mk-frame-label text-[9px] text-[var(--mk-muted)] md:text-[11px]">Portraits</span>
              <span className="mk-frame-label text-[9px] text-[var(--mk-muted)] md:text-[11px]">Reception</span>
              <span className="mk-frame-label hidden text-[11px] text-[var(--mk-muted)] md:inline">Film</span>
              <span className="ml-auto mk-frame-label rounded-full border border-black/15 px-2.5 py-1 text-[9px] md:text-[10px]">Slideshow</span>
            </div>
            <div className="grid grid-cols-4 gap-1 p-1.5 md:grid-cols-6 md:gap-1.5 md:p-2.5">
              {GRID.map((g, i) => (
                <div key={g} className={`relative aspect-[4/5] overflow-hidden bg-neutral-100 ${i > 7 ? "hidden md:block" : ""}`}>
                  <img src={px(g)} alt="" loading="lazy" className="absolute inset-0 h-full w-full object-cover" />
                  {(i === 1 || i === 6) && (
                    <span className="absolute right-1 top-1 grid h-4 w-4 place-items-center rounded-full bg-white text-[8px] text-[var(--mk-accent)] md:h-6 md:w-6 md:text-[11px]">♥</span>
                  )}
                </div>
              ))}
            </div>
          </div>
        </div>
        <div className="mk-laptop-base" />
      </div>

      <div className="absolute -bottom-6 right-[2%] w-[27%] max-w-[250px] md:-bottom-10 md:right-[3%]" data-parallax="0.25">
        <div className="mk-phone">
          <div>
            <div className="relative aspect-[9/8]">
              <img src={px("wd-kiss")} alt="" loading="lazy" className="absolute inset-0 h-full w-full object-cover object-top" />
              <div className="absolute inset-0 bg-gradient-to-t from-black/55 to-transparent" />
              <p className="absolute bottom-2 left-3 text-[10px] font-semibold text-white md:text-[15px]">Amara &amp; David</p>
            </div>
            <div className="grid grid-cols-2 gap-[3px] p-[3px]">
              {PHONE.map((g) => (
                <div key={g} className="relative aspect-square overflow-hidden bg-neutral-100">
                  <img src={px(g)} alt="" loading="lazy" className="absolute inset-0 h-full w-full object-cover" />
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>

      <div className="absolute left-0 top-[18%] hidden md:block" data-parallax="0.4">
        <div className="mk-card mk-glass flex items-center gap-3 px-4 py-3 !shadow-[var(--mk-shadow-2)]">
          <span className="grid h-9 w-9 place-items-center rounded-full bg-[var(--mk-accent)] text-white">♥</span>
          <div>
            <p className="text-[.9rem] font-semibold leading-tight">24 favorites</p>
            <p className="mk-frame-label text-[10px] text-[var(--mk-muted)]">Album picks · Amara</p>
          </div>
        </div>
      </div>
      <div className="absolute left-[6%] top-[62%] hidden md:block" data-parallax="0.55">
        <div className="mk-card mk-glass px-4 py-3 !shadow-[var(--mk-shadow-2)]">
          <p className="mk-frame-label text-[10px] text-[var(--mk-muted)]">New order</p>
          <p className="mt-0.5 text-[.95rem] font-semibold">Fine art print, 16×20 <span className="text-[var(--mk-muted)] font-normal">· $120</span></p>
        </div>
      </div>
      <div className="absolute right-0 top-[10%] hidden lg:block" data-parallax="0.35">
        <div className="mk-card mk-glass flex items-center gap-3 px-4 py-3 !shadow-[var(--mk-shadow-2)]">
          <span className="grid h-9 w-9 place-items-center rounded-full bg-[var(--mk-ink)] text-white">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><path d="M12 4v11m0 0l-4-4m4 4l4-4M5 20h14" /></svg>
          </span>
          <div>
            <p className="text-[.9rem] font-semibold leading-tight">Download PIN</p>
            <p className="mk-frame-label text-[10px] text-[var(--mk-muted)]">4 digits · 3 uses left</p>
          </div>
        </div>
      </div>
    </div>
  );
}
