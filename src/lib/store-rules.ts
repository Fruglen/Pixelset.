// Store build 2026-12-11: coupon rules (S39, S40, S42), where the store ships
// (S46) and local pickup (S47). Pure functions, shared by checkout, the
// dashboard and tests.

// ---------------------------------------------------------------- coupons

export interface CouponRule {
  type: string; // PERCENT | FIXED | FREE_SHIPPING | FREE_PRODUCT
  value: number;
  minSpendCents: number;
  scope?: string; // ORDER | ITEMS
  productIds?: string; // csv
  categories?: string; // csv
  buyProductId?: string;
  buyQty?: number;
  getProductId?: string;
}

export interface CouponLine {
  productId: string;
  productName: string;
  variantName?: string;
  category: string;
  qty: number;
  unitCents: number;
}

export interface CouponOutcome {
  discount: number;
  freeShipping: boolean;
  freeProductName: string;
  error: string;
  /** Lines the discount came from, for item-level coupons. */
  appliedTo: string[];
}

export function csv(v: string | null | undefined): string[] {
  return (v || "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
}

const money = (c: number) => `$${(c / 100).toFixed(2)}`;

/**
 * Work out what a coupon takes off a cart.
 *  - ORDER scope: percent or amount off everything.
 *  - ITEMS scope: percent or amount off only the chosen products or product types.
 *  - FREE_PRODUCT with a "buy" product: buy N of X, get one Y free (Y may be X).
 *  - FREE_PRODUCT without one: the cheapest item is free.
 * `names` maps product ids to names so messages can say what to add.
 */
export function couponOutcome(lines: CouponLine[], c: CouponRule, names: Record<string, string> = {}): CouponOutcome {
  const out: CouponOutcome = { discount: 0, freeShipping: false, freeProductName: "", error: "", appliedTo: [] };
  const subtotal = lines.reduce((s, l) => s + l.qty * l.unitCents, 0);
  if (subtotal < c.minSpendCents) {
    out.error = `Coupon requires a minimum spend of ${money(c.minSpendCents)}`;
    return out;
  }
  const ids = csv(c.productIds);
  const cats = csv(c.categories);
  const scoped = c.scope === "ITEMS" && (ids.length > 0 || cats.length > 0);
  const eligible = scoped ? lines.filter((l) => ids.includes(l.productId) || cats.includes(l.category)) : lines;
  const eligibleSubtotal = eligible.reduce((s, l) => s + l.qty * l.unitCents, 0);
  const what = () => [...ids.map((id) => names[id]).filter(Boolean), ...cats.map((x) => x.toLowerCase())].slice(0, 3).join(", ") || "certain products";

  if (c.type === "PERCENT" || c.type === "FIXED") {
    if (scoped && eligible.length === 0) {
      out.error = `This coupon only works on ${what()}. Add one to your cart to use it.`;
      return out;
    }
    out.discount = c.type === "PERCENT" ? Math.round((eligibleSubtotal * c.value) / 100) : Math.min(c.value, eligibleSubtotal);
    if (scoped) out.appliedTo = eligible.map((l) => l.productName);
  } else if (c.type === "FREE_SHIPPING") {
    out.freeShipping = true;
  } else if (c.type === "FREE_PRODUCT") {
    const buy = c.buyProductId || "";
    const get = c.getProductId || "";
    const need = Math.max(1, c.buyQty || 1);
    if (buy) {
      const have = lines.filter((l) => l.productId === buy).reduce((s, l) => s + l.qty, 0);
      const same = !get || get === buy;
      const needed = same ? need + 1 : need;
      if (have < needed && (have < need || same)) {
        const more = needed - have;
        out.error = same
          ? `Add ${more} more ${names[buy] ?? "of the offer product"} to get one free (buy ${need}, get 1 free).`
          : `This coupon needs ${need} x ${names[buy] ?? "the offer product"} in your cart. Add ${need - have} more.`;
        return out;
      }
      const pool = lines.filter((l) => l.productId === (same ? buy : get) && l.unitCents > 0);
      if (pool.length === 0) {
        out.error = `Add ${names[get] ?? "the free product"} to your cart and it is free with this coupon.`;
        return out;
      }
      const free = [...pool].sort((a, b) => a.unitCents - b.unitCents)[0];
      out.discount = free.unitCents;
      out.freeProductName = `${free.productName}${free.variantName ? ` (${free.variantName})` : ""}`;
    } else {
      const pool = (scoped ? eligible : lines).filter((l) => l.unitCents > 0);
      const cheapest = [...pool].sort((a, b) => a.unitCents - b.unitCents)[0];
      if (!cheapest) {
        if (scoped) out.error = `Add ${what()} to your cart and it is free with this coupon.`;
        return out;
      }
      out.discount = cheapest.unitCents;
      out.freeProductName = `${cheapest.productName}${cheapest.variantName ? ` (${cheapest.variantName})` : ""}`;
    }
  }
  out.discount = Math.max(0, Math.min(out.discount, subtotal));
  return out;
}

/** Can this coupon be used right now, in this gallery? Returns "" when it can. */
export function couponAvailability(
  c: { active: boolean; startsAt?: Date | null; expiresAt?: Date | null; useLimit?: number | null; useCount: number; priceSheetIds?: string; perCollectionLimit?: number | null },
  ctx: { now?: Date; priceSheetId?: string | null; usesInCollection?: number } = {}
): string {
  const now = ctx.now ?? new Date();
  if (!c.active) return "This coupon is no longer active";
  if (c.startsAt && c.startsAt.getTime() > now.getTime()) return `This coupon starts on ${c.startsAt.toLocaleDateString("en-US", { month: "long", day: "numeric" })}`;
  if (c.expiresAt && c.expiresAt.getTime() < now.getTime()) return "This coupon has expired";
  if (c.useLimit != null && c.useLimit > 0 && c.useCount >= c.useLimit) return "This coupon has reached its use limit";
  const sheets = csv(c.priceSheetIds);
  if (sheets.length > 0 && (!ctx.priceSheetId || !sheets.includes(ctx.priceSheetId))) return "This coupon can't be used in this gallery";
  if (c.perCollectionLimit != null && c.perCollectionLimit > 0 && (ctx.usesInCollection ?? 0) >= c.perCollectionLimit) return "This coupon has been used as many times as it can be in this gallery";
  return "";
}

/** One plain sentence describing a coupon, for the dashboard list. */
export function describeCoupon(c: CouponRule & { priceSheetIds?: string; perCollectionLimit?: number | null; startsAt?: Date | null; expiresAt?: Date | null; useLimit?: number | null }, names: Record<string, string> = {}): string {
  const ids = csv(c.productIds);
  const cats = csv(c.categories);
  const on = c.scope === "ITEMS" && (ids.length || cats.length) ? ` on ${[...ids.map((i) => names[i] ?? "a product"), ...cats.map((x) => x.toLowerCase())].join(", ")}` : " the whole order";
  let head = "";
  if (c.type === "PERCENT") head = `${c.value}% off${on}`;
  else if (c.type === "FIXED") head = `${money(c.value)} off${on}`;
  else if (c.type === "FREE_SHIPPING") head = "Free shipping";
  else if (c.buyProductId) head = `Buy ${Math.max(1, c.buyQty || 1)} ${names[c.buyProductId] ?? "product"}, get 1 ${names[c.getProductId || c.buyProductId] ?? "product"} free`;
  else head = "Cheapest item free";
  const bits = [head];
  if (c.minSpendCents > 0) bits.push(`orders over ${money(c.minSpendCents)}`);
  if (csv(c.priceSheetIds).length) bits.push(`${csv(c.priceSheetIds).length} price sheet${csv(c.priceSheetIds).length === 1 ? "" : "s"} only`);
  if (c.perCollectionLimit) bits.push(`${c.perCollectionLimit} use${c.perCollectionLimit === 1 ? "" : "s"} per gallery`);
  if (c.useLimit) bits.push(`${c.useLimit} use${c.useLimit === 1 ? "" : "s"} in total`);
  return bits.join(" · ");
}

// ---------------------------------------------------------------- countries

// ISO 3166 codes and English names. Used for "countries you ship to" and the checkout country list.
const RAW =
  "US:United States|CA:Canada|GB:United Kingdom|AU:Australia|NZ:New Zealand|IE:Ireland|DE:Germany|FR:France|ES:Spain|IT:Italy|NL:Netherlands|BE:Belgium|PT:Portugal|AT:Austria|CH:Switzerland|SE:Sweden|NO:Norway|DK:Denmark|FI:Finland|IS:Iceland|LU:Luxembourg|PL:Poland|CZ:Czechia|SK:Slovakia|HU:Hungary|RO:Romania|BG:Bulgaria|GR:Greece|HR:Croatia|SI:Slovenia|EE:Estonia|LV:Latvia|LT:Lithuania|MT:Malta|CY:Cyprus|MX:Mexico|BR:Brazil|AR:Argentina|CL:Chile|CO:Colombia|PE:Peru|UY:Uruguay|EC:Ecuador|CR:Costa Rica|PA:Panama|DO:Dominican Republic|PR:Puerto Rico|JM:Jamaica|TT:Trinidad and Tobago|BS:Bahamas|BB:Barbados|GT:Guatemala|ZA:South Africa|NG:Nigeria|GH:Ghana|KE:Kenya|CM:Cameroon|UG:Uganda|TZ:Tanzania|RW:Rwanda|ET:Ethiopia|SN:Senegal|CI:Côte d'Ivoire|MA:Morocco|EG:Egypt|TN:Tunisia|DZ:Algeria|MU:Mauritius|NA:Namibia|BW:Botswana|ZM:Zambia|ZW:Zimbabwe|AE:United Arab Emirates|SA:Saudi Arabia|QA:Qatar|KW:Kuwait|BH:Bahrain|OM:Oman|IL:Israel|JO:Jordan|LB:Lebanon|TR:Türkiye|IN:India|PK:Pakistan|BD:Bangladesh|LK:Sri Lanka|NP:Nepal|SG:Singapore|MY:Malaysia|TH:Thailand|VN:Vietnam|PH:Philippines|ID:Indonesia|HK:Hong Kong|TW:Taiwan|JP:Japan|KR:South Korea|CN:China|UA:Ukraine|RS:Serbia|BA:Bosnia and Herzegovina|MK:North Macedonia|AL:Albania|ME:Montenegro|MD:Moldova|GE:Georgia|AM:Armenia|KZ:Kazakhstan|FJ:Fiji|PG:Papua New Guinea";

export const ALL_COUNTRIES: { code: string; name: string }[] = RAW.split("|").map((p) => {
  const [code, name] = p.split(":");
  return { code, name };
});

export function countryName(code: string): string {
  return ALL_COUNTRIES.find((c) => c.code === code.toUpperCase())?.name ?? code;
}

/** Countries a store ships to. An empty setting means everywhere on the list. */
export function shipCountryList(setting: string | null | undefined): { code: string; name: string }[] {
  const chosen = csv(setting).map((c) => c.toUpperCase());
  if (chosen.length === 0) return ALL_COUNTRIES;
  return ALL_COUNTRIES.filter((c) => chosen.includes(c.code));
}

export function shipsTo(setting: string | null | undefined, country: string): boolean {
  const chosen = csv(setting).map((c) => c.toUpperCase());
  return chosen.length === 0 || chosen.includes((country || "").toUpperCase());
}

export function normaliseCountries(input: unknown): string {
  const list = Array.isArray(input) ? input : typeof input === "string" ? input.split(",") : [];
  const valid = new Set(ALL_COUNTRIES.map((c) => c.code));
  return Array.from(new Set(list.map((x) => String(x).trim().toUpperCase()).filter((x) => valid.has(x)))).join(",");
}

// ---------------------------------------------------------------- structured address

export interface ShipTo {
  name: string;
  line1: string;
  line2: string;
  city: string;
  region: string;
  postal: string;
  country: string;
  phone: string;
}

export function readShipTo(input: unknown, fallbackName = ""): ShipTo {
  const v = (input && typeof input === "object" ? input : {}) as Record<string, unknown>;
  const s = (k: string, n = 120) => (typeof v[k] === "string" ? (v[k] as string).trim().slice(0, n) : "");
  return { name: s("name") || fallbackName, line1: s("line1"), line2: s("line2"), city: s("city", 80), region: s("region", 40).toUpperCase(), postal: s("postal", 20), country: s("country", 2).toUpperCase(), phone: s("phone", 30) };
}

/** "" when the address is complete enough to post to, otherwise what is missing. */
export function shipToProblem(a: ShipTo): string {
  if (!a.line1) return "Please enter the street address";
  if (!a.city) return "Please enter the town or city";
  if (!a.country) return "Please choose the country";
  if ((a.country === "US" || a.country === "CA") && !a.region) return a.country === "CA" ? "Please choose the province" : "Please choose the state";
  if (a.country === "US" && !/^\d{5}(-\d{4})?$/.test(a.postal)) return "Please enter a 5 digit ZIP code";
  if (!a.postal && ["CA", "GB", "AU", "NZ", "DE", "FR"].includes(a.country)) return "Please enter the postcode";
  return "";
}

export function shipToText(a: ShipTo): string {
  return [a.line1, a.line2, [a.city, a.region, a.postal].filter(Boolean).join(", "), countryName(a.country), a.phone].filter(Boolean).join("\n");
}
