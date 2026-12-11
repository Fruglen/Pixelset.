// Shared by the studio settings page (client) and the Stripe checkout code.

/**
 * M83: Stripe methods a studio can switch off. Card (with Apple Pay and
 * Google Pay) always stays on. Bank debit only shows for $150 and over,
 * because it takes a few days to clear.
 */
export const OPTIONAL_PAY_METHODS = [
  { id: "link", label: "Link (saved cards)" },
  { id: "klarna", label: "Klarna (pay later)" },
  { id: "affirm", label: "Affirm (pay over time)" },
  { id: "afterpay_clearpay", label: "Afterpay" },
  { id: "us_bank_account", label: "Bank debit (ACH, $150 and over)" },
  { id: "cashapp", label: "Cash App Pay" },
  { id: "amazon_pay", label: "Amazon Pay" },
] as const;
export const BANK_DEBIT_MIN_CENTS = 15000;

/** Clean a stored or submitted off list down to known method ids. */
export function parsePayMethodsOff(raw: unknown): string[] {
  const list = Array.isArray(raw) ? raw : String(raw ?? "").split(",");
  const known = new Set<string>(OPTIONAL_PAY_METHODS.map((m) => m.id));
  return Array.from(new Set(list.map((x) => String(x).trim()).filter((x) => known.has(x))));
}

/** Methods to leave out of one Stripe Checkout, given the amount. */
export function excludedPayMethods(off: string[], totalCents: number): string[] {
  const out = new Set(off);
  if (totalCents < BANK_DEBIT_MIN_CENTS) out.add("us_bank_account");
  return Array.from(out);
}
