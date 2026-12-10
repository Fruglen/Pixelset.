import Link from "next/link";
import { ADD_ONS, PRICING } from "@/lib/pricing";
import { PageShell } from "@/components/marketing/page-shell";
import { PricingTable } from "@/components/marketing/pricing-table";

export const metadata = {
  title: "Pricing: Pixora",
  description: "Simple pricing for Client Gallery, Website, Studio Manager and the full Pixora Suite. Start free.",
};

const COMPARE = [
  { id: "gallery", what: "Deliver photos and films, proofing, downloads, print store, mobile gallery apps." },
  { id: "website", what: "Portfolio site with templates, block editor, blog, SEO and your own domain." },
  { id: "studio", what: "Bookings, mini sessions, contracts, invoices, questionnaires and a project board." },
  { id: "suite", what: "Everything above in one plan, for less than buying the products separately." },
];

const PRICING_FAQ = [
  {
    q: "Can I start on the Free plan and upgrade later?",
    a: "Yes. Every product has a Free plan. Upgrades take effect straight away and are prorated, and your galleries, site and documents stay exactly as they are.",
  },
  {
    q: "What happens if I cancel?",
    a: "Paid features stay on until the end of the period you paid for, then the account moves to the Free plan. Cancellations are not refunded.",
  },
  {
    q: "Do I need the Suite?",
    a: "Only if you use more than one product. Most photographers start with Client Gallery and add Website or Studio Manager later. The Suite saves money once you use two or more.",
  },
];

export default function PricingPage() {
  const main = PRICING.filter((p) => p.id !== "volume");
  const volume = PRICING.find((p) => p.id === "volume");
  return (
    <PageShell>
      <section className="pt-12 md:pt-20 pb-16 md:pb-24">
        <div className="mk-container">
          <div className="text-center max-w-2xl mx-auto">
            <p className="mk-eyebrow mk-rise">Pricing</p>
            <h1 className="mk-display mt-5 mk-rise-2">Simple plans that grow with your studio.</h1>
            <p className="mk-lead mt-6 mk-rise-3">Start free on any product. Upgrade one product, or get everything with the Suite.</p>
          </div>
          <div className="mt-12 mk-rise-4">
            <PricingTable products={main} />
          </div>
          <p className="text-center text-[0.82rem] mk-muted mt-8">All prices in USD, per month. Taxes may apply.</p>
        </div>
      </section>

      <section id="compare" className="mk-section bg-[var(--mk-paper-2)] scroll-mt-20" aria-labelledby="compare-heading">
        <div className="mk-container">
          <div className="max-w-2xl mk-reveal">
            <p className="mk-eyebrow">Compare products</p>
            <h2 id="compare-heading" className="mk-h2 mt-4">
              Pick what you need today.
            </h2>
          </div>
          <div className="mt-10 overflow-x-auto mk-reveal">
            <table className="w-full min-w-[640px] text-left border-collapse">
              <caption className="sr-only">What each Pixora product includes and its starting price</caption>
              <thead>
                <tr className="border-b border-[#d6cdbf] text-[0.78rem] uppercase tracking-[0.16em] text-[var(--mk-muted)]">
                  <th scope="col" className="py-4 pr-6 font-bold">Product</th>
                  <th scope="col" className="py-4 pr-6 font-bold">What it does</th>
                  <th scope="col" className="py-4 pr-6 font-bold">Free plan</th>
                  <th scope="col" className="py-4 font-bold">Paid from</th>
                </tr>
              </thead>
              <tbody>
                {COMPARE.map((c) => {
                  const p = PRICING.find((x) => x.id === c.id);
                  if (!p) return null;
                  const hasFree = p.plans.some((pl) => pl.annual === "$0");
                  const paid = p.plans.find((pl) => pl.annual !== "$0");
                  return (
                    <tr key={c.id} className="border-b border-[var(--mk-line)] align-top">
                      <th scope="row" className="py-5 pr-6 mk-serif text-[1.35rem] font-normal whitespace-nowrap">
                        {p.name}
                      </th>
                      <td className="py-5 pr-6 text-[0.96rem] text-[var(--mk-ink-2)] max-w-md">{c.what}</td>
                      <td className="py-5 pr-6 text-[0.96rem]">{hasFree ? "Yes" : "No"}</td>
                      <td className="py-5 text-[0.96rem] whitespace-nowrap">{paid ? `${paid.annual}/mo yearly` : "Free"}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          {volume && (
            <p className="mt-6 text-[0.92rem] mk-muted mk-reveal">
              Running a school, sports or volume studio? {volume.name} plans start at {volume.plans[0]?.annual}/mo, billed yearly.{" "}
              <Link href="/signup" className="mk-link text-[var(--mk-ink)]">
                Create an account
              </Link>{" "}
              to see them in Settings.
            </p>
          )}
        </div>
      </section>

      <section className="mk-section" aria-labelledby="addons-heading">
        <div className="mk-container">
          <div className="max-w-2xl mk-reveal">
            <p className="mk-eyebrow">Add-ons</p>
            <h2 id="addons-heading" className="mk-h2 mt-4">
              Extras on top of any plan.
            </h2>
          </div>
          <div className="mt-10 grid gap-4 md:grid-cols-3">
            {ADD_ONS.map((addon) => (
              <div key={addon.id} className="mk-card p-7 flex flex-col mk-reveal">
                <p className="font-bold">{addon.name}</p>
                <p className="mt-3">
                  <span className="mk-serif text-4xl">{addon.price}</span>
                  <span className="mk-muted"> {addon.unit}</span>
                </p>
                <p className="mt-3 text-[0.95rem] leading-relaxed mk-muted flex-1">{addon.blurb}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section className="mk-section pt-0" aria-labelledby="pfaq-heading">
        <div className="mk-container grid gap-10 lg:grid-cols-[1fr_2fr]">
          <div className="mk-reveal">
            <p className="mk-eyebrow">Billing questions</p>
            <h2 id="pfaq-heading" className="mk-h2 mt-4">
              The fine print, in plain words.
            </h2>
          </div>
          <div className="border-t border-[var(--mk-line)]">
            {PRICING_FAQ.map((f) => (
              <details key={f.q} className="mk-faq border-b border-[var(--mk-line)]">
                <summary className="mk-focus flex items-center justify-between gap-6 py-6">
                  <span className="mk-h3 !text-[1.3rem] md:!text-[1.45rem]">{f.q}</span>
                  <span className="mk-faq-icon shrink-0 h-9 w-9 rounded-full border border-[var(--mk-line)] grid place-items-center" aria-hidden="true">
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                      <path d="M12 5v14M5 12h14" />
                    </svg>
                  </span>
                </summary>
                <p className="pb-7 pr-12 leading-relaxed mk-muted max-w-2xl">{f.a}</p>
              </details>
            ))}
          </div>
        </div>
      </section>
    </PageShell>
  );
}
