import Link from "next/link";
import { PageShell } from "@/components/marketing/page-shell";
import { DeviceShowcase } from "@/components/marketing/landing/device-showcase";
import { Arrow, CTA, Lines } from "@/components/marketing/ui";

export const metadata = {
  title: "Client Gallery: Pixora",
  description:
    "A tour of the Pixora Client Gallery: covers and design, favorites and proofing, comments, downloads, privacy, video delivery, print store and mobile gallery apps.",
};

type Block = { id?: string; eyebrow: string; title: string; body: string; points: string[]; img: string; alt: string };

const BLOCKS: Block[] = [
  {
    eyebrow: "Design",
    title: "Seven cover styles, your fonts, your colors.",
    body: "Every collection gets a cover that sets the tone, with a focal point so faces never get cropped. Choose a font pairing and palette, a vertical or horizontal grid, and how big and tight the thumbnails sit.",
    points: ["Photo or video cover", "6 font pairings and 9 palettes", "Save any setup as a preset"],
    img: "pt-arlette",
    alt: "Portrait in a black gown against a golden backdrop, used as a gallery cover",
  },
  {
    eyebrow: "Proofing",
    title: "Favorites and notes that turn into decisions.",
    body: "Clients make as many favorite lists as they need (album picks, prints, retouching) and add a note to any photo. Selection limits stop a 40-photo album from becoming 140.",
    points: ["Multiple named lists per client", "Per-photo notes", "Copy picks into Lightroom by filename"],
    img: "wd-kiss",
    alt: "Couple sharing a kiss, a favorited wedding photo",
  },
  {
    eyebrow: "Delivery",
    title: "Downloads with the controls you actually need.",
    body: "Offer originals, high-res 3600px, medium 2048px, web 1024px or smaller. Protect downloads with a 4-digit PIN and a use limit, cap free downloads per client, and allow download-all as a single ZIP.",
    points: ["Single photo or download-all", "PIN with use limits", "Separate switch for video downloads"],
    img: "ev-sorority",
    alt: "A large group of sorority sisters posing on a staircase",
  },
  {
    id: "privacy",
    eyebrow: "Privacy",
    title: "Only the right people get in.",
    body: "Password-protect a collection, ask visitors for their email before entry, hide individual photos, or lock a set so only someone with its code can see it. Galleries can expire on a date you choose.",
    points: ["Gallery password and email gate", "Private photos and client-exclusive sets", "Draft, pre-release and published states"],
    img: "pt-flower-maternity",
    alt: "Black and white maternity portrait",
  },
  {
    id: "store",
    eyebrow: "Print store",
    title: "Sell prints without leaving the gallery.",
    body: "Attach a price sheet and a Buy button appears on every photo. Prints, canvas, metal, albums, cards and digital downloads, with coupons, gift cards and order tracking on your side.",
    points: ["Price sheets per collection", "Coupons and gift cards", "Orders with fulfillment status"],
    img: "pt-blue-gown",
    alt: "Maternity portrait in a flowing blue gown",
  },
  {
    eyebrow: "On their phone",
    title: "A gallery app on the home screen.",
    body: "Turn any collection into an installable mobile gallery app, with the cover photo as its icon. It is the first thing a proud parent shows at dinner.",
    points: ["Installs from the browser", "Icon made from the cover", "Create apps for any client"],
    img: "pt-daisy",
    alt: "Portrait by the water with the city behind",
  },
];

const check = (
  <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M5 12.5l4.5 4.5L19 7.5" />
  </svg>
);

function FeatureBlock({ b, i }: { b: Block; i: number }) {
  const flip = i % 2 === 1;
  return (
    <section id={b.id} className="mk-section scroll-mt-20" aria-labelledby={`fb-${i}`}>
      <div className="mk-container grid gap-12 lg:grid-cols-12 lg:items-center lg:gap-20">
        <div className={`lg:col-span-7 ${flip ? "lg:order-2" : ""}`}>
          <div data-scale-in className="relative aspect-[4/5] overflow-hidden rounded-[var(--mk-radius)] bg-[var(--mk-paper-2)] shadow-[var(--mk-shadow-3)] sm:aspect-[5/4]">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img data-parallax="-0.12" src={`/marketing/px/${b.img}.webp`} alt={b.alt} loading="lazy" className="absolute inset-[-8%] h-[116%] w-[116%] max-w-none object-cover" />
            <span className="mk-frame-label absolute left-4 top-4 rounded-full bg-white/85 px-3 py-1 text-[var(--mk-ink)] backdrop-blur">
              {String(i + 1).padStart(2, "0")}A · {b.eyebrow}
            </span>
          </div>
        </div>
        <div className="lg:col-span-5">
          <p className="mk-eyebrow mk-reveal">{b.eyebrow}</p>
          <Lines id={`fb-${i}`} as="h2" className="mk-h2 mt-4" lines={[b.title]} />
          <p className="mk-lead mk-reveal mk-d1 mt-6">{b.body}</p>
          <ul className="mt-8 space-y-3">
            {b.points.map((p, j) => (
              <li key={p} className={`mk-reveal mk-d${Math.min(j + 2, 4)} flex items-center gap-3 text-[1rem]`}>
                <span className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-[var(--mk-ink)] text-white">{check}</span>
                {p}
              </li>
            ))}
          </ul>
        </div>
      </div>
    </section>
  );
}

export default function FeaturesPage() {
  return (
    <PageShell>
      <section className="relative overflow-hidden pb-20 pt-16 md:pb-32 md:pt-28">
        <div className="mk-mesh opacity-50" aria-hidden="true" />
        <div className="relative mk-container text-center" data-hero-fade>
          <p className="mk-eyebrow mk-reveal">The client gallery</p>
          <Lines as="h1" className="mk-mega mx-auto mt-6 max-w-5xl" lines={["Built for the moment", <span key="f" className="mk-grad-text">they open the link.</span>]} />
          <p className="mk-lead mk-reveal mk-d2 mx-auto mt-8 max-w-xl">
            Pixora is a gallery first. Here is everything that happens between your upload and their download.
          </p>
          <div className="mk-reveal mk-d3 mt-10 flex flex-wrap justify-center gap-3">
            <CTA href="/signup" tone="dark">
              Start free
            </CTA>
            <Link href="/pricing" className="mk-btn mk-btn-ghost">
              View pricing <Arrow />
            </Link>
          </div>
        </div>
        <div className="relative mk-wide mt-16 md:mt-24">
          <DeviceShowcase />
        </div>
      </section>

      {BLOCKS.slice(0, 3).map((b, i) => (
        <FeatureBlock key={b.title} b={b} i={i} />
      ))}

      <section data-zoom className="relative h-[100svh] overflow-hidden bg-white" aria-label="Wedding gallery cover">
        <div className="mk-zoom-frame absolute inset-0 bg-black">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/marketing/px/wd-terence.webp" alt="Couple embracing outdoors" className="absolute inset-0 h-full w-full object-cover" />
          <div className="absolute inset-0 bg-gradient-to-t from-black/70 via-transparent to-black/10" />
          <div className="absolute inset-x-0 bottom-0 mk-container pb-12 text-white md:pb-20">
            <p data-zoom-caption className="mk-frame-label opacity-80">Cover · Focal point set on the faces</p>
            <p data-zoom-caption className="mt-4 max-w-3xl text-[clamp(2.2rem,5.6vw,5rem)] font-bold leading-[1] tracking-[-0.045em]">
              The cover sets the tone. The faces never get cropped.
            </p>
          </div>
        </div>
      </section>

      {BLOCKS.slice(3).map((b, i) => (
        <FeatureBlock key={b.title} b={b} i={i + 3} />
      ))}

      <section id="studio" className="relative mk-section scroll-mt-20 overflow-hidden bg-[#0b0b0c] text-white">
        <div className="mk-mesh mk-mesh-dark opacity-50" aria-hidden="true" />
        <div className="relative mk-container">
          <p className="mk-eyebrow mk-reveal !text-white/60">Also in your account</p>
          <Lines className="mk-h2 mt-4 max-w-3xl" lines={["Website and Studio,", <span key="s" className="text-white/50">when you need them.</span>]} />
          <div className="mt-14 grid gap-5 md:grid-cols-2">
            {[
              {
                t: "Website",
                d: "54 templates, a block editor with 30+ blocks, a blog, SEO controls and a client area that lists your galleries. Runs on a free subdomain or your own domain.",
                img: "hs-navy-full",
              },
              {
                t: "Studio Manager",
                d: "Session types and mini sessions with a public booking page, contracts with e-signature, invoices with payment schedules, questionnaires, contacts and a project board.",
                img: "hs-team-medical",
              },
            ].map((c, i) => (
              <div key={c.t} className={`mk-reveal mk-d${i + 1} group overflow-hidden rounded-[var(--mk-radius)] border border-white/10 bg-white/[0.04] backdrop-blur`}>
                <div className="relative aspect-[16/9] overflow-hidden">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={`/marketing/px/${c.img}.webp`} alt="" loading="lazy" className="absolute inset-0 h-full w-full object-cover transition-transform duration-[1.2s] [transition-timing-function:var(--mk-spring)] group-hover:scale-105" />
                </div>
                <div className="p-8 md:p-10">
                  <h3 className="text-[1.6rem] font-semibold tracking-[-0.03em]">{c.t}</h3>
                  <p className="mt-3 text-[1rem] leading-relaxed text-white/65">{c.d}</p>
                </div>
              </div>
            ))}
          </div>
          <div className="mt-14 flex flex-wrap gap-3">
            <CTA href="/signup" tone="light">
              Create your free account
            </CTA>
            <Link href="/pricing" className="mk-btn border border-white/30 text-white hover:border-white hover:bg-white/10">
              See pricing <Arrow />
            </Link>
          </div>
        </div>
      </section>
    </PageShell>
  );
}
