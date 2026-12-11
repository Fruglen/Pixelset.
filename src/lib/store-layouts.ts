// Store build 2026-12-11 (S17, S18): Pixora's own card and multi-photo
// layouts. Each layout is a canvas (a width:height shape) with photo slots
// and text lines placed as fractions of the canvas, so the same layout draws
// in the browser preview and in the print file. Safe to import in the browser.

export interface LayoutSlot {
  x: number;
  y: number;
  w: number;
  h: number;
  round?: boolean; // circle or arch crop
}

export interface LayoutText {
  id: string;
  label: string; // shown to the client above the field
  x: number; // centre x
  y: number; // baseline y
  size: number; // fraction of canvas height
  placeholder: string;
  max: number;
  style?: "serif" | "sans" | "script";
  upper?: boolean;
  optional?: boolean;
}

export interface DesignLayout {
  id: string;
  kind: "CARD" | "COLLAGE";
  name: string;
  hint: string;
  portrait: boolean; // card orientation; collages follow the product size
  slots: LayoutSlot[];
  texts: LayoutText[];
  bg: string;
  ink: string;
}

const m = 0.05; // outer margin

export const CARD_LAYOUTS: DesignLayout[] = [
  {
    id: "card-full-bleed",
    kind: "CARD",
    name: "Full photo",
    hint: "One photo edge to edge, greeting across the bottom",
    portrait: true,
    slots: [{ x: 0, y: 0, w: 1, h: 0.78 }],
    texts: [
      { id: "greeting", label: "Greeting", x: 0.5, y: 0.875, size: 0.06, placeholder: "Merry & Bright", max: 28, style: "script" },
      { id: "names", label: "Names", x: 0.5, y: 0.945, size: 0.026, placeholder: "The Carter Family", max: 40, style: "sans", upper: true },
    ],
    bg: "#ffffff",
    ink: "#2b2b2b",
  },
  {
    id: "card-framed",
    kind: "CARD",
    name: "Framed",
    hint: "One photo with a clean border and a line of text",
    portrait: true,
    slots: [{ x: 0.08, y: 0.07, w: 0.84, h: 0.66 }],
    texts: [
      { id: "greeting", label: "Greeting", x: 0.5, y: 0.845, size: 0.05, placeholder: "With love", max: 28, style: "serif" },
      { id: "names", label: "Names", x: 0.5, y: 0.915, size: 0.026, placeholder: "Emma & James", max: 40, style: "sans", upper: true },
      { id: "date", label: "Date or note", x: 0.5, y: 0.957, size: 0.02, placeholder: "December 2026", max: 40, style: "sans", optional: true },
    ],
    bg: "#f6f1e8",
    ink: "#3a332b",
  },
  {
    id: "card-trio",
    kind: "CARD",
    name: "Three photos",
    hint: "One large photo and two small ones",
    portrait: true,
    slots: [
      { x: m, y: m * 0.8, w: 1 - 2 * m, h: 0.46 },
      { x: m, y: 0.52, w: 0.44, h: 0.26 },
      { x: 0.51, y: 0.52, w: 0.44, h: 0.26 },
    ],
    texts: [
      { id: "greeting", label: "Greeting", x: 0.5, y: 0.875, size: 0.052, placeholder: "Happy Holidays", max: 28, style: "serif" },
      { id: "names", label: "Names", x: 0.5, y: 0.94, size: 0.024, placeholder: "From our family to yours", max: 44, style: "sans", upper: true },
    ],
    bg: "#ffffff",
    ink: "#1f2a37",
  },
  {
    id: "card-arch",
    kind: "CARD",
    name: "Arch",
    hint: "A rounded photo above a short announcement",
    portrait: true,
    slots: [{ x: 0.2, y: 0.08, w: 0.6, h: 0.56, round: true }],
    texts: [
      { id: "greeting", label: "Headline", x: 0.5, y: 0.76, size: 0.05, placeholder: "Save the date", max: 26, style: "serif" },
      { id: "names", label: "Names", x: 0.5, y: 0.84, size: 0.03, placeholder: "Emma & James", max: 36, style: "script" },
      { id: "date", label: "Date and place", x: 0.5, y: 0.91, size: 0.021, placeholder: "June 14, 2027 · Dallas, Texas", max: 48, style: "sans", upper: true, optional: true },
    ],
    bg: "#eef1ec",
    ink: "#2f3a33",
  },
  {
    id: "card-landscape",
    kind: "CARD",
    name: "Wide photo",
    hint: "A landscape card: photo on the left, words on the right",
    portrait: false,
    slots: [{ x: 0, y: 0, w: 0.6, h: 1 }],
    texts: [
      { id: "greeting", label: "Greeting", x: 0.8, y: 0.42, size: 0.085, placeholder: "Thank you", max: 18, style: "script" },
      { id: "names", label: "Names", x: 0.8, y: 0.56, size: 0.04, placeholder: "Emma & James", max: 26, style: "sans", upper: true },
      { id: "date", label: "Short note", x: 0.8, y: 0.66, size: 0.032, placeholder: "for celebrating with us", max: 30, style: "serif", optional: true },
    ],
    bg: "#ffffff",
    ink: "#2b2b2b",
  },
  {
    id: "card-quad",
    kind: "CARD",
    name: "Four photos",
    hint: "A grid of four with the greeting in the middle",
    portrait: true,
    slots: [
      { x: m, y: m * 0.8, w: 0.44, h: 0.36 },
      { x: 0.51, y: m * 0.8, w: 0.44, h: 0.36 },
      { x: m, y: 0.6, w: 0.44, h: 0.36 },
      { x: 0.51, y: 0.6, w: 0.44, h: 0.36 },
    ],
    texts: [
      { id: "greeting", label: "Greeting", x: 0.5, y: 0.5, size: 0.05, placeholder: "Joy to the world", max: 26, style: "serif" },
      { id: "names", label: "Names", x: 0.5, y: 0.555, size: 0.022, placeholder: "The Carter Family · 2026", max: 44, style: "sans", upper: true },
    ],
    bg: "#ffffff",
    ink: "#7a2e2e",
  },
];

/** Even grid collage for N photos (used by multi-photo products such as wall collages and photo strips). */
export function gridLayout(n: number, gap = 0.02): DesignLayout {
  const count = Math.max(2, Math.min(12, Math.round(n)));
  const cols = count <= 3 ? count : count === 4 ? 2 : count <= 6 ? 3 : 4;
  const rows = Math.ceil(count / cols);
  const w = (1 - gap * (cols + 1)) / cols;
  const h = (1 - gap * (rows + 1)) / rows;
  const slots: LayoutSlot[] = [];
  for (let i = 0; i < count; i++) {
    const r = Math.floor(i / cols);
    const inRow = r === rows - 1 ? count - r * cols : cols;
    const offset = ((cols - inRow) * (w + gap)) / 2; // centre a short last row
    slots.push({ x: gap + offset + (i % cols) * (w + gap), y: gap + r * (h + gap), w, h });
  }
  return { id: `grid-${count}`, kind: "COLLAGE", name: `Grid of ${count}`, hint: "Even grid with thin white borders", portrait: rows > cols, slots, texts: [], bg: "#ffffff", ink: "#222222" };
}

/** One large photo with the rest in a column: a "story" collage. */
export function heroLayout(n: number, gap = 0.02): DesignLayout {
  const count = Math.max(3, Math.min(6, Math.round(n)));
  const side = count - 1;
  const h = (1 - gap * (side + 1)) / side;
  const slots: LayoutSlot[] = [{ x: gap, y: gap, w: 0.66 - gap * 1.5, h: 1 - 2 * gap }];
  for (let i = 0; i < side; i++) slots.push({ x: 0.66 + gap * 0.5, y: gap + i * (h + gap), w: 0.34 - gap * 1.5, h });
  return { id: `hero-${count}`, kind: "COLLAGE", name: "One large, others beside", hint: "A main photo with a column of smaller ones", portrait: false, slots, texts: [], bg: "#ffffff", ink: "#222222" };
}

/** A strip of N photos in a row (or a column). */
export function stripLayout(n: number, gap = 0.02): DesignLayout {
  const count = Math.max(2, Math.min(6, Math.round(n)));
  const w = (1 - gap * (count + 1)) / count;
  return {
    id: `strip-${count}`,
    kind: "COLLAGE",
    name: "Side by side",
    hint: "Photos in one row",
    portrait: false,
    slots: Array.from({ length: count }, (_, i) => ({ x: gap + i * (w + gap), y: gap * 2, w, h: 1 - gap * 4 })),
    texts: [],
    bg: "#ffffff",
    ink: "#222222",
  };
}

export function collageLayouts(photoSlots: number): DesignLayout[] {
  const n = Math.max(2, Math.min(12, photoSlots));
  return [gridLayout(n), ...(n >= 3 && n <= 6 ? [heroLayout(n)] : []), ...(n <= 6 ? [stripLayout(n)] : [])];
}

export function layoutsForProduct(p: { category: string; photoSlots?: number; layoutIds?: string }): DesignLayout[] {
  const all = p.category === "CARD" ? CARD_LAYOUTS : (p.photoSlots ?? 1) > 1 ? collageLayouts(p.photoSlots ?? 2) : [];
  const allowed = (p.layoutIds || "").split(",").map((s) => s.trim()).filter(Boolean);
  const picked = allowed.length ? all.filter((l) => allowed.includes(l.id)) : all;
  return picked.length ? picked : all;
}

export function findLayout(id: string): DesignLayout | null {
  const card = CARD_LAYOUTS.find((l) => l.id === id);
  if (card) return card;
  const mm = /^(grid|hero|strip)-(\d{1,2})$/.exec(id);
  if (!mm) return null;
  const n = Number(mm[2]);
  return mm[1] === "grid" ? gridLayout(n) : mm[1] === "hero" ? heroLayout(n) : stripLayout(n);
}

/** Does this product need the client to design it (cards and multi-photo products)? */
export function needsDesign(p: { category: string; photoSlots?: number }): boolean {
  return p.category === "CARD" || (p.photoSlots ?? 1) > 1;
}

export const DESIGN_BACKGROUNDS = ["#ffffff", "#f6f1e8", "#eef1ec", "#1f2a37", "#2b2b2b", "#7a2e2e", "#f3e3e0", "#e8eef5"];
export const DESIGN_INKS = ["#2b2b2b", "#ffffff", "#7a2e2e", "#1f2a37", "#3f5a45", "#9a7b3c"];

export interface DesignData {
  slots: string[]; // photo ids, one per slot ("" = empty)
  texts: Record<string, string>;
  bg: string;
  ink: string;
}

/** Width:height of the print, read from a size name such as "5×7" or "16x20"; null when the name has no size. */
export function sizeRatio(variantName: string, portrait: boolean): number | null {
  const mm = /(\d+(?:\.\d+)?)\s*[x×]\s*(\d+(?:\.\d+)?)/i.exec(variantName || "");
  if (!mm) return null;
  const a = Number(mm[1]);
  const b = Number(mm[2]);
  if (!a || !b) return null;
  const long = Math.max(a, b);
  const short = Math.min(a, b);
  return portrait ? short / long : long / short;
}

export function cleanDesignData(input: unknown, layout: DesignLayout): DesignData {
  const v = (input && typeof input === "object" ? input : {}) as Record<string, unknown>;
  const rawSlots = Array.isArray(v.slots) ? v.slots : [];
  const slots = layout.slots.map((_, i) => (typeof rawSlots[i] === "string" ? (rawSlots[i] as string).slice(0, 40) : ""));
  const rawTexts = (v.texts && typeof v.texts === "object" ? v.texts : {}) as Record<string, unknown>;
  const texts: Record<string, string> = {};
  for (const t of layout.texts) texts[t.id] = typeof rawTexts[t.id] === "string" ? (rawTexts[t.id] as string).replace(/[\u0000-\u001f]/g, " ").trim().slice(0, t.max) : "";
  const colour = (x: unknown, fallback: string) => (typeof x === "string" && /^#[0-9a-fA-F]{6}$/.test(x) ? x : fallback);
  return { slots, texts, bg: colour(v.bg, layout.bg), ink: colour(v.ink, layout.ink) };
}

/** "" when ready to order; otherwise what the client still has to do. */
export function designProblem(d: DesignData, layout: DesignLayout): string {
  const empty = d.slots.filter((s) => !s).length;
  if (empty > 0) return empty === d.slots.length ? "Choose your photos" : `Choose ${empty} more photo${empty === 1 ? "" : "s"}`;
  const missing = layout.texts.find((t) => !t.optional && !d.texts[t.id]);
  if (missing) return `Add your ${missing.label.toLowerCase()}`;
  return "";
}
