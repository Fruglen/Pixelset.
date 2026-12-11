import Link from "next/link";
import { PUBLIC_PLANS } from "@/lib/pricing";
import { PageShell } from "@/components/marketing/page-shell";
import { Pricing3D } from "@/components/marketing/landing/pricing-3d";
import { Arrow, Lines } from "@/components/marketing/ui";

export const metadata = {
  title: "Pricing, Pixora",
  description: "One plan, $10 a month, with galleries, your website, bookings and your store included.",
};

const PRICING_FAQ = [
  {
    q: "Can I start free and upgrade later?",
    a: "Yes. Every new account starts free. When you choose Pixora, your galleries, site and documents stay exactly as they are.",
  },
  {
    q: "What happens if I cancel?",
    a: "Your plan stays active until the end of the month you paid for, then the account moves back to the free start.",
  },
];

// Public pricing page: the capped free start and the one paid plan.
export default function PricingPage() {
  return (
    <PageShell>
      <section className="relative overflow-hidden pb-16 pt-16 md:pb-24 md:pt-28">
        <div className="mk-mesh opacity-50" aria-hidden="true" />
        <div className="relative mk-container">
          <div className="mx-auto max-w-4xl text-center" data-hero-fade>
            <p className="mk-eyebrow mk-reveal">Pricing</p>
            <Lines as="h1" className="mk-mega mt-6" lines={["One plan.", <span key="e" className="mk-grad-text">Everything included.</span>]} />
            <p className="mk-lead mk-reveal mk-d2 mx-auto mt-8 max-w-xl">
              Galleries, your website, bookings and your store, for $10 a month with 200 GB of storage. Start free and upgrade
              when you are ready.
            </p>
          </div>

          <div className="mx-auto mt-16 grid max-w-5xl gap-5 md:grid-cols-2">
            {PUBLIC_PLANS.map((plan) => (
              <section
                key={plan.id}
                aria-labelledby={`plan-${plan.id}`}
                className={`mk-reveal relative flex flex-col p-7 sm:p-10 ${
                  plan.highlight ? "mk-grad-border mk-d2 shadow-[var(--mk-shadow-3)]" : "mk-card mk-d1"
                }`}
              >
                <div className="flex items-center justify-between">
                  <h2 id={`plan-${plan.id}`} className="text-[1.1rem] font-semibold tracking-[-0.02em]">
                    {plan.name}
                  </h2>
                  {plan.highlight && (
                    <span className="rounded-full bg-[var(--mk-ink)] px-3 py-1 text-[.72rem] font-semibold uppercase tracking-[.08em] text-white">
                      Most popular
                    </span>
                  )}
                </div>
                <p className="mt-6 flex items-baseline gap-2">
                  <span className={`text-[4.2rem] font-bold leading-none tracking-[-0.055em] ${plan.highlight ? "mk-grad-text" : ""}`}>{plan.price}</span>
                  <span className="mk-muted"> {plan.per}</span>
                </p>
                <p className="mt-3 text-[0.95rem] mk-muted">{plan.blurb}</p>
                <ul className="mt-8 flex-1 space-y-3 border-t border-[var(--mk-line)] pt-7 text-[0.97rem] text-[var(--mk-ink-2)]">
                  {plan.features.map((f) => (
                    <li key={f} className="flex gap-2.5">
                      <span aria-hidden="true" className="text-[var(--mk-accent-deep)]">
                        ✓
                      </span>
                      <span>{f}</span>
                    </li>
                  ))}
                </ul>
                <Link href="/signup" className={`mk-btn mt-10 justify-center ${plan.highlight ? "mk-btn-dark" : "mk-btn-ghost"}`}>
                  {plan.cta} <Arrow />
                </Link>
              </section>
            ))}
          </div>

          <p className="text-center text-[0.85rem] mk-muted mt-8">
            All prices in US dollars. Cancel any time; your plan stays active until the end of the month you paid for.
          </p>
        </div>
      </section>

      <section className="mk-section bg-[var(--mk-paper-2)]" aria-labelledby="storage-heading">
        <div className="mk-container">
          <div className="max-w-2xl">
            <p className="mk-eyebrow mk-reveal">Storage</p>
            <Lines id="storage-heading" className="mk-h2 mt-4" lines={["Room for a busy season.", <span key="s" className="mk-ink-60">$12 a month per extra TB.</span>]} />
          </div>
          <div className="mt-12" data-rise>
            <Pricing3D />
          </div>
        </div>
      </section>

      <section className="mk-section" aria-labelledby="pfaq-heading">
        <div className="mk-container grid gap-10 lg:grid-cols-[1fr_2fr]">
          <div className="mk-reveal">
            <p className="mk-eyebrow">Billing questions</p>
            <Lines id="pfaq-heading" className="mk-h2 mt-4" lines={["The fine print,", "in plain words."]} />
          </div>
          <div className="border-t border-[var(--mk-line)]">
            {PRICING_FAQ.map((f) => (
              <details key={f.q} className="mk-faq border-b border-[var(--mk-line)]">
                <summary className="mk-focus flex items-center justify-between gap-6 py-6 min-h-[44px]">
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
