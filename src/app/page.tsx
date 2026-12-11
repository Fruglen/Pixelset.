import Link from "next/link";
import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth";
import { PLAN_STORAGE_LABEL } from "@/lib/pricing";
import { PageShell } from "@/components/marketing/page-shell";
import { FAQ, GALLERY_FEATURES, TESTIMONIALS } from "@/components/marketing/content";
import { Hero3D } from "@/components/marketing/landing/hero";
import { GalleryTable3D } from "@/components/marketing/landing/gallery-table";
import { FilmRoom3D } from "@/components/marketing/landing/film-room";
import { Pricing3D, PlanCards } from "@/components/marketing/landing/pricing-3d";
import { SmoothScroll } from "@/components/marketing/landing/smooth-scroll";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "Pixora: client galleries for photographers",
  description:
    "Deliver photos and films in a gallery your clients will love. Favorites, comments, PIN-protected downloads, print sales and video playback, in one link. $10 a month with 200 GB included.",
  openGraph: {
    title: "Pixora: client galleries for photographers",
    description: "Deliver photos and films in a gallery your clients will love.",
    images: ["/marketing/px/wd-kiss.webp"],
  },
};

const px = (id: string) => `/marketing/px/${id}.webp`;

const BAND = ["Client galleries", "Films", "TV mode", "Favorites", "Print store", "Website", "Bookings", "Contracts", "Invoices"];

export default async function Home() {
  // Signed-in photographers go straight to their dashboard, as before.
  const user = await getCurrentUser();
  if (user) redirect("/dashboard");

  return (
    <PageShell>
      <SmoothScroll />
      <Hero3D />

      {/* Contact sheet edge band */}
      <div className="overflow-hidden border-y border-[var(--mk-line)] bg-white py-3" aria-hidden="true">
        <div className="mk-band flex w-max gap-10 whitespace-nowrap font-mono text-[12px] uppercase tracking-[0.06em] text-[var(--mk-muted)]">
          {[...BAND, ...BAND, ...BAND].map((b, i) => (
            <span key={i}>
              <span className="text-[var(--mk-accent-deep)]">{String((i % BAND.length) + 1).padStart(2, "0")}A</span> {b}
            </span>
          ))}
        </div>
      </div>

      {/* 01 CLIENT GALLERY */}
      <section id="gallery" className="mk-section scroll-mt-16" aria-labelledby="gallery-heading">
        <div className="mk-container">
          <div className="grid gap-8 lg:grid-cols-[1fr_1fr] lg:items-end" data-rise>
            <div>
              <p className="mk-eyebrow">01 · Client gallery</p>
              <h2 id="gallery-heading" className="mk-h2 mt-4">
                Your clients pick favorites the way they would on a proof sheet.
              </h2>
            </div>
            <p className="mk-lead">
              Every gallery opens like a contact sheet. Clients tap the frames they love, you see the picks as they happen, and the
              order follows. Try it: turn the table and pick a few.
            </p>
          </div>
          <div className="mt-10" data-rise>
            <GalleryTable3D />
          </div>
          <ul className="mt-14 grid gap-x-10 gap-y-8 sm:grid-cols-2 lg:grid-cols-3">
            {GALLERY_FEATURES.map((f, i) => (
              <li key={f.title} className="border-t border-[var(--mk-ink)] pt-4" data-rise>
                <p className="font-mono text-[12px] tracking-[0.06em] text-[var(--mk-muted)]">{String(i + 1).padStart(3, "0")}</p>
                <h3 className="mt-2 text-[1.15rem] font-extrabold tracking-[-0.01em]">{f.title}</h3>
                <p className="mt-2 text-[0.96rem] leading-relaxed mk-muted">{f.body}</p>
              </li>
            ))}
          </ul>
        </div>
      </section>

      {/* 02 VIDEO GALLERY */}
      <section id="video" className="mk-section scroll-mt-16 bg-[var(--mk-ink)] text-white" aria-labelledby="video-heading">
        <div className="mk-container">
          <div className="grid gap-8 lg:grid-cols-[1fr_1fr] lg:items-end" data-rise>
            <div>
              <p className="mk-eyebrow">02 · Video galleries</p>
              <h2 id="video-heading" className="mk-h2 mt-4">
                Films play beside the photos, and on the big screen.
              </h2>
            </div>
            <p className="mk-lead !text-[var(--mk-on-ink-2)]">
              Upload films into the same gallery as the photos. Clients watch on their phone, then switch to TV mode and play the
              whole day for the family. Spin the reel and pick a film.
            </p>
          </div>
          <div className="mt-10" data-rise>
            <FilmRoom3D />
          </div>
          <p className="mt-4 text-[0.85rem] text-[var(--mk-on-ink-muted)]">These samples play as slideshows of Future MK Photos sessions.</p>
        </div>
      </section>

      {/* 03 PRICING */}
      <section id="pricing" className="mk-section scroll-mt-16 bg-[var(--mk-paper-2)]" aria-labelledby="pricing-heading">
        <div className="mk-container">
          <div className="max-w-2xl" data-rise>
            <p className="mk-eyebrow">03 · Pricing</p>
            <h2 id="pricing-heading" className="mk-h2 mt-4">
              One plan. $10 a month with {PLAN_STORAGE_LABEL} included.
            </h2>
            <p className="mk-lead mt-4">Need more room for a busy season? Add storage 1 TB at a time for $12 a month each. Stack it up and see the price.</p>
          </div>
          <div className="mt-10" data-rise>
            <Pricing3D />
          </div>
          <div className="mt-16" data-rise>
            <PlanCards />
          </div>
        </div>
      </section>

      {/* BEYOND THE GALLERY */}
      <section className="mk-section" aria-labelledby="suite-heading">
        <div className="mk-container">
          <div className="flex flex-col gap-6 md:flex-row md:items-end md:justify-between" data-rise>
            <div className="max-w-xl">
              <p className="mk-eyebrow">When you are ready for more</p>
              <h2 id="suite-heading" className="mk-h2 mt-4">
                One account for the whole studio.
              </h2>
            </div>
            <Link href="/features" className="mk-link font-semibold">
              See every feature
            </Link>
          </div>
          <div className="mt-12 grid gap-5 md:grid-cols-3">
            {[
              { img: "pt-lilac", t: "Print store", d: "Sell prints, canvas, albums and digital files from inside the gallery, with coupons and gift cards.", href: "/features#store" },
              { img: "hs-navy-full", t: "Website", d: "Templates and a block editor for your portfolio, blog and client area, on your own domain.", href: "/features#studio" },
              { img: "hs-team-medical", t: "Studio Manager", d: "Bookings, contracts with e-signature, invoices and questionnaires in one place.", href: "/features#studio" },
            ].map((c) => (
              <Link key={c.t} href={c.href} className="group mk-card mk-focus flex flex-col overflow-hidden" data-rise>
                <div className="mk-tile relative aspect-[4/3] overflow-hidden bg-[var(--mk-paper-2)]">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={px(c.img)} alt="" loading="lazy" className="absolute inset-0 h-full w-full object-cover" />
                </div>
                <div className="p-6">
                  <h3 className="mk-h3">{c.t}</h3>
                  <p className="mt-2 text-[0.96rem] leading-relaxed mk-muted">{c.d}</p>
                </div>
              </Link>
            ))}
          </div>
        </div>
      </section>

      {/* SOCIAL PROOF (slot: renders only with real quotes) */}
      {TESTIMONIALS.length > 0 && (
        <section className="mk-section bg-[var(--mk-paper-2)]" aria-labelledby="proof-heading">
          <div className="mk-container">
            <h2 id="proof-heading" className="mk-h2 max-w-xl" data-rise>
              Photographers deliver with Pixora.
            </h2>
            <div className="mt-12 grid gap-6 md:grid-cols-3">
              {TESTIMONIALS.map((t) => (
                <figure key={t.name} className="mk-card p-7" data-rise>
                  <blockquote className="mk-serif text-xl leading-snug">&ldquo;{t.quote}&rdquo;</blockquote>
                  <figcaption className="mt-6 text-sm">
                    <span className="font-bold">{t.name}</span>
                    <span className="mk-muted"> · {t.studio}</span>
                  </figcaption>
                </figure>
              ))}
            </div>
          </div>
        </section>
      )}

      {/* MADE IN A WORKING STUDIO */}
      <section className="mk-section bg-[var(--mk-paper-2)]" aria-labelledby="studio-heading">
        <div className="mk-container grid gap-10 lg:grid-cols-[1fr_1.1fr] lg:items-center">
          <div className="grid grid-cols-2 gap-3" data-rise>
            {["pt-blue-gown", "wd-navy", "pt-pink-maternity", "ct-night"].map((n, i) => (
              <figure key={n} className={`relative border border-[var(--mk-line)] bg-white p-2 pb-7 ${i % 2 ? "mt-8" : ""}`}>
                <div className="mk-tile relative aspect-[4/5] overflow-hidden">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={px(n)} alt="" loading="lazy" className="absolute inset-0 h-full w-full object-cover" />
                </div>
                <figcaption className="absolute bottom-1.5 left-2 font-mono text-[11px] text-[var(--mk-muted)]">{String(i * 9 + 4).padStart(3, "0")}</figcaption>
              </figure>
            ))}
          </div>
          <div data-rise>
            <p className="mk-eyebrow">Made in a working studio</p>
            <h2 id="studio-heading" className="mk-h2 mt-4">
              Shaped by real delivery days, not a feature checklist.
            </h2>
            <p className="mk-lead mt-5">
              Pixora is built alongside Future MK Photos in Dallas–Fort Worth, where weddings, portraits and events go out to clients every
              week. Every photo on this page came out of that studio, and every gallery feature here has to survive a real client
              opening a real link.
            </p>
          </div>
        </div>
      </section>

      {/* FAQ */}
      <section id="faq" className="mk-section scroll-mt-20" aria-labelledby="faq-heading">
        <div className="mk-container grid gap-10 lg:grid-cols-[1fr_2fr]">
          <div data-rise>
            <p className="mk-eyebrow">Questions</p>
            <h2 id="faq-heading" className="mk-h2 mt-4">
              Good to know.
            </h2>
          </div>
          <div className="border-t border-[var(--mk-line)]">
            {FAQ.map((f) => (
              <details key={f.q} className="mk-faq group border-b border-[var(--mk-line)]">
                <summary className="mk-focus flex items-center justify-between gap-6 py-6 text-left">
                  <span className="mk-h3 !text-[1.3rem] md:!text-[1.45rem]">{f.q}</span>
                  <span className="mk-faq-icon grid h-9 w-9 shrink-0 place-items-center rounded-full border border-[var(--mk-line)]" aria-hidden="true">
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                      <path d="M12 5v14M5 12h14" />
                    </svg>
                  </span>
                </summary>
                <p className="max-w-2xl pb-7 pr-12 text-[1rem] leading-relaxed mk-muted">{f.a}</p>
              </details>
            ))}
          </div>
        </div>
      </section>

      {/* FINAL CTA */}
      <section className="relative overflow-hidden bg-[var(--mk-ink)]">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={px("wd-terence")} alt="" loading="lazy" data-drift className="absolute inset-0 h-[130%] w-full object-cover opacity-45" />
        <div className="relative mk-container py-28 text-center text-white md:py-40">
          <h2 className="mk-display mx-auto max-w-3xl">Send your next gallery with Pixora.</h2>
          <p className="mk-lead mx-auto mt-6 max-w-lg !text-white/85">Set up your first collection in minutes. The Free plan never expires.</p>
          <div className="mt-9 flex flex-wrap justify-center gap-3">
            <Link href="/signup" className="mk-btn mk-btn-light">
              Create your free account
            </Link>
            <Link href="/login" className="mk-btn border border-white/40 text-white hover:border-white">
              Log in
            </Link>
          </div>
        </div>
      </section>
    </PageShell>
  );
}
