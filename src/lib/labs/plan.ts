import { labIdFrom, labInfo } from "./catalog";
import type { LabId, LabSheet, LabSheetItem, ShipTo } from "./types";

// Store build (labs builder), Dec 11: the pure decisions behind lab
// fulfilment, kept free of the database so they are unit tested:
//   - mixed orders: which items the lab gets, which the photographer makes
//   - order delay: when a held lab order goes out
//   - at cost orders: the photographer's own price (lab cost, no markup)
//   - the lab order sheet built from an order
//   - a free text shipping address split into lab address fields

// ---------------------------------------------------------------- mixed orders

export interface SplitItem {
  id: string;
  category: string;
  /** Product.selfFulfilled; null when the product was deleted since the order. */
  selfFulfilled: boolean | null;
  /** The lab of the product's price sheet ("" when unknown). */
  lab?: string;
}

/**
 * Split an order's items: digital items need no printing, self fulfilled
 * items are made by the photographer, lab items go to the lab, grouped by
 * lab so an order that mixes labs sends each lab only its own items. A
 * removed product counts as self fulfilled (nothing would tell the lab what to make).
 */
export function splitOrderItems<T extends SplitItem>(items: T[], defaultLab: string) {
  const digital = items.filter((i) => i.category === "DIGITAL");
  const physical = items.filter((i) => i.category !== "DIGITAL");
  const self = physical.filter((i) => i.selfFulfilled !== false);
  const lab = physical.filter((i) => i.selfFulfilled === false);
  const byLab = new Map<LabId, T[]>();
  for (const i of lab) {
    const id = labIdFrom(i.lab || defaultLab);
    byLab.set(id, [...(byLab.get(id) ?? []), i]);
  }
  const fulfillment = physical.length === 0 ? "DIGITAL" : lab.length === 0 ? "SELF" : self.length === 0 ? "LAB" : "MIXED";
  return { digital, self, lab, byLab, fulfillment };
}

// ---------------------------------------------------------------- order delay

export const MAX_ORDER_DELAY_HOURS = 168;

/**
 * When a paid order's lab order may go to the lab: paid time + the store's
 * order delay. Null means "no delay, send now".
 */
export function holdUntilFor(paidAt: Date, delayHours: number): Date | null {
  const h = Math.min(MAX_ORDER_DELAY_HOURS, Math.max(0, Math.round(Number(delayHours) || 0)));
  if (h === 0) return null;
  return new Date(paidAt.getTime() + h * 3600_000);
}

/** Held lab orders whose time has come (the cron sweep sends these). */
export function isHoldDue(holdUntil: Date | null | undefined, now: Date): boolean {
  return !holdUntil || holdUntil.getTime() <= now.getTime();
}

/** Retry wait after a passing failure: 15, 30, 60, 120 minutes, then give up (null). */
export function retryDelayMinutes(attempt: number): number | null {
  if (attempt < 1 || attempt > 4) return null;
  return 15 * 2 ** (attempt - 1);
}

// ---------------------------------------------------------------- at cost

export interface AtCostPick {
  productName: string;
  variantName: string;
  category: string;
  labCostCents: number;
  qty: number;
}

/**
 * The photographer's own print order at lab cost: each line is priced at the
 * variant's lab cost, no markup, no commission, no processor fee. Lines with
 * no lab cost set are refused by name (the lab's price must be known).
 */
export function priceAtCost(picks: AtCostPick[]) {
  const missing = picks.filter((p) => !(p.labCostCents > 0)).map((p) => `${p.productName}${p.variantName ? `, ${p.variantName}` : ""}`);
  const lines = picks.map((p) => {
    const qty = Math.min(500, Math.max(1, Math.round(Number(p.qty) || 1)));
    return { ...p, qty, unitCents: Math.max(0, Math.round(p.labCostCents)), lineCents: Math.max(0, Math.round(p.labCostCents)) * qty };
  });
  const subtotalCents = lines.reduce((s, l) => s + l.lineCents, 0);
  return { lines, subtotalCents, commissionCents: 0, feeCents: 0, markupCents: 0, chargedCents: 0, missing };
}

// ---------------------------------------------------------------- addresses

const US_LAST = /^(.+?)[,\s]+([A-Za-z]{2})[\s,]+(\d{5}(?:-\d{4})?)$/;
const CA_LAST = /^(.+?)[,\s]+([A-Za-z]{2})[\s,]+([A-Za-z]\d[A-Za-z]\s?\d[A-Za-z]\d)$/;
const UK_POST = /([A-Za-z]{1,2}\d[A-Za-z\d]?\s*\d[A-Za-z]{2})$/;

export function emptyShipTo(): ShipTo {
  return { name: "", line1: "", line2: "", city: "", state: "", zip: "", country: "", email: "", phone: "" };
}

/**
 * Split the free text shipping address a client typed at checkout into the
 * fields labs need. Best effort: US ("Austin, TX 78701"), Canada
 * ("Toronto ON M5V 2T6") and UK postcodes. Anything it can't read stays
 * empty, and the photographer fills it in on the order before it is sent.
 */
export function parseAddress(text: string, hint: { name?: string; email?: string; country?: string; region?: string } = {}): ShipTo {
  const out = emptyShipTo();
  out.name = (hint.name ?? "").trim();
  out.email = (hint.email ?? "").trim();
  let lines = text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  if (lines.length === 1 && lines[0].includes(",")) {
    // "901 West Ave, Austin, TX 78701": first part street, rest the city line
    const parts = lines[0].split(",").map((p) => p.trim()).filter(Boolean);
    lines = parts.length >= 3 ? [parts[0], ...(parts.length > 3 ? [parts.slice(1, -2).join(", ")] : []), parts.slice(-2).join(", ")] : parts;
  }
  // a trailing country line ("USA", "Canada", "United Kingdom")
  const countryWords: Record<string, string> = { usa: "US", us: "US", "united states": "US", canada: "CA", uk: "GB", "united kingdom": "GB", england: "GB" };
  const tail = lines[lines.length - 1]?.toLowerCase().replace(/\./g, "");
  if (tail && countryWords[tail]) {
    out.country = countryWords[tail];
    lines = lines.slice(0, -1);
  }
  const last = lines[lines.length - 1] ?? "";
  const us = last.match(US_LAST);
  const ca = last.match(CA_LAST);
  const uk = last.match(UK_POST);
  let street = lines;
  if (us) {
    out.city = us[1].replace(/,$/, "").trim();
    out.state = us[2].toUpperCase();
    out.zip = us[3];
    out.country ||= "US";
    street = lines.slice(0, -1);
  } else if (ca) {
    out.city = ca[1].replace(/,$/, "").trim();
    out.state = ca[2].toUpperCase();
    out.zip = ca[3].toUpperCase().replace(/^(...)(...)$/, "$1 $2");
    out.country ||= "CA";
    street = lines.slice(0, -1);
  } else if (uk && lines.length >= 2) {
    out.zip = uk[1].toUpperCase();
    const before = last.slice(0, last.length - uk[1].length).replace(/[,\s]+$/, "").trim();
    out.country ||= "GB";
    if (before) {
      out.city = before;
      street = lines.slice(0, -1);
    } else {
      out.city = lines[lines.length - 2] ?? "";
      street = lines.slice(0, -2);
    }
  }
  // If the first line is the recipient's name, keep it as the name.
  if (street.length >= 2 && !/\d/.test(street[0]) && (!out.name || street[0].toLowerCase() === out.name.toLowerCase())) {
    out.name = out.name || street[0];
    street = street.slice(1);
  }
  out.line1 = street[0] ?? "";
  out.line2 = street.slice(1).join(", ");
  if (!out.country && hint.country) out.country = hint.country.toUpperCase();
  if (!out.state && hint.region) out.state = hint.region.toUpperCase();
  return out;
}

/** The fields a lab needs before it can ship; empty list when complete. */
export function missingAddressFields(a: ShipTo): string[] {
  const need: [keyof ShipTo, string][] = [
    ["name", "name"],
    ["line1", "street"],
    ["city", "city"],
    ["zip", "postal code"],
    ["country", "country"],
  ];
  const out = need.filter(([k]) => !String(a[k] ?? "").trim()).map(([, label]) => label);
  if ((a.country === "US" || a.country === "CA") && !a.state.trim()) out.push("state or province");
  return out;
}

export function addressText(a: ShipTo): string {
  return [a.name, a.line1, a.line2, [a.city, [a.state, a.zip].filter(Boolean).join(" ")].filter(Boolean).join(", "), a.country]
    .map((s) => s.trim())
    .filter(Boolean)
    .join("\n");
}

// ---------------------------------------------------------------- order sheet

export interface SheetOrder {
  number: string;
  createdAt: Date;
  customerName: string;
  customerEmail: string;
  shippingAddress: string;
  shippingCountry?: string;
  shippingRegion?: string;
  atCost?: boolean;
}

export interface SheetItem {
  id: string;
  productName: string;
  variantName: string;
  category: string;
  frameName: string;
  qty: number;
  photoName: string;
  renderUrl: string;
  colorCorrect: boolean;
  labSku: string;
}

export function buildLabSheet(input: {
  lab: LabId;
  order: SheetOrder;
  items: SheetItem[];
  studioName: string;
  studioEmail: string;
  whiteLabel: boolean;
  reprint?: boolean;
  shipTo?: ShipTo;
}): LabSheet {
  const { order } = input;
  const shipTo =
    input.shipTo ??
    parseAddress(order.shippingAddress, {
      name: order.customerName,
      email: order.customerEmail,
      country: order.shippingCountry,
      region: order.shippingRegion,
    });
  const items: LabSheetItem[] = input.items.map((i) => ({
    itemId: i.id,
    product: i.productName,
    category: i.category,
    size: i.variantName,
    frame: i.frameName || "",
    quantity: Math.max(1, i.qty),
    sku: (i.labSku || "").trim(),
    colorCorrect: Boolean(i.colorCorrect),
    filename: i.photoName,
    source: i.renderUrl ? "render" : "photo",
  }));
  return {
    version: 2,
    lab: input.lab,
    labName: labInfo(input.lab).name,
    orderNumber: order.number,
    reprint: Boolean(input.reprint),
    atCost: Boolean(order.atCost),
    placedAt: order.createdAt.toISOString(),
    customer: { name: order.customerName, email: order.customerEmail },
    shipTo,
    shipToText: order.shippingAddress,
    studioName: input.studioName,
    studioEmail: input.studioEmail,
    whiteLabel: input.whiteLabel,
    note: "",
    items,
  };
}

/** Read a stored LabOrder.payload. Old (pre lab connections) payloads read as null. */
export function readLabSheet(payload: string): LabSheet | null {
  try {
    const v = JSON.parse(payload);
    if (v && v.version === 2 && Array.isArray(v.items) && v.shipTo) return v as LabSheet;
  } catch {
    // not JSON
  }
  return null;
}

/** Normalise a size word for matching against a lab's option ids: "8×10 in" -> "8x10in". */
export function sizeKey(s: string): string {
  return s.toLowerCase().replace(/[×*]/g, "x").replace(/\s+/g, "").replace(/["”'']/g, "").replace(/inches|inch|in$/g, "");
}
