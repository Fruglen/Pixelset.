// Pixora's own pricing (draft, Dec 11 2026): one paid plan at $10 a month
// with everything in it, plus the capped free start that every new account
// already gets (its limits live in the *_LIMITS tables in plans.ts).
// The storage amount and the add-ons are not decided yet; change them here.

/** The one paid plan, in cents per month. */
export const PLAN_PRICE_CENTS = 1000;
/** Storage the paid plan includes, as shown on the pricing page. */
export const PLAN_STORAGE_LABEL = "1 TB";
/**
 * Storage the paid plan includes, in bytes. This is the ONE number every
 * upload check and storage meter reads. Glen is choosing between 200 GB and
 * 1 TB: change it here (and PLAN_STORAGE_LABEL above) when he decides.
 */
export const PLAN_STORAGE_BYTES = 1024 ** 4; // 1 TB
/** Storage on the free start, in bytes. */
export const FREE_STORAGE_BYTES = 3 * 1024 ** 3; // 3 GB
/** How much of the plan's storage may be RAW originals, in bytes (same as the plan until Glen sets a RAW cap). */
export const PLAN_RAW_STORAGE_BYTES = PLAN_STORAGE_BYTES;
/** Size of one extra-storage add-on block, in bytes. The price is not decided yet. */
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
      "Print store with a 15% Pixora fee",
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
} as const;

export interface AddOn {
  id: "editor" | "video" | "campaigns";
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

export const VOLUME_TIERS: { id: "" | "volume2" | "volume5" | "volume10"; label: string; monthlyCents: number }[] = [
  { id: "", label: "No volume plan", monthlyCents: 0 },
  { id: "volume2", label: "Volume 2 TB", monthlyCents: 4800 },
  { id: "volume5", label: "Volume 5 TB", monthlyCents: 6400 },
  { id: "volume10", label: "Volume 10 TB", monthlyCents: 9600 },
];
