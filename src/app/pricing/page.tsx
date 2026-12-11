import Link from "next/link";
import { PUBLIC_PLANS } from "@/lib/pricing";
import { PIXORA_WORDMARK } from "@/lib/brand-assets";

export const metadata = {
  title: "Pricing, Pixora",
  description: "One plan, $10 a month, with galleries, your website, bookings and your store included.",
};

// Public pricing page: the capped free start and the one paid plan.
export default function PricingPage() {
  return (
    <div className="min-h-screen bg-white text-ink">
      <header className="border-b border-neutral-200">
        <div className="max-w-6xl mx-auto px-6 h-16 flex items-center justify-between">
          <Link href="/" aria-label="Pixora home">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={PIXORA_WORDMARK} alt="Pixora" className="h-8 w-auto" />
          </Link>
          <nav className="flex items-center gap-5 text-sm">
            <span className="text-neutral-900 font-medium">Pricing</span>
            <Link href="/login" className="text-neutral-500 hover:text-neutral-900">
              Log in
            </Link>
            <Link href="/signup" className="btn-primary !py-1.5">
              Get started free
            </Link>
          </nav>
        </div>
      </header>

      <div className="max-w-4xl mx-auto px-4 sm:px-6 py-12 sm:py-16">
        <div className="text-center max-w-2xl mx-auto">
          <h1 className="font-display text-3xl sm:text-4xl mb-3">One plan. Everything included.</h1>
          <p className="text-neutral-600">
            Galleries, your website, bookings and your store, for $10 a month. Start free and upgrade when you are
            ready.
          </p>
        </div>

        <div className="mt-10 grid gap-4 md:grid-cols-2">
          {PUBLIC_PLANS.map((plan) => (
            <section
              key={plan.id}
              aria-labelledby={`plan-${plan.id}`}
              className={`rounded-2xl border p-6 flex flex-col ${
                plan.highlight ? "border-neutral-900 shadow-lg" : "border-neutral-200"
              }`}
            >
              <h2 id={`plan-${plan.id}`} className="text-base font-semibold">
                {plan.name}
              </h2>
              <p className="mt-2">
                <span className="font-display text-4xl">{plan.price}</span>
                <span className="text-neutral-600"> {plan.per}</span>
              </p>
              <p className="text-sm text-neutral-600 mt-2">{plan.blurb}</p>
              <ul className="mt-5 space-y-2 text-sm text-neutral-700 flex-1">
                {plan.features.map((f) => (
                  <li key={f} className="flex gap-2">
                    <span aria-hidden="true" className="text-neutral-900">
                      ✓
                    </span>
                    <span>{f}</span>
                  </li>
                ))}
              </ul>
              <Link
                href="/signup"
                className={`mt-6 text-center rounded-lg py-3 font-medium ${
                  plan.highlight ? "bg-neutral-900 text-white hover:bg-neutral-700" : "border border-neutral-300 hover:bg-neutral-50"
                }`}
              >
                {plan.cta}
              </Link>
            </section>
          ))}
        </div>

        <p className="text-center text-sm text-neutral-600 mt-10">
          All prices in US dollars. Cancel any time; your plan stays active until the end of the month you paid for.
        </p>
      </div>
    </div>
  );
}
