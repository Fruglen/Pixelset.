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
import { DeviceShowcase } from "@/components/marketing/landing/device-showcase";
import { Highlights, type Highlight } from "@/components/marketing/landing/highlights";
import { Story, type StoryStep } from "@/components/marketing/landing/story";
import { Arrow, CTA, Lines } from "@/components/marketing/ui";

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

const ic = (d: string) => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
    <path d={d} />
  </svg>
);
const ICONS = [
  ic("M12 20s-7-4.4-7-10a4 4 0 017-2.6A4 4 0 0119 10c0 5.6-7 10-7 10z"),
  ic("M4 5h16v11H8l-4 4V5z"),
  ic("M12 4v11m0 0l-4-4m4 4l4-4M5 20h14"),
  ic("M6 11V8a6 6 0 1112 0v3M5 11h14v9H5z"),
  ic("M12 7v5l3 2M12 21a9 9 0 110-18 9 9 0 010 18z"),
  ic("M3 12s3.5-6 9-6 9 6 9 6-3.5 6-9 6-9-6-9-6zM12 14.5a2.5 2.5 0 100-5 2.5 2.5 0 000 5z"),
];

const HIGHLIGHTS: Highlight[] = [
  { label: "Films", title: "Wedding films play right beside the photos.", img: "wd-navy", href: "/#video" },
  { label: "TV mode", title: "Put the whole day on the big screen.", img: "ev-vera", href: "/#video" },
  { label: "Print store", title: "Prints, canvas and albums, sold in the gallery.", img: "pt-lilac", href: "/features#store" },
  { label: "Website", title: "Your portfolio on your own domain.", img: "hs-navy-full", href: "/features#studio" },
  { label: "Studio", title: "Bookings, contracts and invoices in one place.", img: "hs-team-medical", href: "/features#studio" },
  { label: "Phone app", title: "Every gallery installs as its own app.", img: "pt-daisy", href: "/features" },
];

const STORY: StoryStep[] = [
  {
    label: "Deliver",
    title: "Upload once. Every photo and film, in one link.",
    body: "Drag in the whole day, RAW and video included. Pixora builds the sets, the cover and the slideshow, then sends your client a link that opens beautifully on any screen.",
    img: "wd-terence",
    alt: "Couple embracing outdoors, the cover of a delivered gallery",
  },
  {
    label: "Proof",
    title: "They pick favorites. You see every choice.",
    body: "Clients build named lists with a note on each photo, inside the limits you set. The picks copy straight into Lightroom as a filename list.",
    img: "wd-kiss",
    alt: "Couple in purple traditional attire sharing a kiss, a favorited photo",
    pos: "50% 20%",
  },
  {
    label: "Protect",
    title: "Only the right people get in.",
    body: "Gallery passwords, email registration, private photos and client-only sets. Downloads sit behind a 4-digit PIN with a use limit.",
    img: "pt-flower-maternity",
    alt: "Black and white maternity portrait framed by a flower",
  },
  {
    label: "Sell",
    title: "The order follows the favorites.",
    body: "Attach a price sheet and a Buy button appears on every photo. Prints ship from a professional lab, with coupons and gift cards built in.",
    img: "pt-blue-gown",
    alt: "Maternity portrait in a flowing blue gown",
  },
];

export default async function Home() {
  // Signed-in photographers go straight to their dashboard, as before.
  const user = await getCurrentUser();
  if (user) redirect("/dashboard");

  return (
    <PageShell>
      <Hero3D />

      {/* PRODUCT HERO: the gallery on every screen */}
      <section className="relative overflow-hidden pb-24 pt-10 md:pb-36 md:pt-16" aria-labelledby="screens-heading">
        <div className="mk-container text-center">
          <p className="mk-eyebrow mk-reveal">The client gallery</p>
          <Lines id="screens-heading" className="mk-h2 mx-auto mt-4 max-w-4xl" lines={["Beautiful on every screen.", <span key="b" className="mk-ink-60">Built for the moment they open it.</span>]} />
        </div>
        <div className="mk-wide mt-14 md:mt-20">
          <DeviceShowcase />
        </div>
      </section>

      {/* STATEMENT: words light up as you read */}
      <section className="mk-section pt-10" aria-label="Why Pixora">
        <div className="mk-container">
          <p data-words className="max-w-5xl text-[clamp(1.9rem,4.4vw,3.7rem)] font-semibold leading-[1.12] tracking-[-0.04em]">
            Pixora is built in a working studio, where weddings, portraits and events go out to clients every week. Every frame deserves a
            delivery that feels like handing over the prints. One link. Every photo, every film, every pick, and the order that follows.
          </p>
        </div>
      </section>

      {/* ZOOM: the photo opens from a card to full bleed */}
      <section data-zoom className="relative h-[100svh] overflow-hidden bg-white" aria-label="Purple and gold wedding">
        <div className="mk-zoom-frame absolute inset-0 bg-black">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={px("wd-groomsmen")} alt="Groom and groomsmen in purple agbada" className="absolute inset-0 h-full w-full object-cover object-[50%_30%]" />
          <div className="absolute inset-0 bg-gradient-to-t from-black/70 via-black/10 to-black/20" />
          <div className="absolute inset-x-0 bottom-0 mk-container pb-12 text-white md:pb-20">
            <p data-zoom-caption className="mk-frame-label opacity-80">Frame 001 · Purple and gold wedding · Dallas</p>
            <p data-zoom-caption className="mt-4 max-w-3xl text-[clamp(2.2rem,5.6vw,5rem)] font-bold leading-[1] tracking-[-0.045em]">
              Every frame, delivered like it matters.
            </p>
          </div>
        </div>
      </section>

      {/* 01 CLIENT GALLERY */}
      <section id="gallery" className="mk-section scroll-mt-16" aria-labelledby="gallery-heading">
        <div className="mk-container">
          <div className="grid gap-8 lg:grid-cols-[1fr_1fr] lg:items-end" data-rise>
            <div>
              <p className="mk-eyebrow">01 · Try it</p>
              <Lines id="gallery-heading" className="mk-h2 mt-4" lines={["Clients pick favorites", <span key="g">like a <span className="mk-grad-text">proof sheet.</span></span>]} />
            </div>
            <p className="mk-lead">
              Every gallery opens like a contact sheet. Clients tap the frames they love, you see the picks as they happen, and the
              order follows. Try it: turn the table and pick a few.
            </p>
          </div>
          <div className="mt-10" data-rise>
            <GalleryTable3D />
          </div>
          <ul className="mk-hairgrid mt-20">
            {GALLERY_FEATURES.map((f, i) => (
              <li key={f.title} className="group mk-reveal">
                <div className="flex items-center justify-between">
                  <span className="mk-icon-chip transition-transform duration-500 group-hover:-translate-y-0.5 group-hover:rotate-[-4deg]" aria-hidden="true">
                    {ICONS[i % ICONS.length]}
                  </span>
                  <span className="mk-frame-label text-[var(--mk-muted)]">{String(i + 1).padStart(3, "0")}</span>
                </div>
                <h3 className="mt-6 text-[1.15rem] font-semibold tracking-[-0.025em]">{f.title}</h3>
                <p className="mt-2 text-[0.97rem] leading-relaxed mk-muted">{f.body}</p>
              </li>
            ))}
          </ul>
        </div>
      </section>

      {/* STICKY STORY */}
      <section className="mk-section bg-white pt-0" aria-labelledby="story-heading">
        <div className="mk-container mb-6 md:mb-0">
          <p className="mk-eyebrow mk-reveal">From upload to order</p>
          <Lines id="story-heading" className="mk-h2 mt-4 max-w-3xl" lines={["One gallery does", "the whole job."]} />
        </div>
        <Story steps={STORY} />
      </section>

      {/* HIGHLIGHTS RAIL */}
      <section className="mk-section bg-[var(--mk-paper-2)]" aria-labelledby="hl-heading">
        <div className="mk-container flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
          <Lines id="hl-heading" className="mk-h2 max-w-2xl" lines={["Get the highlights."]} />
          <Link href="/features" className="mk-textlink mk-reveal">
            See every feature <Arrow />
          </Link>
        </div>
        <div className="mt-10">
          <Highlights items={HIGHLIGHTS} />
        </div>
      </section>

      {/* 02 VIDEO GALLERY */}
      <section id="video" className="relative mk-section scroll-mt-16 overflow-hidden bg-[#0b0b0c] text-white" aria-labelledby="video-heading">
        <div className="mk-mesh mk-mesh-dark opacity-50" aria-hidden="true" />
        <div className="relative mk-container">
          <div className="grid gap-8 lg:grid-cols-[1fr_1fr] lg:items-end" data-rise>
            <div>
              <p className="mk-eyebrow">02 · Video galleries</p>
              <Lines id="video-heading" className="mk-h2 mt-4" lines={["Films beside the photos.", <span key="v" className="text-white/50">And on the big screen.</span>]} />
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

      {/* NUMBERS */}
      <section className="mk-section" aria-label="Pixora in numbers">
        <div className="mk-container grid grid-cols-2 gap-y-14 md:grid-cols-4">
          {[
            { n: 10, p: "$", s: "", l: "a month, everything included" },
            { n: 200, p: "", s: " GB", l: "of storage in the plan" },
            { n: 54, p: "", s: "", l: "website templates" },
            { n: 0, p: "", s: "%", l: "store fee on the Pixora plan" },
          ].map((x, i) => (
            <div key={x.l} className={`mk-reveal mk-d${i + 1} border-l border-[var(--mk-line)] pl-5 md:pl-7`}>
              <p className="text-[clamp(2.8rem,6vw,5rem)] font-bold leading-none tracking-[-0.05em]">
                <span data-count={x.n} data-prefix={x.p} data-suffix={x.s}>
                  {x.p}
                  {x.n}
                  {x.s}
                </span>
              </p>
              <p className="mt-3 max-w-[12rem] text-[.95rem] mk-muted">{x.l}</p>
            </div>
          ))}
        </div>
      </section>

      {/* 03 PRICING */}
      <section id="pricing" className="mk-section scroll-mt-16 bg-[var(--mk-paper-2)]" aria-labelledby="pricing-heading">
        <div className="mk-container">
          <div className="max-w-2xl" data-rise>
            <p className="mk-eyebrow">03 · Pricing</p>
            <Lines id="pricing-heading" className="mk-h2 mt-4" lines={["One plan.", <span key="p" className="mk-ink-60">$10 a month, {PLAN_STORAGE_LABEL} included.</span>]} />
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
              <figure key={n} data-parallax={i % 2 ? "0.18" : "0.06"} className={`relative rounded-[6px] bg-white p-2 pb-8 shadow-[var(--mk-shadow-2)] ${i % 2 ? "mt-10" : ""}`}>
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
            <Lines id="studio-heading" className="mk-h2 mt-4" lines={["Shaped by real", "delivery days."]} />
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
            <Lines id="faq-heading" className="mk-h2 mt-4" lines={["Good to know."]} />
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
          <Lines className="mk-mega mx-auto max-w-5xl" lines={["Send your next", "gallery with Pixora."]} />
          <p className="mk-lead mx-auto mt-6 max-w-lg !text-white/85">Set up your first collection in minutes. The Free plan never expires.</p>
          <div className="mt-9 flex flex-wrap justify-center gap-3">
            <CTA href="/signup" tone="light">
              Create your free account
            </CTA>
            <Link href="/login" className="mk-btn border border-white/30 text-white hover:border-white hover:bg-white/10">
              Log in <Arrow />
            </Link>
          </div>
        </div>
      </section>
    </PageShell>
  );
}
