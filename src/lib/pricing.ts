// Pixora's own pricing (draft, Dec 11 2026): one paid plan at $10 a month
// with everything in it, plus the capped free start that every new account
// already gets (its limits live in the *_LIMITS tables in plans.ts).
// Decided Dec 11 2026: the plan includes 200 GB, and extra storage is an
// add-on at $12 a month per 1 TB block. Change the numbers here only.

// Complaint fix 3: the Free plan's store commission is a pricing setting.
// Set FREE_PLAN_COMMISSION_PCT on the server to change it (0 to 30). The
// default is 5%, a third of the 15% that photographers complained about.
// It is charged only on what the client actually paid for products, so free
// items and items a coupon made free carry no commission (store-pricing.ts).
export const DEFAULT_FREE_PLAN_COMMISSION_PCT = 5;
export function freePlanCommissionPct(raw: string | undefined = process.env.FREE_PLAN_COMMISSION_PCT): number {
  const n = Number(raw);
  if (raw === undefined || raw === "" || !Number.isFinite(n)) return DEFAULT_FREE_PLAN_COMMISSION_PCT;
  return Math.min(30, Math.max(0, Math.round(n * 100) / 100));
}

/** The one paid plan, in cents per month. */
export const PLAN_PRICE_CENTS = 1000;
/** Storage the paid plan includes, as shown on the pricing page. */
export const PLAN_STORAGE_LABEL = "200 GB";
/**
 * Storage the paid plan includes, in bytes. This is the ONE number every
 * upload check and storage meter reads (decided: 200 GB). Keep
 * PLAN_STORAGE_LABEL above in step with it.
 */
export const PLAN_STORAGE_BYTES = 200 * 1024 ** 3; // 200 GB
/** Storage on the free start, in bytes. */
export const FREE_STORAGE_BYTES = 3 * 1024 ** 3; // 3 GB
/** How much of the plan's storage may be RAW originals, in bytes (same as the plan until Glen sets a RAW cap). */
export const PLAN_RAW_STORAGE_BYTES = PLAN_STORAGE_BYTES;
/** Size of one extra-storage add-on block, in bytes ($12 a month each, see ADD_ON_PRICES.storageBlock). */
export const STORAGE_ADDON_BLOCK_BYTES = 1024 ** 4; // 1 TB per block

export interface PublicPlan {
  id: "free" | "pixora";
  name: string;
  price: string;
  per: string;
  blurb: string;
  features: string[];
  cta: string;
  highlight?: boolean;
}

export const PUBLIC_PLANS: PublicPlan[] = [
  {
    id: "free",
    name: "Free",
    price: "$0",
    per: "to start",
    blurb: "Try Pixora with a real client before you pay anything.",
    features: [
      "Client galleries with favorites",
      "Downloads up to 3600px",
      "Website with up to 15 pages",
      "3 contracts, quotes and questionnaires",
      `Print store with a ${freePlanCommissionPct()}% Pixora fee, none on free or coupon-free items`,
      "3 GB of storage and 100 campaign emails a month",
    ],
    cta: "Start free",
  },
  {
    id: "pixora",
    name: "Pixora",
    price: "$10",
    per: "a month",
    blurb: "Everything Pixora does, for one simple price.",
    features: [
      `${PLAN_STORAGE_LABEL} of storage for photos and video`,
      "Client galleries, full-size and RAW downloads",
      "Your website on your own domain, 54 templates",
      "Bookings, contracts, invoices and questionnaires",
      "Print and download store, no Pixora fee",
      "A phone app for every client gallery",
      "1,000 campaign emails a month",
      "Need more room? Add 1 TB for $12 a month",
      "Your brand only, Pixora branding removed",
    ],
    cta: "Choose Pixora",
    highlight: true,
  },
];

// ---------------------------------------------------------------------------
// Night build (Pricing lane): plan add-ons from the research. Prices in cents
// per month. Add-ons ride on top of any plan and are managed in Settings >
// Plan; billing is parked, so activating one records a simulated add-on
// subscription and never charges a card.
// ---------------------------------------------------------------------------

export const ADD_ON_PRICES = {
  editor: 1200, // Photo Editor, about $12/mo in the research
  videoHour: 500, // extra video, $5/mo per hour
  campaignBlock: 1000, // extra email campaigns, $10/mo per 5,000 sends
  storageBlock: 1200, // extra storage, $12/mo per 1 TB block
} as const;

/** Email campaign sends a month: the paid plan and the free start. */
export const PLAN_CAMPAIGN_SENDS = 1000;
export const FREE_CAMPAIGN_SENDS = 100;

export interface AddOn {
  id: "editor" | "video" | "campaigns" | "storage";
  name: string;
  price: string;
  unit: string;
  blurb: string;
}

export const ADD_ONS: AddOn[] = [
  {
    id: "editor",
    name: "Photo Editor",
    price: "$12",
    unit: "per month",
    blurb: "AI culling, editing suggestions and your learned style, on top of a Free Client Gallery plan. Included with every paid Client Gallery plan.",
  },
  {
    id: "video",
    name: "Extra video",
    price: "$5",
    unit: "per month, per hour",
    blurb: "One more hour of video storage on your Client Gallery plan, on top of the hours your tier already includes.",
  },
  {
    id: "campaigns",
    name: "Extra email campaigns",
    price: "$10",
    unit: "per month, per 5,000 sends",
    blurb: "Another 5,000 email campaign sends a month, on top of the sends your Client Gallery tier already includes.",
  },
];

ADD_ONS.push({
  id: "storage",
  name: "Extra storage",
  price: "$12",
  unit: "per month, per 1 TB",
  blurb: "Another 1 TB of storage for photos, RAW files and video, on top of the 200 GB in the Pixora plan. Add or remove blocks any time.",
});

export const VOLUME_TIERS: { id: "" | "volume2" | "volume5" | "volume10"; label: string; monthlyCents: number }[] = [
  { id: "", label: "No volume plan", monthlyCents: 0 },
  { id: "volume2", label: "Volume 2 TB", monthlyCents: 4800 },
  { id: "volume5", label: "Volume 5 TB", monthlyCents: 6400 },
  { id: "volume10", label: "Volume 10 TB", monthlyCents: 9600 },
];
