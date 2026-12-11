"use client";

import Link from "next/link";
import { useState } from "react";
import type { ProductPricing } from "@/lib/pricing";

/** Product tabs + yearly/monthly toggle over the shared PRICING data. */
export function PricingTable({ products }: { products: ProductPricing[] }) {
  const [productId, setProductId] = useState(products[0]?.id ?? "");
  const [yearly, setYearly] = useState(true);
  const product = products.find((p) => p.id === productId) ?? products[0];
  if (!product) return null;

  const cols =
    product.plans.length >= 5 ? "lg:grid-cols-5" : product.plans.length === 4 ? "lg:grid-cols-4" : "lg:grid-cols-3";

  return (
    <div>
      <div className="flex flex-col items-center gap-5">
        <div role="tablist" aria-label="Product" className="flex flex-wrap justify-center gap-1 rounded-full bg-[var(--mk-paper-2)] p-1">
          {products.map((p) => (
            <button
              key={p.id}
              role="tab"
              type="button"
              aria-selected={p.id === product.id}
              aria-controls="pricing-panel"
              onClick={() => setProductId(p.id)}
              className={`mk-focus rounded-full px-4 sm:px-5 min-h-[40px] text-[0.9rem] font-bold transition-colors ${
                p.id === product.id ? "bg-white text-[var(--mk-ink)] shadow-sm" : "text-[var(--mk-muted)] hover:text-[var(--mk-ink)]"
              }`}
            >
              {p.name}
            </button>
          ))}
        </div>
        <label className="inline-flex items-center gap-3 text-[0.9rem] font-semibold cursor-pointer select-none">
          <span className={yearly ? "mk-muted" : ""}>Monthly</span>
          <button
            type="button"
            role="switch"
            aria-checked={yearly}
            aria-label="Bill yearly"
            onClick={() => setYearly((v) => !v)}
            className={`mk-focus relative h-7 w-12 rounded-full transition-colors ${yearly ? "bg-[var(--mk-ink)]" : "bg-[#cfc6b8]"}`}
          >
            <span className={`absolute top-1 h-5 w-5 rounded-full bg-white transition-all ${yearly ? "left-6" : "left-1"}`} />
          </button>
          <span className={yearly ? "" : "mk-muted"}>Yearly</span>
          <span className="rounded-full bg-[#e9dfcf] px-2.5 py-0.5 text-[0.75rem] text-[var(--mk-accent-deep)]">Save up to 25%</span>
        </label>
      </div>

      <div id="pricing-panel" role="tabpanel" className="mt-10">
        <p className="text-center mk-muted">{product.tagline}</p>
        <div className={`mt-8 grid gap-4 sm:grid-cols-2 ${cols}`}>
          {product.plans.map((plan) => {
            const price = yearly ? plan.annual : plan.monthly;
            const free = plan.annual === "$0";
            return (
              <div
                key={plan.name}
                className={`relative rounded-[20px] p-6 flex flex-col ${
                  plan.highlight ? "bg-[var(--mk-ink)] text-white" : "bg-white border border-[var(--mk-line)]"
                }`}
              >
                <div className="flex items-center justify-between gap-2 min-h-[24px]">
                  <p className="font-bold">{plan.name}</p>
                  {plan.highlight && <span className="mk-eyebrow !text-[#c8b493] !tracking-[0.16em]">Popular</span>}
                </div>
                <p className="mt-4">
                  <span className="mk-serif text-5xl">{price}</span>
                  <span className={plan.highlight ? "text-white/60" : "mk-muted"}> /mo</span>
                </p>
                <p className={`text-[0.8rem] mt-1 min-h-[1.25rem] ${plan.highlight ? "text-white/60" : "mk-muted"}`}>
                  {free ? "Free forever" : plan.annual === plan.monthly ? "Billed yearly" : yearly ? `Billed yearly · ${plan.monthly} monthly` : `Billed monthly · ${plan.annual} yearly`}
                </p>
                <ul className={`mt-6 space-y-2.5 text-[0.92rem] flex-1 ${plan.highlight ? "text-white/85" : "text-[var(--mk-ink-2)]"}`}>
                  {plan.features.map((f) => (
                    <li key={f} className="flex gap-2.5">
                      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke={plan.highlight ? "#c8b493" : "var(--mk-accent)"} strokeWidth="2" className="mt-[0.2em] shrink-0" aria-hidden="true">
                        <path d="M5 12.5l4.5 4.5L19 7.5" />
                      </svg>
                      <span>{f}</span>
                    </li>
                  ))}
                </ul>
                <Link
                  href="/signup"
                  className={`mk-btn mt-7 w-full ${plan.highlight ? "mk-btn-light" : free ? "mk-btn-ghost" : "mk-btn-dark"}`}
                >
                  {free ? "Start free" : `Choose ${plan.name}`}
                </Link>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
