// M50: client-chosen quantities on quotes. Pure helpers on top of the quote
// item model in studio.ts. The photographer marks an item "client can change
// the quantity" with a min and max; the client's choice is stored on
// Quote.quantities as { itemIndex: qty } and carried onto the invoice.

import { calcTotals, parseQuoteItems, selectedQuoteItems, type QuoteItem, type Totals } from "./studio";

export const QTY_HARD_MAX = 999;

export interface QtyRule {
  qtyAdjustable: boolean;
  minQty: number;
  maxQty: number;
}

export type QuoteItemWithQty = QuoteItem & QtyRule;

function intIn(v: unknown, lo: number, hi: number, fallback: number): number {
  const n = Math.round(Number(v));
  if (!Number.isFinite(n)) return fallback;
  return Math.min(hi, Math.max(lo, n));
}

function ruleFrom(raw: Record<string, unknown>): QtyRule {
  const qtyAdjustable = raw.qtyAdjustable === true;
  const minQty = intIn(raw.minQty, 1, QTY_HARD_MAX, 1);
  const maxQty = Math.max(minQty, intIn(raw.maxQty, 1, QTY_HARD_MAX, Math.max(minQty, 10)));
  return { qtyAdjustable, minQty, maxQty };
}

function rawArray(json: string): Record<string, unknown>[] {
  try {
    const v = JSON.parse(json || "[]");
    return Array.isArray(v) ? v.map((x) => (x && typeof x === "object" ? (x as Record<string, unknown>) : {})) : [];
  } catch {
    return [];
  }
}

/** Quote items with their quantity rules (index aligned with parseQuoteItems). */
export function parseQuoteItemsWithQty(json: string): QuoteItemWithQty[] {
  const raws = rawArray(json);
  return parseQuoteItems(json).map((it, i) => {
    const rule = ruleFrom(raws[i] ?? {});
    // The default quantity always sits inside the allowed range.
    const qty = rule.qtyAdjustable ? Math.min(rule.maxQty, Math.max(rule.minQty, Math.round(it.qty) || rule.minQty)) : it.qty;
    return { ...it, ...rule, qty };
  });
}

/** Clean items sent by the quote editor, keeping the quantity rules. Returns the JSON to store. */
export function normalizeQuoteItemsJson(items: unknown): string {
  const list = Array.isArray(items) ? items : [];
  const raw = JSON.stringify(list);
  return JSON.stringify(
    parseQuoteItemsWithQty(raw).map((it) =>
      it.qtyAdjustable ? it : { description: it.description, qty: it.qty, unitCents: it.unitCents, kind: it.kind, group: it.group, preselected: it.preselected }
    )
  );
}

export function parseQuantities(json: string | null | undefined): Record<number, number> {
  try {
    const v = JSON.parse(json || "{}");
    if (!v || typeof v !== "object" || Array.isArray(v)) return {};
    const out: Record<number, number> = {};
    for (const [k, n] of Object.entries(v)) {
      const i = Number(k);
      const q = Math.round(Number(n));
      if (Number.isInteger(i) && i >= 0 && Number.isFinite(q)) out[i] = q;
    }
    return out;
  } catch {
    return {};
  }
}

/**
 * Validate a client's quantities. Only adjustable items are read; anything
 * else is ignored. Out-of-range values are an error (the client UI never
 * sends them, so this only catches tampering or stale pages).
 */
export function validateQuoteQuantities(
  items: QuoteItemWithQty[],
  raw: unknown
): { ok: true; quantities: Record<number, number> } | { ok: false; error: string } {
  const src = raw && typeof raw === "object" && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
  const quantities: Record<number, number> = {};
  for (let i = 0; i < items.length; i++) {
    const it = items[i];
    if (!it.qtyAdjustable) continue;
    const given = src[String(i)];
    if (given === undefined || given === null || given === "") {
      quantities[i] = it.qty;
      continue;
    }
    const q = Number(given);
    if (!Number.isInteger(q)) return { ok: false, error: `Choose a whole number for ${it.description}.` };
    if (q < it.minQty || q > it.maxQty) {
      return { ok: false, error: `${it.description}: choose between ${it.minQty} and ${it.maxQty}.` };
    }
    quantities[i] = q;
  }
  return { ok: true, quantities };
}

/** The items with the client's quantities applied (non-adjustable items unchanged). */
export function applyQuantities<T extends QuoteItemWithQty>(items: T[], quantities: Record<number, number>): T[] {
  return items.map((it, i) => {
    if (!it.qtyAdjustable) return it;
    const q = quantities[i];
    if (q === undefined) return it;
    return { ...it, qty: Math.min(it.maxQty, Math.max(it.minQty, q)) };
  });
}

/** Items JSON with chosen quantities baked in, for converting into an invoice. */
export function itemsJsonWithQuantities(itemsJson: string, quantitiesJson: string | null | undefined): string {
  const q = parseQuantities(quantitiesJson);
  if (Object.keys(q).length === 0) return itemsJson;
  return JSON.stringify(applyQuantities(parseQuoteItemsWithQty(itemsJson), q));
}

/** Totals for a quote given the client's selection and quantities. */
export function quoteTotals(
  itemsJson: string,
  selection: number[] | null,
  quantities: Record<number, number>,
  taxRate: number,
  discountType: string,
  discountValue: number
): Totals {
  const items = applyQuantities(parseQuoteItemsWithQty(itemsJson), quantities);
  return calcTotals(selectedQuoteItems(items, selection), taxRate, discountType, discountValue);
}

export function parseSelection(json: string | null | undefined): number[] | null {
  if (!json) return null;
  try {
    const v = JSON.parse(json);
    return Array.isArray(v) ? v.map(Number).filter((n) => Number.isInteger(n)) : null;
  } catch {
    return null;
  }
}
