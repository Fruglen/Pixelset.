import Link from "next/link";
import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth";
import { PRICING } from "@/lib/pricing";
import { PageShell } from "@/components/marketing/page-shell";
import ImageAccordion from "@/components/marketing/image-accordion";
import { GalleryMock } from "@/components/marketing/gallery-mock";
import { FAQ, GALLERY_FEATURES, HERO_PANELS, TESTIMONIALS } from "@/components/marketing/content";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "Pixora: client galleries for photographers",
  description:
    "Deliver photos and films in a gallery your clients will love. Favorites, comments, PIN-protected downloads, print sales and video playback, in one link.",
  openGraph: {
    title: "Pixora: client galleries for photographers",
    description: "Deliver photos and films in a gallery your clients will love.",
    images: ["/marketing/wd-heart-kiss.jpg"],
  },
};

export default async function Home() {
  // Signed-in photographers go straight to their dashboard, as before.
  const user = await getCurrentUser();
  if (user) redirect("/dashboard");

  const gallery = PRICING.find((p) => p.id === "gallery");

  return (
    <PageShell>
      {/* HERO */}
      <section className="pt-10 md:pt-16 pb-16 md:pb-24">
        <div className="mk-container">
          <div className="grid gap-8 lg:grid-cols-[1.25fr_1fr] lg:items-end">
            <div>
              <p className="mk-eyebrow mk-rise">Client galleries for photographers</p>
              <h1 className="mk-display mt-5 mk-rise-2">
                The gallery is the
                <br className="hidden sm:block" /> moment they <em className="italic text-[var(--mk-accent-deep)]">relive</em>.
              </h1>
            </div>
            <div className="mk-rise-3 lg:pb-3">
              <p className="mk-lead max-w-md">
                Deliver every photo and film from the day in one beautiful link. Clients favorite, comment, download and order
                prints, while you see exactly what they love.
              </p>
              <div className="mt-7 flex flex-wrap gap-3">
                <Link href="/signup" className="mk-btn mk-btn-dark">
                  Start free
                </Link>
                <Link href="/features" className="mk-btn mk-btn-ghost">
                  See the gallery
                </Link>
              </div>
              <p className="mt-4 text-[0.85rem] mk-muted">Free plan, unlimited galleries. No card needed.</p>
            </div>
          </div>
          <div className="mt-12 md:mt-16 mk-rise-4">
            <ImageAccordion panels={HERO_PANELS} />
          </div>
        </div>
      </section>

      {/* THE PRODUCT */}
      <section className="mk-section bg-[var(--mk-paper-2)]" aria-labelledby="product-heading">
        <div className="mk-container">
          <div className="max-w-2xl mk-reveal">
            <p className="mk-eyebrow">What your client sees</p>
            <h2 id="product-heading" className="mk-h2 mt-4">
              A gallery that feels like a print, works like an app.
            </h2>
            <p className="mk-lead mt-5">
              Big cover, calm grid, photos that keep their true shape. Sets for each part of the day, a slideshow with music, and
              nothing in the way of the pictures.
            </p>
          </div>
          <div className="mt-12 md:mt-16 md:px-8 lg:px-14 mk-reveal">
            <GalleryMock />
          </div>
        </div>
      </section>

      {/* FEATURES */}
      <section className="mk-section" aria-labelledby="features-heading">
        <div className="mk-container">
          <div className="grid gap-10 lg:grid-cols-[1fr_2fr]">
            <div className="mk-reveal lg:sticky lg:top-28 lg:self-start">
              <p className="mk-eyebrow">Built for delivery day</p>
              <h2 id="features-heading" className="mk-h2 mt-4">
                Everything after the shoot, handled.
              </h2>
              <Link href="/features" className="mk-link inline-block mt-6 font-semibold">
                Tour the Client Gallery
              </Link>
            </div>
            <div className="grid sm:grid-cols-2 gap-x-10 gap-y-12">
              {GALLERY_FEATURES.map((f, i) => (
                <div key={f.title} className="mk-reveal border-t border-[var(--mk-line)] pt-6">
                  <p className="text-[0.8rem] font-bold text-[var(--mk-accent-deep)] tabular-nums">0{i + 1}</p>
                  <h3 className="mk-h3 mt-3">{f.title}</h3>
                  <p className="mt-3 text-[0.98rem] leading-relaxed mk-muted">{f.body}</p>
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* VIDEO */}
      <section id="video" className="mk-section bg-[var(--mk-ink)] text-white scroll-mt-20" aria-labelledby="video-heading">
        <div className="mk-container grid gap-12 lg:grid-cols-2 lg:items-center">
          <div className="mk-reveal">
            <p className="mk-eyebrow !text-[#c8b493]">Photos and films, together</p>
            <h2 id="video-heading" className="mk-h2 mt-4">
              Deliver the film in the same link as the photos.
            </h2>
            <p className="mk-lead mt-5 !text-[#cfc7bb]">
              Upload highlight films and full-length edits next to the stills. They play right in the gallery with a poster frame,
              go full screen on a TV or laptop, and can be downloaded when you allow it.
            </p>
            <ul className="mt-8 grid gap-3 text-[0.98rem] text-[#e6dfd4]">
              {[
                "Plays in the browser on phones, tablets, laptops and TVs",
                "Its own download switch, separate from photos",
                "Comments and favorites work on films too",
              ].map((t) => (
                <li key={t} className="flex gap-3">
                  <span className="mt-[0.6em] h-px w-5 shrink-0 bg-[#c8b493]" aria-hidden="true" />
                  {t}
                </li>
              ))}
            </ul>
          </div>
          <div className="mk-reveal">
            <div className="relative aspect-video overflow-hidden rounded-[20px] bg-black">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src="/marketing/wd-trad-couple.jpg" alt="Poster frame of a wedding highlight film" className="absolute inset-0 h-full w-full object-cover opacity-90" loading="lazy" />
              <div className="absolute inset-0 bg-gradient-to-t from-black/70 via-transparent to-black/10" />
              <span className="absolute inset-0 grid place-items-center" aria-hidden="true">
                <span className="h-16 w-16 md:h-20 md:w-20 rounded-full bg-white/95 grid place-items-center shadow-lg">
                  <svg width="26" height="26" viewBox="0 0 24 24" fill="var(--mk-ink)">
                    <path d="M8 5.5v13l11-6.5z" />
                  </svg>
                </span>
              </span>
              <div className="absolute bottom-0 left-0 right-0 p-5 md:p-6 flex items-end justify-between gap-4">
                <div>
                  <p className="text-[11px] font-bold uppercase tracking-[0.22em] text-white/75">Highlight film</p>
                  <p className="mk-serif text-2xl md:text-3xl mt-1">Ngozi &amp; Emeka</p>
                </div>
                <span className="rounded-full bg-black/45 px-3 py-1 text-[12px] tabular-nums">4:12</span>
              </div>
              <div className="absolute bottom-0 left-0 right-0 h-1 bg-white/20" aria-hidden="true">
                <div className="h-full w-[34%] bg-[#c8b493]" />
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* HOW IT WORKS */}
      <section className="mk-section" aria-labelledby="how-heading">
        <div className="mk-container">
          <div className="max-w-2xl mk-reveal">
            <p className="mk-eyebrow">From card to client</p>
            <h2 id="how-heading" className="mk-h2 mt-4">
              Four steps, about ten minutes.
            </h2>
          </div>
          <ol className="mt-14 grid gap-px bg-[var(--mk-line)] border border-[var(--mk-line)] rounded-[20px] overflow-hidden sm:grid-cols-2 lg:grid-cols-4">
            {[
              { t: "Upload", d: "Drag in photos and films, sort them into sets. Uploads resume if your connection drops." },
              { t: "Design", d: "Pick a cover style, fonts and colors, or apply a saved preset in one click." },
              { t: "Share", d: "Send the link by email or copy it. Add a password, PIN or expiry date if you need one." },
              { t: "Deliver", d: "Clients view, favorite, download and order prints. You watch it happen in Activities." },
            ].map((s, i) => (
              <li key={s.t} className="bg-[var(--mk-paper)] p-7 md:p-8 mk-reveal">
                <span className="mk-serif text-5xl text-[var(--mk-accent)]">{i + 1}</span>
                <h3 className="mt-6 text-lg font-bold">{s.t}</h3>
                <p className="mt-2 text-[0.96rem] leading-relaxed mk-muted">{s.d}</p>
              </li>
            ))}
          </ol>
        </div>
      </section>

      {/* BEYOND THE GALLERY */}
      <section className="mk-section pt-0" aria-labelledby="suite-heading">
        <div className="mk-container">
          <div className="flex flex-col md:flex-row md:items-end md:justify-between gap-6 mk-reveal">
            <div className="max-w-xl">
              <p className="mk-eyebrow">When you are ready for more</p>
              <h2 id="suite-heading" className="mk-h2 mt-4">
                One account for the whole studio.
              </h2>
            </div>
            <Link href="/pricing#compare" className="mk-link font-semibold">
              Compare products
            </Link>
          </div>
          <div className="mt-12 grid gap-5 md:grid-cols-3">
            {[
              { img: "pt-lilac", t: "Print store", d: "Sell prints, canvas, albums and digital files from inside the gallery, with coupons and gift cards.", href: "/features#store" },
              { img: "hs-navy-full", t: "Website", d: "Templates and a block editor for your portfolio, blog and client area, on your own domain.", href: "/features#studio" },
              { img: "pt-child-cameroon", t: "Studio Manager", d: "Bookings, contracts with e-signature, invoices and questionnaires in one place.", href: "/features#studio" },
            ].map((c) => (
              <Link key={c.t} href={c.href} className="group mk-card overflow-hidden mk-reveal mk-focus flex flex-col">
                <div className="mk-tile relative aspect-[4/3] overflow-hidden bg-[var(--mk-paper-2)]">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={`/marketing/${c.img}.jpg`} alt="" loading="lazy" className="absolute inset-0 h-full w-full object-cover" />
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
            <h2 id="proof-heading" className="mk-h2 max-w-xl mk-reveal">
              Photographers deliver with Pixora.
            </h2>
            <div className="mt-12 grid gap-6 md:grid-cols-3">
              {TESTIMONIALS.map((t) => (
                <figure key={t.name} className="mk-card p-7 mk-reveal">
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

      {/* MADE WITH A STUDIO */}
      <section className="mk-section bg-[var(--mk-paper-2)]" aria-labelledby="studio-heading">
        <div className="mk-container grid gap-10 lg:grid-cols-[1fr_1.1fr] lg:items-center">
          <div className="grid grid-cols-2 gap-3 mk-reveal">
            {["pt-blue-gown", "xm-kids-tree", "pt-pink-maternity", "ct-night"].map((n, i) => (
              <div key={n} className={`mk-tile relative overflow-hidden rounded-[14px] ${i % 2 === 0 ? "aspect-[4/5]" : "aspect-[4/5] mt-8"}`}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={`/marketing/${n}.jpg`} alt="" loading="lazy" className="absolute inset-0 h-full w-full object-cover" />
              </div>
            ))}
          </div>
          <div className="mk-reveal">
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

      {/* PRICING TEASER */}
      {gallery && (
        <section className="mk-section" aria-labelledby="pricing-heading">
          <div className="mk-container">
            <div className="text-center max-w-2xl mx-auto mk-reveal">
              <p className="mk-eyebrow">Pricing</p>
              <h2 id="pricing-heading" className="mk-h2 mt-4">
                Start free. Upgrade when the work does.
              </h2>
              <p className="mk-lead mt-4">Client Gallery plans, billed yearly. Monthly billing is available on every paid plan.</p>
            </div>
            <div className="mt-12 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              {gallery.plans.slice(0, 4).map((plan) => (
                <div
                  key={plan.name}
                  className={`relative rounded-[20px] p-6 flex flex-col mk-reveal ${
                    plan.highlight ? "bg-[var(--mk-ink)] text-white" : "bg-white border border-[var(--mk-line)]"
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 min-h-[24px]">
                    <p className="font-bold">{plan.name}</p>
                    {plan.highlight && <span className="mk-eyebrow !text-[#c8b493] !tracking-[0.16em]">Popular</span>}
                  </div>
                  <p className="mt-3">
                    <span className="mk-serif text-5xl">{plan.annual}</span>
                    <span className={plan.highlight ? "text-white/60" : "mk-muted"}> /mo</span>
                  </p>
                  <ul className={`mt-5 space-y-2 text-[0.92rem] flex-1 ${plan.highlight ? "text-white/80" : "mk-muted"}`}>
                    {plan.features.slice(0, 3).map((f) => (
                      <li key={f} className="flex gap-2.5">
                        <CheckIcon />
                        <span>{f}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>
            <div className="mt-10 text-center">
              <Link href="/pricing" className="mk-btn mk-btn-ghost">
                See all plans and products
              </Link>
            </div>
          </div>
        </section>
      )}

      {/* FAQ */}
      <section id="faq" className="mk-section pt-0 scroll-mt-20" aria-labelledby="faq-heading">
        <div className="mk-container grid gap-10 lg:grid-cols-[1fr_2fr]">
          <div className="mk-reveal">
            <p className="mk-eyebrow">Questions</p>
            <h2 id="faq-heading" className="mk-h2 mt-4">
              Good to know.
            </h2>
          </div>
          <div className="border-t border-[var(--mk-line)]">
            {FAQ.map((f) => (
              <details key={f.q} className="mk-faq border-b border-[var(--mk-line)] group">
                <summary className="mk-focus flex items-center justify-between gap-6 py-6 text-left">
                  <span className="mk-h3 !text-[1.3rem] md:!text-[1.45rem]">{f.q}</span>
                  <span className="mk-faq-icon shrink-0 h-9 w-9 rounded-full border border-[var(--mk-line)] grid place-items-center" aria-hidden="true">
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                      <path d="M12 5v14M5 12h14" />
                    </svg>
                  </span>
                </summary>
                <p className="pb-7 pr-12 text-[1rem] leading-relaxed mk-muted max-w-2xl">{f.a}</p>
              </details>
            ))}
          </div>
        </div>
      </section>

      {/* FINAL CTA */}
      <section className="relative overflow-hidden">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/marketing/wd-staircase.jpg" alt="" loading="lazy" className="absolute inset-0 h-full w-full object-cover" />
        <div className="absolute inset-0 bg-[rgba(20,17,14,0.62)]" />
        <div className="relative mk-container py-28 md:py-40 text-center text-white">
          <h2 className="mk-display max-w-3xl mx-auto">Send your next gallery with Pixora.</h2>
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

function CheckIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="var(--mk-accent)" strokeWidth="2" className="mt-[0.2em] shrink-0" aria-hidden="true">
      <path d="M5 12.5l4.5 4.5L19 7.5" />
    </svg>
  );
}
