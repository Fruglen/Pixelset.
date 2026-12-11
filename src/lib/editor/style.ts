// Pixora Photo Editor: editing styles (built-in and personal).
//
// A style has two parts:
//   target: how a finished photo in this style measures (brightness,
//           contrast, colour, warmth, tint, black and white points);
//   look:   the colour character that is the same on every photo
//           (curves, HSL, colour grading, texture, effects).
// adaptToStyle() solves, per photo, the light and white balance that bring
// THAT photo to the style's target, then adds the look. So a dark indoor frame
// and a bright beach frame both land on the same finished look instead of
// getting the same slider values. Everything runs on a small thumbnail on the
// photographer's device (or in tests), and is deterministic.

import type { RGBAImage } from "./types";
import type { ImageStats } from "./analysis";
import { downscale } from "./analysis";
import { cloneRecipe, lookOf, neutralRecipe, sanitizeRecipe, HSL_BANDS, type CurvePoint, type Recipe } from "./recipe";
import { renderRecipe } from "./pipeline";

export interface StyleTarget {
  brightness: number;
  contrast: number;
  saturation: number;
  warmth: number;
  tint: number;
  p01: number;
  p99: number;
}

export type StyleSource = "builtin" | "gallery" | "references" | "edits";

export interface EditorStyleData {
  id: string;
  name: string;
  source: StyleSource;
  target: StyleTarget;
  look: Recipe;
  samples: number;
  description?: string;
}

export interface StyleSample {
  stats: ImageStats;
  /** The edit made on this photo; when present, stats are of the ORIGINAL photo. */
  recipe?: Recipe | null;
  weight?: number;
}

const clampN = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v);
const num = (v: unknown, d: number) => (typeof v === "number" && Number.isFinite(v) ? v : d);

export function targetFromStats(s: ImageStats): StyleTarget {
  return {
    brightness: clampN(num(s.brightness, 0.45), 0.02, 0.98),
    contrast: clampN(num(s.contrast, 0.22), 0.02, 0.5),
    saturation: clampN(num(s.saturation, 0.3), 0, 1),
    warmth: clampN(num(s.warmth, 0), -1, 1),
    tint: clampN(num(s.tint, 0), -1, 1),
    p01: clampN(num(s.p01, 0.02), 0, 0.6),
    p99: clampN(num(s.p99, 0.97), 0.3, 1),
  };
}

/** Rough prediction of how an edit changed a photo's measurements (for training from edits without the edited pixels). */
export function predictResult(s: StyleTarget, r: Recipe): StyleTarget {
  const evGain = Math.pow(2, r.exposure * 0.55);
  let brightness = s.brightness * evGain + (r.shadows / 100) * 0.05 + (r.highlights / 100) * 0.03 + (r.whites / 100) * 0.04 + (r.blacks / 100) * 0.02;
  brightness = clampN(brightness, 0.02, 0.98);
  const contrast = clampN(s.contrast * (1 + (r.contrast / 100) * 0.35 + (r.clarity / 100) * 0.1 + (r.dehaze / 100) * 0.15 - (r.shadows / 100) * 0.08 - (r.highlights / 100) * -0.05), 0.02, 0.5);
  const sat = r.bw ? 0 : clampN(s.saturation * (1 + r.saturation / 100) * (1 + (r.vibrance / 100) * 0.5 * (1 - s.saturation)), 0, 1);
  const warmth = clampN(s.warmth + (r.temp / 100) * 0.22, -1, 1);
  const tint = clampN(s.tint - (r.tint / 100) * 0.12, -1, 1);
  const p01 = clampN(s.p01 * evGain - (r.blacks / 100) * -0.04, 0, 0.6);
  const p99 = clampN(s.p99 * evGain + (r.whites / 100) * 0.05, 0.3, 1);
  return { brightness, contrast, saturation: sat, warmth, tint, p01, p99 };
}

// ---------------------------------------------------------------- measuring

/** Fast measurements of a (small) picture in the same units as ImageStats. */
export function measure(img: RGBAImage): StyleTarget {
  const d = img.data;
  const n = img.width * img.height;
  let sl = 0, sl2 = 0, ss = 0, sr = 0, sg = 0, sb = 0;
  const hist = new Uint32Array(256);
  for (let i = 0; i < n; i++) {
    const o = i * 4;
    const r = d[o], g = d[o + 1], b = d[o + 2];
    const l = (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
    sl += l;
    sl2 += l * l;
    const mx = Math.max(r, g, b), mn = Math.min(r, g, b);
    ss += mx > 0 ? (mx - mn) / mx : 0;
    sr += r;
    sg += g;
    sb += b;
    hist[Math.min(255, Math.round(l * 255))]++;
  }
  const mean = sl / n;
  const pct = (p: number) => {
    const want = p * n;
    let acc = 0;
    for (let i = 0; i < 256; i++) {
      acc += hist[i];
      if (acc >= want) return i / 255;
    }
    return 1;
  };
  const rb = sr + sb;
  const gm = sg + rb / 2;
  return {
    brightness: mean,
    contrast: Math.sqrt(Math.max(0, sl2 / n - mean * mean)),
    saturation: ss / n,
    warmth: rb > 0 ? (sr - sb) / rb : 0,
    tint: gm > 0 ? (sg - rb / 2) / gm : 0,
    p01: pct(0.01),
    p99: pct(0.99),
  };
}

/**
 * Find the light and white balance that bring this picture to the target,
 * starting from `start` (which already carries the look). A few rounds of
 * render, measure, correct on a <=96px copy.
 */
export function solveToTarget(thumb: RGBAImage, target: StyleTarget, start: Recipe, rounds = 6, colorWeight = 0.45): Recipe {
  const small = downscale(thumb, 96);
  const r = cloneRecipe(start);
  r.geo = neutralRecipe().geo;
  r.masks = [];
  r.heal = [];
  r.retouchUrl = "";
  // Keep the scene's own colour: a blue-sky frame should not be pushed to the
  // average warmth of a portrait. Move only part of the way to the style's
  // white balance, and never further than a moderate correction.
  const m0 = measure(renderRecipe(small, r, { fast: true }));
  const goalWarmth = m0.warmth + (target.warmth - m0.warmth) * colorWeight;
  const goalTint = m0.tint + (target.tint - m0.tint) * colorWeight * 0.5;
  const temp0 = r.temp, tint0 = r.tint;
  const wbRange = 25 + 40 * colorWeight;
  for (let i = 0; i < rounds; i++) {
    const m = measure(renderRecipe(small, r, { fast: true }));
    const step = i < 2 ? 1 : 0.7;
    // exposure from brightness (display values respond ~ 2^(0.55 EV))
    const bRatio = clampN(target.brightness, 0.02, 0.98) / Math.max(0.01, m.brightness);
    r.exposure = clampN(r.exposure + clampN((Math.log2(bRatio) / 0.55) * step, -1.5, 1.5), -4, 4);
    // white balance
    r.temp = clampN(r.temp + clampN(((goalWarmth - m.warmth) / 0.22) * 100 * step, -30, 30), temp0 - wbRange, temp0 + wbRange);
    r.tint = clampN(r.tint + clampN(((m.tint - goalTint) / 0.12) * 100 * step, -20, 20), tint0 - wbRange * 0.4, tint0 + wbRange * 0.4);
    r.temp = clampN(r.temp, -100, 100);
    r.tint = clampN(r.tint, -100, 100);
    // contrast and colour amount
    r.contrast = clampN(r.contrast + clampN((target.contrast / Math.max(0.01, m.contrast) - 1) * 160 * step, -30, 30), -100, 100);
    if (!r.bw) r.saturation = clampN(r.saturation + clampN((target.saturation / Math.max(0.01, m.saturation) - 1) * 90 * step, -30, 30), -100, 100);
    // end points: whites/blacks
    r.whites = clampN(r.whites + clampN((target.p99 - m.p99) * 400 * step, -20, 20), -100, 100);
    r.blacks = clampN(r.blacks + clampN((m.p01 - target.p01) * -500 * step, -20, 20), -100, 100);
  }
  const round = (v: number, k = 1) => Math.round(v * k) / k;
  r.exposure = round(r.exposure, 100);
  for (const k of ["temp", "tint", "contrast", "saturation", "whites", "blacks"] as const) r[k] = round(r[k]);
  return r;
}

// ---------------------------------------------------------------- blending recipes

const NUM_KEYS = ["exposure", "contrast", "highlights", "shadows", "whites", "blacks", "temp", "tint", "vibrance", "saturation", "texture", "clarity", "dehaze"] as const;

function lerpCurve(a: CurvePoint[], b: CurvePoint[], t: number): CurvePoint[] {
  // Resample both at 9 inputs and blend the outputs.
  const at = (c: CurvePoint[], x: number) => {
    const pts = c.length >= 2 ? c : ([[0, 0], [255, 255]] as CurvePoint[]);
    if (x <= pts[0][0]) return pts[0][1];
    for (let i = 0; i < pts.length - 1; i++) {
      const [x0, y0] = pts[i], [x1, y1] = pts[i + 1];
      if (x <= x1) return y0 + ((y1 - y0) * (x - x0)) / Math.max(1, x1 - x0);
    }
    return pts[pts.length - 1][1];
  };
  const isLine = (c: CurvePoint[]) => c.length === 2 && c[0][0] === 0 && c[0][1] === 0 && c[1][0] === 255 && c[1][1] === 255;
  if (isLine(a) && isLine(b)) return [[0, 0], [255, 255]];
  const xs = [0, 32, 64, 96, 128, 160, 192, 224, 255];
  return xs.map((x) => [x, Math.round(at(a, x) + (at(b, x) - at(a, x)) * t)] as CurvePoint);
}

/** Blend two recipes: t=0 gives a, t=1 gives b. Geometry, masks and heal come from a. */
export function lerpRecipe(a: Recipe, b: Recipe, t: number): Recipe {
  const out = cloneRecipe(a);
  for (const k of NUM_KEYS) out[k] = a[k] + (b[k] - a[k]) * t;
  out.bw = t >= 0.5 ? b.bw : a.bw;
  out.curves = { rgb: lerpCurve(a.curves.rgb, b.curves.rgb, t), r: lerpCurve(a.curves.r, b.curves.r, t), g: lerpCurve(a.curves.g, b.curves.g, t), b: lerpCurve(a.curves.b, b.curves.b, t) };
  for (const band of HSL_BANDS) {
    out.hsl[band] = { h: a.hsl[band].h + (b.hsl[band].h - a.hsl[band].h) * t, s: a.hsl[band].s + (b.hsl[band].s - a.hsl[band].s) * t, l: a.hsl[band].l + (b.hsl[band].l - a.hsl[band].l) * t };
  }
  for (const w of ["shadows", "midtones", "highlights", "global"] as const) {
    const A = a.grade[w], B = b.grade[w];
    // hue: take b's hue when it has saturation, blend amounts
    out.grade[w] = { h: B.s > 0 ? B.h : A.h, s: A.s + (B.s - A.s) * t, l: A.l + (B.l - A.l) * t };
  }
  out.grade.blending = a.grade.blending + (b.grade.blending - a.grade.blending) * t;
  out.grade.balance = a.grade.balance + (b.grade.balance - a.grade.balance) * t;
  for (const g of ["sharpen", "noise", "vignette", "grain", "lens"] as const) {
    const A = a[g] as unknown as Record<string, number>, B = b[g] as unknown as Record<string, number>, O = out[g] as unknown as Record<string, number>;
    for (const k of Object.keys(A)) O[k] = A[k] + (B[k] - A[k]) * t;
  }
  return sanitizeRecipe(out);
}

// ---------------------------------------------------------------- applying a style

/**
 * The recipe that puts this photo in the style. `thumb` is the original photo
 * (any size, ideally <=256px). `strength` 0..100 blends from no edit to the full style.
 */
export function adaptToStyle(thumb: RGBAImage, style: EditorStyleData, strength = 100): Recipe {
  const look = sanitizeRecipe(style.look);
  // Start the solve from the look's own light settings so tone curves etc. are taken into account.
  const solved = solveToTarget(thumb, style.target, look);
  return lerpRecipe(neutralRecipe(), solved, clampN(strength, 0, 100) / 100);
}

// ---------------------------------------------------------------- learning a style

function avgTargets(items: { t: StyleTarget; w: number }[]): StyleTarget {
  const keys: (keyof StyleTarget)[] = ["brightness", "contrast", "saturation", "warmth", "tint", "p01", "p99"];
  const tw = items.reduce((a, x) => a + x.w, 0) || 1;
  const out = {} as StyleTarget;
  for (const k of keys) out[k] = items.reduce((a, x) => a + x.t[k] * x.w, 0) / tw;
  return out;
}

/** Weighted average of the look part of several recipes. */
function avgLooks(items: { r: Recipe; w: number }[]): Recipe {
  if (!items.length) return neutralRecipe();
  let acc = lookOf(items[0].r);
  let total = items[0].w;
  for (let i = 1; i < items.length; i++) {
    const w = items[i].w;
    acc = lerpRecipe(acc, lookOf(items[i].r), w / (total + w));
    total += w;
  }
  return lookOf(acc);
}

function slug(s: string) {
  return s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40) || "style";
}

/** Learn a style from photos: finished photos (gallery) or originals with the edits made on them. */
export function trainStyle(name: string, source: StyleSource, samples: StyleSample[]): EditorStyleData {
  const ts: { t: StyleTarget; w: number }[] = [];
  const looks: { r: Recipe; w: number }[] = [];
  for (const s of samples) {
    if (!s || !s.stats) continue;
    const w = clampN(num(s.weight, 1), 0, 10);
    if (w <= 0) continue;
    const base = targetFromStats(s.stats);
    if (s.recipe) {
      const r = sanitizeRecipe(s.recipe);
      ts.push({ t: predictResult(base, r), w });
      looks.push({ r, w });
    } else ts.push({ t: base, w });
  }
  const target = ts.length ? avgTargets(ts) : BUILTIN_STYLES[0].target;
  const look = looks.length ? avgLooks(looks) : neutralRecipe();
  const count = ts.length;
  return {
    id: `new-${slug(name)}`,
    name,
    source,
    target,
    look,
    samples: count,
    description: describeTarget(target),
  };
}

/** Refine a style with one more edited photo (running average; references count more). */
export function refineStyle(style: EditorStyleData, sample: { stats: ImageStats; recipe?: Recipe | null }, weight = 1): EditorStyleData {
  const w = clampN(num(weight, 1), 0, 10);
  if (!sample?.stats || w <= 0) return style;
  const n = Math.max(1, style.samples);
  const base = targetFromStats(sample.stats);
  const r = sample.recipe ? sanitizeRecipe(sample.recipe) : null;
  const t = r ? predictResult(base, r) : base;
  const target = avgTargets([{ t: style.target, w: n }, { t, w }]);
  const look = r ? lookOf(lerpRecipe(sanitizeRecipe(style.look), lookOf(r), w / (n + w))) : style.look;
  return { ...style, target, look, samples: style.samples + 1, description: describeTarget(target) };
}

export function describeTarget(t: StyleTarget): string {
  const parts: string[] = [];
  parts.push(t.brightness > 0.56 ? "bright" : t.brightness < 0.38 ? "dark and moody" : "balanced exposure");
  if (t.warmth > 0.12) parts.push("warm");
  else if (t.warmth < -0.04) parts.push("cool");
  if (t.saturation < 0.03) parts.push("black and white");
  else if (t.saturation > 0.42) parts.push("rich colour");
  else if (t.saturation < 0.2) parts.push("soft colour");
  parts.push(t.contrast > 0.26 ? "punchy contrast" : t.contrast < 0.17 ? "low contrast" : "gentle contrast");
  return parts.join(", ").replace(/^./, (c) => c.toUpperCase());
}

// ---------------------------------------------------------------- built-in styles

function look(patch: (r: Recipe) => void): Recipe {
  const r = neutralRecipe();
  patch(r);
  return sanitizeRecipe(r);
}

function builtin(id: string, name: string, description: string, target: StyleTarget, l: Recipe): EditorStyleData {
  return { id: `builtin:${id}`, name, source: "builtin", target, look: l, samples: 0, description };
}

export const BUILTIN_STYLES: EditorStyleData[] = [
  builtin("natural", "Natural", "True to life: even exposure, clean whites, gentle contrast.",
    { brightness: 0.47, contrast: 0.22, saturation: 0.3, warmth: 0.06, tint: 0, p01: 0.02, p99: 0.96 },
    look((r) => {
      r.vibrance = 8;
      r.sharpen.amount = 30;
    })),
  builtin("bright-airy", "Bright and airy", "Light and soft, lifted shadows, creamy skin, pastel greens.",
    { brightness: 0.6, contrast: 0.17, saturation: 0.22, warmth: 0.09, tint: 0, p01: 0.08, p99: 0.98 },
    look((r) => {
      r.highlights = -25;
      r.shadows = 30;
      r.curves.rgb = [[0, 18], [64, 76], [192, 200], [255, 250]];
      r.hsl.green = { h: 15, s: -30, l: 10 };
      r.hsl.orange = { h: 0, s: -8, l: 8 };
      r.vibrance = -5;
    })),
  builtin("warm-film", "Warm film", "Golden tones, faded blacks, a touch of grain.",
    { brightness: 0.48, contrast: 0.2, saturation: 0.3, warmth: 0.16, tint: 0.01, p01: 0.06, p99: 0.94 },
    look((r) => {
      r.curves.rgb = [[0, 22], [70, 66], [185, 192], [255, 242]];
      r.grade.shadows = { h: 200, s: 12, l: 0 };
      r.grade.highlights = { h: 40, s: 18, l: 0 };
      r.hsl.green = { h: -10, s: -20, l: 0 };
      r.hsl.blue = { h: -8, s: -15, l: 0 };
      r.grain = { amount: 18, size: 25 };
    })),
  builtin("moody", "Dark and moody", "Deep shadows, muted colour, rich contrast.",
    { brightness: 0.34, contrast: 0.24, saturation: 0.2, warmth: 0.07, tint: 0, p01: 0.03, p99: 0.9 },
    look((r) => {
      r.clarity = 12;
      r.dehaze = 6;
      r.hsl.green = { h: -15, s: -45, l: -20 };
      r.hsl.blue = { h: 0, s: -35, l: -15 };
      r.hsl.yellow = { h: -10, s: -25, l: 0 };
      r.grade.shadows = { h: 190, s: 10, l: 0 };
      r.vignette = { amount: -22, midpoint: 45, feather: 70, roundness: 0 };
    })),
  builtin("clean-editorial", "Clean editorial", "Crisp and neutral with strong whites, made for print and portfolios.",
    { brightness: 0.5, contrast: 0.26, saturation: 0.28, warmth: 0.03, tint: 0, p01: 0.01, p99: 0.98 },
    look((r) => {
      r.texture = 10;
      r.clarity = 6;
      r.sharpen = { amount: 45, radius: 1, masking: 30 };
    })),
  builtin("golden-hour", "Golden hour", "Sunset warmth, glowing highlights, soft skies.",
    { brightness: 0.5, contrast: 0.2, saturation: 0.36, warmth: 0.22, tint: -0.01, p01: 0.03, p99: 0.96 },
    look((r) => {
      r.grade.highlights = { h: 38, s: 25, l: 5 };
      r.grade.midtones = { h: 30, s: 8, l: 0 };
      r.hsl.orange = { h: 0, s: 8, l: 6 };
      r.hsl.blue = { h: -10, s: -20, l: 0 };
      r.dehaze = -5;
    })),
  builtin("soft-pastel", "Soft pastel", "Gentle and dreamy: low contrast, light pastel colours.",
    { brightness: 0.58, contrast: 0.15, saturation: 0.2, warmth: 0.05, tint: 0.01, p01: 0.1, p99: 0.97 },
    look((r) => {
      r.curves.rgb = [[0, 28], [128, 134], [255, 246]];
      r.clarity = -10;
      r.hsl.red = { h: 5, s: -15, l: 8 };
      r.hsl.green = { h: 20, s: -35, l: 12 };
      r.hsl.blue = { h: 0, s: -25, l: 12 };
    })),
  builtin("true-bw", "True black and white", "Rich black and white with deep blacks and bright whites.",
    { brightness: 0.47, contrast: 0.27, saturation: 0, warmth: 0, tint: 0, p01: 0.01, p99: 0.97 },
    look((r) => {
      r.bw = true;
      r.clarity = 10;
      r.grain = { amount: 10, size: 20 };
    })),
];
