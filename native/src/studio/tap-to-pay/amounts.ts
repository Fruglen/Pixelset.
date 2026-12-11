// Pure Tap to Pay amount rules, kept in step with the server
// (src/app/api/v1/terminal/payment-intent/route.ts and cleanTip in src/lib/pay-math.ts).
import { money } from "../../lib/format";

/** Card networks' minimum, as the server enforces it. */
export const MIN_CARD_CENTS = 50;

/** The server caps a tip at the larger of the amount due or $100. */
export function maxTipCents(dueCents: number): number {
  return Math.max(dueCents, 10000);
}

export type TipChoice = { key: string; label: string; cents: number };

/** No tip, then 10, 15 and 20 percent, rounded to the cent. */
export function tipChoices(dueCents: number): TipChoice[] {
  const due = Math.max(0, Math.round(dueCents));
  const pct = (p: number) => Math.min(Math.round((due * p) / 100), maxTipCents(due));
  return [
    { key: "none", label: "No tip", cents: 0 },
    { key: "10", label: `10% · ${money(pct(10))}`, cents: pct(10) },
    { key: "15", label: `15% · ${money(pct(15))}`, cents: pct(15) },
    { key: "20", label: `20% · ${money(pct(20))}`, cents: pct(20) },
  ];
}

/** Null when the charge can go ahead, otherwise what to tell the photographer. */
export function checkCharge(dueCents: number, tipCents = 0): string | null {
  if (!Number.isFinite(dueCents) || dueCents <= 0) return "Nothing is due on this, so there's nothing to charge.";
  if (!Number.isFinite(tipCents) || tipCents < 0) return "The tip can't be less than zero.";
  if (tipCents > maxTipCents(dueCents)) return `A tip can be up to ${money(maxTipCents(dueCents))}.`;
  if (dueCents + tipCents < MIN_CARD_CENTS) return `Card payments need to be at least ${money(MIN_CARD_CENTS)}.`;
  return null;
}

/**
 * The server answers with the amount it will charge. If it differs from what
 * the photographer confirmed (the balance changed meanwhile), stop and say so.
 */
export function amountChanged(confirmedCents: number, serverCents: number): boolean {
  return Math.round(confirmedCents) !== Math.round(serverCents);
}
