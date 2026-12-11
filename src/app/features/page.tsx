import Link from "next/link";
import { PageShell } from "@/components/marketing/page-shell";
import { GalleryMock } from "@/components/marketing/gallery-mock";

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

export default function FeaturesPage() {
  return (
    <PageShell>
      <section className="pt-12 md:pt-20 pb-16">
        <div className="mk-container">
          <div className="max-w-3xl">
            <p className="mk-eyebrow mk-rise">The Client Gallery</p>
            <h1 className="mk-display mt-5 mk-rise-2">Built around the moment your client opens the link.</h1>
            <p className="mk-lead mt-6 max-w-xl mk-rise-3">
              Pixora is a gallery first. Here is everything that happens between your upload and their download.
            </p>
            <div className="mt-8 flex flex-wrap gap-3 mk-rise-3">
              <Link href="/signup" className="mk-btn mk-btn-dark">
                Start free
              </Link>
              <Link href="/pricing" className="mk-btn mk-btn-ghost">
                View pricing
              </Link>
            </div>
          </div>
          <div className="mt-14 md:mt-20 md:px-8 lg:px-14 mk-rise-4">
            <GalleryMock />
          </div>
        </div>
      </section>

      {BLOCKS.map((b, i) => (
        <section key={b.title} id={b.id} className={`mk-section scroll-mt-20 ${i % 2 === 0 ? "bg-[var(--mk-paper-2)]" : ""}`}>
          <div className={`mk-container grid gap-10 lg:gap-16 lg:grid-cols-2 lg:items-center`}>
            <div className={`mk-reveal ${i % 2 === 1 ? "lg:order-2" : ""}`}>
              <div className="mk-tile relative aspect-[4/5] sm:aspect-[5/4] lg:aspect-[4/5] overflow-hidden rounded bg-[var(--mk-paper-2)]">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={`/marketing/px/${b.img}.webp`} alt={b.alt} loading="lazy" className="absolute inset-0 h-full w-full object-cover" />
              </div>
            </div>
            <div className="mk-reveal">
              <p className="mk-eyebrow">{b.eyebrow}</p>
              <h2 className="mk-h2 mt-4">{b.title}</h2>
              <p className="mk-lead mt-5">{b.body}</p>
              <ul className="mt-8 border-t border-[var(--mk-line)]">
                {b.points.map((p) => (
                  <li key={p} className="py-3.5 border-b border-[var(--mk-line)] text-[0.98rem] flex gap-3">
                    <span className="text-[var(--mk-accent)]" aria-hidden="true">
                      —
                    </span>
                    {p}
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </section>
      ))}

      <section id="studio" className="mk-section bg-[var(--mk-ink)] text-white scroll-mt-20">
        <div className="mk-container">
          <div className="max-w-2xl mk-reveal">
            <p className="mk-eyebrow !text-white">Also in your account</p>
            <h2 className="mk-h2 mt-4">Website and Studio Manager, when you need them.</h2>
          </div>
          <div className="mt-12 grid gap-px bg-white/10 rounded overflow-hidden md:grid-cols-2">
            {[
              {
                t: "Website",
                d: "Eight templates, a block editor with 30+ blocks, a blog, SEO controls and a client area that lists your galleries. Runs on a free subdomain or your own domain.",
              },
              {
                t: "Studio Manager",
                d: "Session types and mini sessions with a public booking page, contracts with e-signature, invoices with payment schedules, questionnaires, contacts and a project board.",
              },
            ].map((c) => (
              <div key={c.t} className="bg-[var(--mk-ink)] p-8 md:p-10 mk-reveal">
                <h3 className="mk-h3">{c.t}</h3>
                <p className="mt-3 text-[1rem] leading-relaxed text-[var(--mk-on-ink-2)]">{c.d}</p>
              </div>
            ))}
          </div>
          <div className="mt-12 flex flex-wrap gap-3">
            <Link href="/signup" className="mk-btn mk-btn-light">
              Create your free account
            </Link>
            <Link href="/pricing" className="mk-btn border border-white/40 text-white hover:border-white">
              See pricing
            </Link>
          </div>
        </div>
      </section>
    </PageShell>
  );
}
