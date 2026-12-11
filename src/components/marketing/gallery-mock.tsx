import { MOCK_GALLERY } from "./content";

/**
 * A faithful HTML rendering of a Pixora client gallery (cover, set tabs,
 * masonry grid, favorite + comment UI) built from real photos, so the
 * landing page shows the product instead of describing it.
 */
export function GalleryMock() {
  const cols = [MOCK_GALLERY.filter((_, i) => i % 3 === 0), MOCK_GALLERY.filter((_, i) => i % 3 === 1), MOCK_GALLERY.filter((_, i) => i % 3 === 2)];
  return (
    <div className="relative">
      <div
        className="rounded-[22px] overflow-hidden bg-white border border-[var(--mk-line)] shadow-[0_40px_80px_-40px_rgba(40,30,20,0.35)]"
        role="img"
        aria-label="Example Pixora client gallery: a wedding collection with cover photo, photo sets and a grid of images"
      >
        {/* browser bar */}
        <div className="flex items-center gap-3 px-4 h-10 border-b border-[var(--mk-line)] bg-[#fbfaf7]">
          <span className="flex gap-1.5" aria-hidden="true">
            <span className="h-2.5 w-2.5 rounded-full bg-[#e3dbcf]" />
            <span className="h-2.5 w-2.5 rounded-full bg-[#e3dbcf]" />
            <span className="h-2.5 w-2.5 rounded-full bg-[#e3dbcf]" />
          </span>
          <span className="flex-1 mx-auto max-w-sm truncate rounded-full bg-[var(--mk-paper-2)] px-4 py-1 text-center text-[11px] text-[var(--mk-muted)]">
            yourstudio.com/g/amara-and-david
          </span>
        </div>
        {/* cover */}
        <div className="relative h-[220px] sm:h-[300px] md:h-[360px]">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/marketing/wd-terence.jpg" alt="" className="absolute inset-0 h-full w-full object-cover object-[50%_35%]" loading="lazy" />
          <div className="absolute inset-0 bg-gradient-to-t from-black/55 via-black/10 to-transparent" />
          <div className="absolute bottom-0 left-0 right-0 p-6 md:p-10 text-white">
            <p className="text-[10px] md:text-[11px] font-bold uppercase tracking-[0.3em] opacity-85">June 14, 2026</p>
            <p className="mk-serif text-3xl md:text-5xl mt-2">Amara &amp; David</p>
          </div>
        </div>
        {/* toolbar */}
        <div className="flex items-center justify-between gap-4 px-5 md:px-8 h-14 border-b border-[var(--mk-line)] text-[12px] md:text-[13px]">
          <div className="flex gap-5 md:gap-7 overflow-hidden">
            <span className="font-bold border-b-2 border-[var(--mk-ink)] pb-[15px] pt-[17px]">Ceremony</span>
            <span className="text-[var(--mk-muted)] py-4">Portraits</span>
            <span className="text-[var(--mk-muted)] py-4 hidden sm:inline">Reception</span>
            <span className="text-[var(--mk-muted)] py-4 hidden md:inline">Film</span>
          </div>
          <div className="flex items-center gap-4 text-[var(--mk-ink-2)]" aria-hidden="true">
            <HeartIcon filled />
            <DownloadIcon />
            <span className="hidden sm:inline-flex rounded-full border border-[var(--mk-line)] px-3 py-1 text-[11px] font-semibold">Slideshow</span>
          </div>
        </div>
        {/* grid */}
        <div className="grid grid-cols-3 gap-1.5 p-1.5 md:gap-2 md:p-2 max-h-[420px] md:max-h-[520px] overflow-hidden">
          {cols.map((col, ci) => (
            <div key={ci} className="flex flex-col gap-1.5 md:gap-2">
              {col.map((p, pi) => (
                <div key={p.src} className="mk-tile relative overflow-hidden rounded-[6px] bg-[var(--mk-paper-2)]" style={{ aspectRatio: p.ratio }}>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={p.src} alt="" loading="lazy" className="absolute inset-0 h-full w-full object-cover" />
                  {ci === 1 && pi === 0 && (
                    <span className="absolute top-2 right-2 h-7 w-7 rounded-full bg-white/90 grid place-items-center text-[var(--mk-ink)]">
                      <HeartIcon filled small />
                    </span>
                  )}
                </div>
              ))}
            </div>
          ))}
        </div>
      </div>

      {/* floating product callouts */}
      <div className="hidden md:block absolute -left-6 lg:-left-12 top-[46%] w-[250px] mk-card p-4 shadow-[0_24px_50px_-28px_rgba(40,30,20,0.45)]" aria-hidden="true">
        <p className="text-[11px] font-bold uppercase tracking-[0.18em] text-[var(--mk-accent-deep)]">Favorites · Album picks</p>
        <p className="mt-2 text-[13px] leading-snug text-[var(--mk-ink-2)]">
          Amara selected <strong className="text-[var(--mk-ink)]">38 of 40</strong> photos and left 3 notes.
        </p>
        <div className="mt-3 h-1.5 rounded-full bg-[var(--mk-paper-2)] overflow-hidden">
          <div className="h-full w-[95%] bg-[var(--mk-accent)]" />
        </div>
      </div>
      <div className="hidden md:block absolute -right-4 lg:-right-10 top-[68%] w-[240px] mk-card p-4 shadow-[0_24px_50px_-28px_rgba(40,30,20,0.45)]" aria-hidden="true">
        <p className="text-[13px] leading-snug text-[var(--mk-ink-2)]">
          <span className="font-bold text-[var(--mk-ink)]">David</span> on IMG_0412
        </p>
        <p className="mt-1 text-[13px] italic text-[var(--mk-muted)]">&ldquo;Can we get this one in black and white for the album?&rdquo;</p>
      </div>
    </div>
  );
}

function HeartIcon({ filled, small }: { filled?: boolean; small?: boolean }) {
  const s = small ? 14 : 18;
  return (
    <svg width={s} height={s} viewBox="0 0 24 24" fill={filled ? "currentColor" : "none"} stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
      <path d="M12 20.5s-7.6-4.6-9.6-9.1C.9 8.1 2.9 4.5 6.6 4.5c2.3 0 3.7 1.2 5.4 3.1 1.7-1.9 3.1-3.1 5.4-3.1 3.7 0 5.7 3.6 4.2 6.9-2 4.5-9.6 9.1-9.6 9.1z" />
    </svg>
  );
}

function DownloadIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
      <path d="M12 4v11m0 0l-4.5-4.5M12 15l4.5-4.5M5 19.5h14" />
    </svg>
  );
}
