// Money maths for payments, kept free of database and network code so every
// rule here is covered by plain unit tests (tests/unit-pay.test.ts).
// All amounts are whole cents.

export const TIP_PERCENTS = [10, 15, 20] as const;

/** A tip worked out from a percent of the amount being paid. */
export function tipFromPercent(baseCents: number, pct: number): number {
  if (!(baseCents > 0) || !(pct > 0)) return 0;
  return Math.round((baseCents * pct) / 100);
}

/**
 * Clean a tip a client typed: whole cents, never negative, and capped so a
 * slip of the finger cannot add a huge amount (at most the amount being paid,
 * or $100 for small payments).
 */
export function cleanTip(tipCents: unknown, baseCents: number): number {
  const t = Math.round(Number(tipCents) || 0);
  if (t <= 0) return 0;
  return Math.min(t, Math.max(baseCents, 10000));
}

/**
 * What is due at booking. A retainer (deposit) is due unless the client
 * chooses to pay in full; anything already paid comes off.
 */
export function bookingDueCents(opts: { totalCents: number; retainerCents: number; paidCents?: number; payFull?: boolean }): number {
  const total = Math.max(0, opts.totalCents);
  const paid = Math.max(0, opts.paidCents ?? 0);
  const target = opts.payFull ? total : Math.min(total, Math.max(0, opts.retainerCents));
  return Math.max(0, target - paid);
}

/** Split an amount due into the part a gift card covers and the part to charge. Tips are never paid by gift card. */
export function splitPayment(opts: { dueCents: number; tipCents?: number; giftBalanceCents?: number | null }): {
  giftCents: number;
  tipCents: number;
  chargeCents: number;
} {
  const due = Math.max(0, opts.dueCents);
  const tip = Math.max(0, opts.tipCents ?? 0);
  const gift = Math.min(due, Math.max(0, opts.giftBalanceCents ?? 0));
  return { giftCents: gift, tipCents: tip, chargeCents: due - gift + tip };
}

/** Check a refund request against what was paid and already refunded. */
export function checkRefund(opts: { paidCents: number; refundedCents: number; amountCents?: number | null }): { amountCents: number; full: boolean } | { error: string } {
  const left = Math.max(0, opts.paidCents - Math.max(0, opts.refundedCents));
  if (left <= 0) return { error: "This payment has already been refunded in full." };
  const asked = opts.amountCents == null || opts.amountCents === 0 ? left : Math.round(Number(opts.amountCents));
  if (!(asked > 0)) return { error: "Enter a refund amount above zero." };
  if (asked > left) return { error: `You can refund up to $${(left / 100).toFixed(2)} on this payment.` };
  return { amountCents: asked, full: asked === left };
}

/**
 * Proration when a subscriber changes plan part way through a period.
 * Same cycle: credit for unused time on the old price, charge for the same
 * remaining time on the new price. Changed cycle (monthly <-> yearly): credit
 * for unused time, then the full new price starts a new period.
 */
export function prorate(opts: { currentPriceCents: number; newPriceCents: number; periodStartMs: number; periodEndMs: number; nowMs: number; cycleChanged?: boolean }): {
  fraction: number;
  creditCents: number;
  dueCents: number;
  netCents: number;
} {
  const span = Math.max(1, opts.periodEndMs - opts.periodStartMs);
  const fraction = Math.max(0, Math.min(1, (opts.periodEndMs - opts.nowMs) / span));
  const creditCents = Math.round(opts.currentPriceCents * fraction);
  const dueCents = opts.cycleChanged ? opts.newPriceCents : Math.round(opts.newPriceCents * fraction);
  return { fraction, creditCents, dueCents, netCents: dueCents - creditCents };
}

/**
 * Minimum order: compares the goods total after any coupon (before shipping,
 * tax and gift cards) with the store's minimum. Returns how much is missing.
 */
export function minimumOrderShortfall(goodsAfterDiscountCents: number, minOrderCents: number): number {
  if (!(minOrderCents > 0)) return 0;
  return Math.max(0, minOrderCents - Math.max(0, goodsAfterDiscountCents));
}

/**
 * Print credits only pay for printed products. The coupon discount is shared
 * across the cart in proportion, so the credit can cover the print share of
 * the discounted goods and nothing else (no digital items, shipping or tax).
 */
export function printCreditLimitCents(opts: { lines: { qty: number; unitCents: number; isDigital: boolean }[]; discountCents: number }): number {
  const subtotal = opts.lines.reduce((s, l) => s + l.qty * l.unitCents, 0);
  const prints = opts.lines.filter((l) => !l.isDigital).reduce((s, l) => s + l.qty * l.unitCents, 0);
  if (subtotal <= 0 || prints <= 0) return 0;
  const printDiscount = Math.round((Math.max(0, opts.discountCents) * prints) / subtotal);
  return Math.max(0, prints - printDiscount);
}

/**
 * Re-total an order after the photographer edits its items. The coupon
 * discount and the tax keep the same share of the goods as on the original
 * order; shipping and the gift card amount stay as they were (the gift card
 * can never cover more than the new total).
 */
export function retotalOrder(opts: {
  oldSubtotalCents: number;
  oldDiscountCents: number;
  oldTaxCents: number;
  shippingCents: number;
  giftCardCents: number;
  newSubtotalCents: number;
}): { subtotalCents: number; discountCents: number; taxCents: number; giftCardCents: number; totalCents: number } {
  const sub = Math.max(0, opts.newSubtotalCents);
  const ratio = opts.oldSubtotalCents > 0 ? sub / opts.oldSubtotalCents : 0;
  const discount = Math.min(sub, Math.round(opts.oldDiscountCents * ratio));
  const tax = Math.round(opts.oldTaxCents * ratio);
  const preGift = sub - discount + opts.shippingCents + tax;
  const gift = Math.min(opts.giftCardCents, preGift);
  return { subtotalCents: sub, discountCents: discount, taxCents: tax, giftCardCents: gift, totalCents: preGift - gift };
}

/** A gift card or print credit that can still be used today. */
export function creditUsable(card: { active: boolean; balanceCents: number; expiresAt?: Date | null }, now = new Date()): string {
  if (!card.active) return "This code is no longer active";
  if (card.expiresAt && card.expiresAt.getTime() < now.getTime()) return "This code has expired";
  if (card.balanceCents <= 0) return "This code has no balance left";
  return "";
}

/** Bookings marked paid before payments were tracked in cents. */
export function legacyPaid(b: { paidCents: number; paymentStatus: string; totalCents: number; retainerCents: number }): number {
  if (b.paidCents > 0) return 0;
  if (b.paymentStatus === "PAID") return b.totalCents;
  if (b.paymentStatus === "RETAINER_PAID") return b.retainerCents;
  return 0;
}
