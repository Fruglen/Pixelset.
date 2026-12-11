import { cleanCurrency, fmtCurrency } from "./invoice-math";

// Complaint fix 5 (Dec 11 2026): plan prices shown in the photographer's own
// currency. Pixora bills in US dollars, so the converted amount is an estimate
// and always says so. Rates come from the European Central Bank's daily
// reference rates (frankfurter.app, free, no key) and are kept for 12 hours.
// If the rates cannot be read, the page shows US dollars only.

const RATE_URL = "https://api.frankfurter.app/latest?from=USD&to=CAD,EUR,GBP,AUD,NZD";
const TTL = 12 * 3600 * 1000;
let cache: { at: number; date: string; rates: Record<string, number> } | null = null;

export async function usdRates(fetcher: typeof fetch = fetch): Promise<{ date: string; rates: Record<string, number> } | null> {
  if (cache && Date.now() - cache.at < TTL) return cache;
  try {
    const res = await fetcher(RATE_URL, { signal: AbortSignal.timeout(3000), cache: "no-store" });
    if (!res.ok) return cache;
    const d = (await res.json()) as { date?: string; rates?: Record<string, number> };
    if (!d.rates || typeof d.rates !== "object") return cache;
    cache = { at: Date.now(), date: String(d.date || ""), rates: { ...d.rates, USD: 1 } };
    return cache;
  } catch {
    return cache;
  }
}

/** "About €9.30" for a USD amount, or null for USD or a missing rate. Pure, for tests. */
export function approxInCurrency(usdCents: number, currency: string, rates: Record<string, number> | null): string | null {
  const code = cleanCurrency(currency);
  if (code === "USD" || !rates) return null;
  const r = rates[code];
  if (!r || !Number.isFinite(r) || r <= 0) return null;
  return `about ${fmtCurrency(Math.round(usdCents * r), code)}`;
}

export function _resetFxCache() {
  cache = null;
}
