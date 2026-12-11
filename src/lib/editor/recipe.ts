// Pixora Photo Editor: the edit "recipe".
//
// An edit is never baked into the original. It is a small JSON recipe of
// slider values, curves, masks and retouch spots that the render pipeline
// (pipeline.ts) applies to the original pixels. The same recipe renders the
// on-screen preview, the local export, the gallery delivery and the batch
// edits, so they always agree. Recipes are stored per photo (EditorPhoto).
//
// Coordinates inside masks and heal spots are normalised (0..1) to the
// ORIGINAL photo, before any rotate, flip or crop, so changing the crop
// never moves a mask.

export const RECIPE_VERSION = 2;

export const HSL_BANDS = ["red", "orange", "yellow", "green", "aqua", "blue", "purple", "magenta"] as const;
export type HslBand = (typeof HSL_BANDS)[number];
/** Centre hue of each band, degrees. */
export const HSL_BAND_HUE: Record<HslBand, number> = { red: 0, orange: 30, yellow: 60, green: 120, aqua: 180, blue: 240, purple: 275, magenta: 320 };

export type CurvePoint = [number, number]; // 0..255 in, 0..255 out
export interface Curves { rgb: CurvePoint[]; r: CurvePoint[]; g: CurvePoint[]; b: CurvePoint[] }
export interface Hsl { h: number; s: number; l: number } // -100..100 each
export interface GradeWheel { h: number; s: number; l: number } // hue 0..360, sat 0..100, lum -100..100

export interface Geometry {
  rotate90: number; // 0..3 quarter turns clockwise
  flipH: boolean;
  flipV: boolean;
  straighten: number; // -45..45 degrees, clockwise positive
  crop: { x: number; y: number; w: number; h: number } | null; // normalised to the rotated, straightened frame
}

export interface LocalAdjust {
  exposure: number; // -4..4 EV
  contrast: number; // -100..100
  highlights: number;
  shadows: number;
  temp: number;
  tint: number;
  saturation: number;
  clarity: number;
  dehaze: number;
  sharpness: number;
}

export interface BrushStroke {
  points: [number, number][]; // normalised to the original photo
  size: number; // brush radius as a fraction of the photo width
  feather: number; // 0..100
  flow: number; // 0..100 opacity of the stroke
  erase: boolean; // erase strokes take paint away
}

export type MaskKind = "brush" | "linear" | "radial" | "sky" | "subject" | "background";

export interface Mask {
  id: string;
  name: string;
  kind: MaskKind;
  invert: boolean;
  opacity: number; // 0..100
  hidden?: boolean;
  linear?: { x1: number; y1: number; x2: number; y2: number }; // full effect at (x1,y1), none at (x2,y2)
  radial?: { cx: number; cy: number; rx: number; ry: number; angle: number; feather: number }; // rx/ry fractions of width/height
  strokes?: BrushStroke[]; // brush masks, and refinements on AI masks
  aiUrl?: string; // subject/background: the stored mask picture (white = subject)
  adjust: LocalAdjust;
}

export interface HealSpotR {
  x: number;
  y: number;
  r: number; // fraction of width
  sx?: number;
  sy?: number;
}

export interface Recipe {
  v: number;
  // Basics
  exposure: number; // -5..5 EV
  contrast: number; // -100..100
  highlights: number;
  shadows: number;
  whites: number;
  blacks: number;
  temp: number; // -100..100 (cool .. warm)
  tint: number; // -100..100 (green .. magenta)
  vibrance: number;
  saturation: number;
  texture: number;
  clarity: number;
  dehaze: number;
  bw: boolean;
  // Panels
  curves: Curves;
  hsl: Record<HslBand, Hsl>;
  grade: { shadows: GradeWheel; midtones: GradeWheel; highlights: GradeWheel; global: GradeWheel; blending: number; balance: number };
  sharpen: { amount: number; radius: number; masking: number }; // amount 0..150, radius 0.5..3, masking 0..100
  noise: { luminance: number; color: number }; // 0..100
  vignette: { amount: number; midpoint: number; feather: number; roundness: number }; // -100..100, 0..100, 0..100, -100..100
  grain: { amount: number; size: number }; // 0..100, 0..100
  lens: { distortion: number; vignetting: number; defringe: number }; // -100..100, 0..100, 0..100
  geo: Geometry;
  masks: Mask[];
  heal: HealSpotR[];
  /** AI erase / generate result that replaces the original pixels before the recipe runs. */
  retouchUrl: string;
}

const LINE: CurvePoint[] = [
  [0, 0],
  [255, 255],
];

export const NEUTRAL_LOCAL: LocalAdjust = { exposure: 0, contrast: 0, highlights: 0, shadows: 0, temp: 0, tint: 0, saturation: 0, clarity: 0, dehaze: 0, sharpness: 0 };

export function neutralRecipe(): Recipe {
  const hsl = {} as Record<HslBand, Hsl>;
  for (const b of HSL_BANDS) hsl[b] = { h: 0, s: 0, l: 0 };
  const wheel = (): GradeWheel => ({ h: 0, s: 0, l: 0 });
  return {
    v: RECIPE_VERSION,
    exposure: 0,
    contrast: 0,
    highlights: 0,
    shadows: 0,
    whites: 0,
    blacks: 0,
    temp: 0,
    tint: 0,
    vibrance: 0,
    saturation: 0,
    texture: 0,
    clarity: 0,
    dehaze: 0,
    bw: false,
    curves: { rgb: LINE.map((p) => [...p] as CurvePoint), r: LINE.map((p) => [...p] as CurvePoint), g: LINE.map((p) => [...p] as CurvePoint), b: LINE.map((p) => [...p] as CurvePoint) },
    hsl,
    grade: { shadows: wheel(), midtones: wheel(), highlights: wheel(), global: wheel(), blending: 50, balance: 0 },
    sharpen: { amount: 0, radius: 1, masking: 0 },
    noise: { luminance: 0, color: 0 },
    vignette: { amount: 0, midpoint: 50, feather: 50, roundness: 0 },
    grain: { amount: 0, size: 25 },
    lens: { distortion: 0, vignetting: 0, defringe: 0 },
    geo: { rotate90: 0, flipH: false, flipV: false, straighten: 0, crop: null },
    masks: [],
    heal: [],
    retouchUrl: "",
  };
}

// ---------------------------------------------------------------- sanitising

const num = (v: unknown, lo: number, hi: number, d = 0): number => {
  const n = typeof v === "number" ? v : typeof v === "string" ? Number(v) : NaN;
  if (!Number.isFinite(n)) return d;
  return n < lo ? lo : n > hi ? hi : n;
};
const bool = (v: unknown) => v === true;
const obj = (v: unknown): Record<string, unknown> => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
const unit = (v: unknown, d = 0) => num(v, 0, 1, d);

function sanitizeCurve(v: unknown): CurvePoint[] {
  if (!Array.isArray(v)) return LINE.map((p) => [...p] as CurvePoint);
  const pts: CurvePoint[] = [];
  for (const p of v.slice(0, 16)) {
    if (!Array.isArray(p) || p.length < 2) continue;
    pts.push([Math.round(num(p[0], 0, 255)), Math.round(num(p[1], 0, 255))]);
  }
  pts.sort((a, b) => a[0] - b[0]);
  // keep x strictly increasing
  const out: CurvePoint[] = [];
  for (const p of pts) if (!out.length || p[0] > out[out.length - 1][0]) out.push(p);
  if (out.length < 2) return LINE.map((p) => [...p] as CurvePoint);
  return out;
}

function sanitizeLocal(v: unknown): LocalAdjust {
  const o = obj(v);
  return {
    exposure: num(o.exposure, -4, 4),
    contrast: num(o.contrast, -100, 100),
    highlights: num(o.highlights, -100, 100),
    shadows: num(o.shadows, -100, 100),
    temp: num(o.temp, -100, 100),
    tint: num(o.tint, -100, 100),
    saturation: num(o.saturation, -100, 100),
    clarity: num(o.clarity, -100, 100),
    dehaze: num(o.dehaze, -100, 100),
    sharpness: num(o.sharpness, -100, 100),
  };
}

function sanitizeStrokes(v: unknown): BrushStroke[] {
  if (!Array.isArray(v)) return [];
  const out: BrushStroke[] = [];
  for (const s of v.slice(0, 200)) {
    const o = obj(s);
    const pts: [number, number][] = [];
    if (Array.isArray(o.points)) {
      for (const p of o.points.slice(0, 2000)) {
        if (Array.isArray(p) && p.length >= 2) pts.push([unit(p[0]), unit(p[1])]);
      }
    }
    if (!pts.length) continue;
    out.push({ points: pts, size: num(o.size, 0.002, 0.5, 0.03), feather: num(o.feather, 0, 100, 50), flow: num(o.flow, 1, 100, 100), erase: bool(o.erase) });
  }
  return out;
}

const MASK_KINDS: MaskKind[] = ["brush", "linear", "radial", "sky", "subject", "background"];

/** Only URLs our own storage hands out (relative /media or /uploads paths, or https). */
export function safeAssetUrl(v: unknown): string {
  if (typeof v !== "string") return "";
  const s = v.trim().slice(0, 500);
  if (/^\/(media|uploads)\/[A-Za-z0-9._\/-]+$/.test(s)) return s;
  if (/^https:\/\/[A-Za-z0-9.-]+\/[A-Za-z0-9._~%\/?=&-]*$/.test(s)) return s;
  return "";
}

export function sanitizeRecipe(input: unknown): Recipe {
  const o = obj(input);
  const r = neutralRecipe();
  r.exposure = num(o.exposure, -5, 5);
  for (const k of ["contrast", "highlights", "shadows", "whites", "blacks", "temp", "tint", "vibrance", "saturation", "texture", "clarity", "dehaze"] as const) {
    r[k] = num(o[k], -100, 100);
  }
  r.bw = bool(o.bw);
  const c = obj(o.curves);
  r.curves = { rgb: sanitizeCurve(c.rgb), r: sanitizeCurve(c.r), g: sanitizeCurve(c.g), b: sanitizeCurve(c.b) };
  const h = obj(o.hsl);
  for (const b of HSL_BANDS) {
    const x = obj(h[b]);
    r.hsl[b] = { h: num(x.h, -100, 100), s: num(x.s, -100, 100), l: num(x.l, -100, 100) };
  }
  const g = obj(o.grade);
  const wheel = (v: unknown): GradeWheel => {
    const w = obj(v);
    return { h: num(w.h, 0, 360), s: num(w.s, 0, 100), l: num(w.l, -100, 100) };
  };
  r.grade = { shadows: wheel(g.shadows), midtones: wheel(g.midtones), highlights: wheel(g.highlights), global: wheel(g.global), blending: num(g.blending, 0, 100, 50), balance: num(g.balance, -100, 100) };
  const sh = obj(o.sharpen);
  r.sharpen = { amount: num(sh.amount, 0, 150), radius: num(sh.radius, 0.5, 3, 1), masking: num(sh.masking, 0, 100) };
  const nz = obj(o.noise);
  r.noise = { luminance: num(nz.luminance, 0, 100), color: num(nz.color, 0, 100) };
  const vg = obj(o.vignette);
  r.vignette = { amount: num(vg.amount, -100, 100), midpoint: num(vg.midpoint, 0, 100, 50), feather: num(vg.feather, 0, 100, 50), roundness: num(vg.roundness, -100, 100) };
  const gr = obj(o.grain);
  r.grain = { amount: num(gr.amount, 0, 100), size: num(gr.size, 0, 100, 25) };
  const ln = obj(o.lens);
  r.lens = { distortion: num(ln.distortion, -100, 100), vignetting: num(ln.vignetting, 0, 100), defringe: num(ln.defringe, 0, 100) };
  const geo = obj(o.geo);
  const crop = obj(geo.crop);
  let cropOut: Geometry["crop"] = null;
  if (geo.crop && typeof geo.crop === "object") {
    const x = unit(crop.x), y = unit(crop.y);
    const w = num(crop.w, 0.01, 1 - x, 1 - x), hh = num(crop.h, 0.01, 1 - y, 1 - y);
    cropOut = { x, y, w, h: hh };
  }
  r.geo = { rotate90: Math.round(num(geo.rotate90, 0, 3)), flipH: bool(geo.flipH), flipV: bool(geo.flipV), straighten: num(geo.straighten, -45, 45), crop: cropOut };
  if (Array.isArray(o.masks)) {
    for (const m of o.masks.slice(0, 16)) {
      const mo = obj(m);
      const kind = MASK_KINDS.includes(mo.kind as MaskKind) ? (mo.kind as MaskKind) : null;
      if (!kind) continue;
      const mask: Mask = {
        id: typeof mo.id === "string" ? mo.id.slice(0, 40).replace(/[^A-Za-z0-9_-]/g, "") || `m${r.masks.length + 1}` : `m${r.masks.length + 1}`,
        name: typeof mo.name === "string" ? mo.name.slice(0, 60) : kind,
        kind,
        invert: bool(mo.invert),
        opacity: num(mo.opacity, 0, 100, 100),
        hidden: bool(mo.hidden),
        adjust: sanitizeLocal(mo.adjust),
      };
      if (kind === "linear") {
        const l = obj(mo.linear);
        mask.linear = { x1: unit(l.x1, 0.5), y1: unit(l.y1, 0), x2: unit(l.x2, 0.5), y2: unit(l.y2, 0.5) };
      }
      if (kind === "radial") {
        const rr = obj(mo.radial);
        mask.radial = { cx: unit(rr.cx, 0.5), cy: unit(rr.cy, 0.5), rx: num(rr.rx, 0.01, 2, 0.25), ry: num(rr.ry, 0.01, 2, 0.25), angle: num(rr.angle, -180, 180), feather: num(rr.feather, 0, 100, 50) };
      }
      mask.strokes = sanitizeStrokes(mo.strokes);
      if (kind === "subject" || kind === "background") mask.aiUrl = safeAssetUrl(mo.aiUrl);
      r.masks.push(mask);
    }
  }
  if (Array.isArray(o.heal)) {
    for (const s of o.heal.slice(0, 300)) {
      const so = obj(s);
      const spot: HealSpotR = { x: unit(so.x), y: unit(so.y), r: num(so.r, 0.002, 0.25, 0.02) };
      if (so.sx !== undefined && so.sy !== undefined) {
        spot.sx = unit(so.sx);
        spot.sy = unit(so.sy);
      }
      r.heal.push(spot);
    }
  }
  r.retouchUrl = safeAssetUrl(o.retouchUrl);
  return r;
}

// ---------------------------------------------------------------- helpers

export function cloneRecipe(r: Recipe): Recipe {
  return JSON.parse(JSON.stringify(r)) as Recipe;
}

function curveIsLine(c: CurvePoint[]) {
  return c.length === 2 && c[0][0] === 0 && c[0][1] === 0 && c[1][0] === 255 && c[1][1] === 255;
}

/** True when the recipe changes nothing. */
export function isNeutral(r: Recipe): boolean {
  const n = neutralRecipe();
  const plain = ["exposure", "contrast", "highlights", "shadows", "whites", "blacks", "temp", "tint", "vibrance", "saturation", "texture", "clarity", "dehaze"] as const;
  if (plain.some((k) => r[k] !== n[k])) return false;
  if (r.bw) return false;
  if (!curveIsLine(r.curves.rgb) || !curveIsLine(r.curves.r) || !curveIsLine(r.curves.g) || !curveIsLine(r.curves.b)) return false;
  if (HSL_BANDS.some((b) => r.hsl[b].h || r.hsl[b].s || r.hsl[b].l)) return false;
  const g = r.grade;
  if ([g.shadows, g.midtones, g.highlights, g.global].some((w) => w.s || w.l)) return false;
  if (r.sharpen.amount || r.noise.luminance || r.noise.color || r.vignette.amount || r.grain.amount) return false;
  if (r.lens.distortion || r.lens.vignetting || r.lens.defringe) return false;
  const geo = r.geo;
  if (geo.rotate90 || geo.flipH || geo.flipV || geo.straighten || geo.crop) return false;
  if (r.masks.length || r.heal.length || r.retouchUrl) return false;
  return true;
}

/** Short plain-English list of what a recipe changes (shown in lists and history). */
export function describeRecipe(r: Recipe): string {
  const parts: string[] = [];
  if (r.exposure) parts.push(`exposure ${r.exposure > 0 ? "+" : ""}${r.exposure.toFixed(2)}`);
  if (r.contrast) parts.push("contrast");
  if (r.highlights || r.shadows || r.whites || r.blacks) parts.push("tone");
  if (r.temp || r.tint) parts.push("white balance");
  if (r.vibrance || r.saturation) parts.push("colour");
  if (r.texture || r.clarity || r.dehaze) parts.push("presence");
  if (!curveIsLine(r.curves.rgb) || !curveIsLine(r.curves.r) || !curveIsLine(r.curves.g) || !curveIsLine(r.curves.b)) parts.push("curve");
  if (HSL_BANDS.some((b) => r.hsl[b].h || r.hsl[b].s || r.hsl[b].l)) parts.push("HSL");
  if ([r.grade.shadows, r.grade.midtones, r.grade.highlights, r.grade.global].some((w) => w.s || w.l)) parts.push("colour grade");
  if (r.bw) parts.push("black and white");
  if (r.sharpen.amount || r.noise.luminance || r.noise.color) parts.push("detail");
  if (r.vignette.amount || r.grain.amount) parts.push("effects");
  if (r.lens.distortion || r.lens.vignetting || r.lens.defringe) parts.push("lens");
  if (r.geo.crop) parts.push("crop");
  if (r.geo.rotate90 || r.geo.straighten || r.geo.flipH || r.geo.flipV) parts.push("rotate");
  if (r.masks.length) parts.push(`${r.masks.length} mask${r.masks.length === 1 ? "" : "s"}`);
  if (r.heal.length) parts.push(`${r.heal.length} heal spot${r.heal.length === 1 ? "" : "s"}`);
  if (r.retouchUrl) parts.push("AI retouch");
  return parts.length ? parts.join(", ") : "No edits";
}

// ---------------------------------------------------------------- sync groups

/** Groups of settings the photographer can choose to copy (sync) between photos. */
export const SYNC_GROUPS = [
  { id: "light", label: "Light (exposure, contrast, tone)" },
  { id: "color", label: "White balance and colour" },
  { id: "presence", label: "Texture, clarity, dehaze" },
  { id: "curves", label: "Tone curve" },
  { id: "hsl", label: "HSL and black and white" },
  { id: "grade", label: "Colour grading" },
  { id: "detail", label: "Sharpening and noise" },
  { id: "effects", label: "Vignette and grain" },
  { id: "lens", label: "Lens corrections" },
  { id: "crop", label: "Crop and rotate" },
  { id: "masks", label: "Masks" },
] as const;
export type SyncGroup = (typeof SYNC_GROUPS)[number]["id"];
export const DEFAULT_SYNC_GROUPS: SyncGroup[] = ["light", "color", "presence", "curves", "hsl", "grade", "detail", "effects", "lens"];

/** Copy the chosen groups of settings from one recipe onto another. Heal spots and AI retouch never sync. */
export function copyGroups(from: Recipe, to: Recipe, groups: readonly SyncGroup[]): Recipe {
  const out = cloneRecipe(to);
  const src = cloneRecipe(from);
  const has = (g: SyncGroup) => groups.includes(g);
  if (has("light")) {
    out.exposure = src.exposure;
    out.contrast = src.contrast;
    out.highlights = src.highlights;
    out.shadows = src.shadows;
    out.whites = src.whites;
    out.blacks = src.blacks;
  }
  if (has("color")) {
    out.temp = src.temp;
    out.tint = src.tint;
    out.vibrance = src.vibrance;
    out.saturation = src.saturation;
  }
  if (has("presence")) {
    out.texture = src.texture;
    out.clarity = src.clarity;
    out.dehaze = src.dehaze;
  }
  if (has("curves")) out.curves = src.curves;
  if (has("hsl")) {
    out.hsl = src.hsl;
    out.bw = src.bw;
  }
  if (has("grade")) out.grade = src.grade;
  if (has("detail")) {
    out.sharpen = src.sharpen;
    out.noise = src.noise;
  }
  if (has("effects")) {
    out.vignette = src.vignette;
    out.grain = src.grain;
  }
  if (has("lens")) out.lens = src.lens;
  if (has("crop")) out.geo = src.geo;
  if (has("masks")) out.masks = src.masks.filter((m) => m.kind !== "subject" && m.kind !== "background");
  return out;
}

/** The "look" part of a recipe: everything except light, white balance, geometry and retouching. Used by presets and styles. */
export function lookOf(r: Recipe): Recipe {
  return copyGroups(r, neutralRecipe(), ["presence", "curves", "hsl", "grade", "detail", "effects", "lens"]);
}
