import Link from "next/link";
import { PUBLIC_PLANS } from "@/lib/pricing";
import { PageShell } from "@/components/marketing/page-shell";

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
      <section className="pt-12 md:pt-20 pb-16 md:pb-24">
        <div className="mk-container">
          <div className="text-center max-w-2xl mx-auto">
            <p className="mk-eyebrow mk-rise">Pricing</p>
            <h1 className="mk-display mt-5 mk-rise-2">One plan. Everything included.</h1>
            <p className="mk-lead mt-6 mk-rise-3">
              Galleries, your website, bookings and your store, for $10 a month. Start free and upgrade when you are
              ready.
            </p>
          </div>

          <div className="mt-12 grid gap-4 md:grid-cols-2 max-w-4xl mx-auto mk-rise-4">
            {PUBLIC_PLANS.map((plan) => (
              <section
                key={plan.id}
                aria-labelledby={`plan-${plan.id}`}
                className={`mk-card p-6 sm:p-8 flex flex-col ${plan.highlight ? "!border-[var(--mk-ink)] shadow-lg" : ""}`}
              >
                <h2 id={`plan-${plan.id}`} className="font-bold">
                  {plan.name}
                </h2>
                <p className="mt-3">
                  <span className="mk-serif text-5xl">{plan.price}</span>
                  <span className="mk-muted"> {plan.per}</span>
                </p>
                <p className="mt-3 text-[0.95rem] mk-muted">{plan.blurb}</p>
                <ul className="mt-6 space-y-2.5 text-[0.95rem] text-[var(--mk-ink-2)] flex-1">
                  {plan.features.map((f) => (
                    <li key={f} className="flex gap-2.5">
                      <span aria-hidden="true" className="text-[var(--mk-accent-deep)]">
                        ✓
                      </span>
                      <span>{f}</span>
                    </li>
                  ))}
                </ul>
                <Link href="/signup" className={`mk-btn mt-8 ${plan.highlight ? "mk-btn-dark" : "mk-btn-ghost"}`}>
                  {plan.cta}
                </Link>
              </section>
            ))}
          </div>

          <p className="text-center text-[0.85rem] mk-muted mt-8">
            All prices in US dollars. Cancel any time; your plan stays active until the end of the month you paid for.
          </p>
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
