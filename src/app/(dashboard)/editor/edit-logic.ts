// Pixora Photo Editor, Edit view: pure helpers (no DOM, no React).
//
// Everything the Edit view needs that can be tested on its own lives here:
// the undo/redo history, the slider definitions and their ranges, crop and
// aspect maths, turning a tap on the preview into original-photo coordinates
// (and back), tone curve point editing, colour wheel maths, the built-in
// presets, batch planning for styles and sync, and the mask helpers used to
// draw overlays and build AI retouch masks.

import {
  HSL_BANDS,
  NEUTRAL_LOCAL,
  cloneRecipe,
  copyGroups,
  neutralRecipe,
  type CurvePoint,
  type LocalAdjust,
  type Mask,
  type MaskKind,
  type Recipe,
  type SyncGroup,
  type BrushStroke,
  type HealSpotR,
} from "@/lib/editor/recipe";
import { frameInfo, makeForwardMap, makeInverseMap } from "@/lib/editor/pipeline";
import { paintStrokes, rasterizeMask, type MaskSources } from "@/lib/editor/masks";
import type { FloatMap, RGBAImage } from "@/lib/editor/types";

// ---------------------------------------------------------------- history

export interface History {
  past: Recipe[];
  future: Recipe[];
  /** Key and time of the last pushed change, to fold a slider drag into one step. */
  lastKey: string | null;
  lastAt: number;
}

export const HISTORY_LIMIT = 100;
/** Changes with the same key closer together than this are one undo step. */
export const COALESCE_MS = 1200;

export function emptyHistory(): History {
  return { past: [], future: [], lastKey: null, lastAt: 0 };
}

const sameRecipe = (a: Recipe | null, b: Recipe | null) => JSON.stringify(a) === JSON.stringify(b);

/**
 * Record that `prev` is being replaced. With a key (e.g. the slider path),
 * repeated changes within COALESCE_MS fold into the step already on the stack.
 */
export function pushHistory(h: History, prev: Recipe, key: string | null = null, now = Date.now()): History {
  if (key && h.lastKey === key && now - h.lastAt < COALESCE_MS && h.past.length) {
    return { ...h, future: [], lastAt: now };
  }
  const past = [...h.past, cloneRecipe(prev)];
  if (past.length > HISTORY_LIMIT) past.splice(0, past.length - HISTORY_LIMIT);
  return { past, future: [], lastKey: key, lastAt: now };
}

/** Step back. Returns the recipe to show, or null when there is nothing to undo. */
export function undoHistory(h: History, current: Recipe): { history: History; recipe: Recipe } | null {
  if (!h.past.length) return null;
  const past = h.past.slice(0, -1);
  const recipe = h.past[h.past.length - 1];
  return { history: { past, future: [cloneRecipe(current), ...h.future], lastKey: null, lastAt: 0 }, recipe: cloneRecipe(recipe) };
}

export function redoHistory(h: History, current: Recipe): { history: History; recipe: Recipe } | null {
  if (!h.future.length) return null;
  const [recipe, ...future] = h.future;
  return { history: { past: [...h.past, cloneRecipe(current)], future, lastKey: null, lastAt: 0 }, recipe: cloneRecipe(recipe) };
}

export { sameRecipe };

// ---------------------------------------------------------------- paths

/** Read a value at a dotted path ("sharpen.amount", "hsl.red.s"). */
export function getPath(obj: unknown, path: string): unknown {
  let cur: unknown = obj;
  for (const k of path.split(".")) {
    if (cur === null || typeof cur !== "object") return undefined;
    cur = (cur as Record<string, unknown>)[k];
  }
  return cur;
}

/** Copy of a recipe with one value changed at a dotted path. */
export function setPath<T>(obj: T, path: string, value: unknown): T {
  const out = JSON.parse(JSON.stringify(obj)) as T;
  const keys = path.split(".");
  let cur = out as unknown as Record<string, unknown>;
  for (let i = 0; i < keys.length - 1; i++) {
    const next = cur[keys[i]];
    if (next === null || typeof next !== "object") cur[keys[i]] = {};
    cur = cur[keys[i]] as Record<string, unknown>;
  }
  cur[keys[keys.length - 1]] = value;
  return out;
}

// ---------------------------------------------------------------- sliders

export interface SliderDef {
  path: string;
  label: string;
  min: number;
  max: number;
  step: number;
  def: number;
  /** Shows the value with this many decimals and a + sign for positive values. */
  decimals?: number;
  signed?: boolean;
  unit?: string;
  /** CSS gradient behind the track (temperature, tint). Named, not hex: see trackClass. */
  track?: "temp" | "tint" | "hue" | "sat";
}

export interface SliderGroup {
  id: string;
  title: string;
  sliders: SliderDef[];
}

const s = (path: string, label: string, min: number, max: number, extra: Partial<SliderDef> = {}): SliderDef => ({
  path,
  label,
  min,
  max,
  step: 1,
  def: 0,
  signed: min < 0,
  ...extra,
});

export const LIGHT: SliderGroup = {
  id: "light",
  title: "Light",
  sliders: [
    s("exposure", "Exposure", -5, 5, { step: 0.05, decimals: 2, unit: " EV" }),
    s("contrast", "Contrast", -100, 100),
    s("highlights", "Highlights", -100, 100),
    s("shadows", "Shadows", -100, 100),
    s("whites", "Whites", -100, 100),
    s("blacks", "Blacks", -100, 100),
  ],
};

export const COLOR: SliderGroup = {
  id: "color",
  title: "Colour",
  sliders: [
    s("temp", "Temperature", -100, 100, { track: "temp" }),
    s("tint", "Tint", -100, 100, { track: "tint" }),
    s("vibrance", "Vibrance", -100, 100),
    s("saturation", "Saturation", -100, 100),
  ],
};

export const PRESENCE: SliderGroup = {
  id: "presence",
  title: "Presence",
  sliders: [s("texture", "Texture", -100, 100), s("clarity", "Clarity", -100, 100), s("dehaze", "Dehaze", -100, 100)],
};

export const DETAIL: SliderGroup = {
  id: "detail",
  title: "Detail",
  sliders: [
    s("sharpen.amount", "Sharpening", 0, 150),
    s("sharpen.radius", "Radius", 0.5, 3, { step: 0.1, def: 1, decimals: 1 }),
    s("sharpen.masking", "Masking", 0, 100),
    s("noise.luminance", "Noise reduction", 0, 100),
    s("noise.color", "Colour noise", 0, 100),
  ],
};

export const EFFECTS: SliderGroup = {
  id: "effects",
  title: "Effects",
  sliders: [
    s("vignette.amount", "Vignette", -100, 100),
    s("vignette.midpoint", "Midpoint", 0, 100, { def: 50 }),
    s("vignette.feather", "Feather", 0, 100, { def: 50 }),
    s("vignette.roundness", "Roundness", -100, 100),
    s("grain.amount", "Grain", 0, 100),
    s("grain.size", "Grain size", 0, 100, { def: 25 }),
  ],
};

export const LENS: SliderGroup = {
  id: "lens",
  title: "Lens",
  sliders: [s("lens.distortion", "Distortion", -100, 100), s("lens.vignetting", "Vignetting", 0, 100), s("lens.defringe", "Defringe", 0, 100)],
};

/** Local sliders on every mask (paths relative to mask.adjust). */
export const LOCAL_SLIDERS: SliderDef[] = [
  s("exposure", "Exposure", -4, 4, { step: 0.05, decimals: 2, unit: " EV" }),
  s("contrast", "Contrast", -100, 100),
  s("highlights", "Highlights", -100, 100),
  s("shadows", "Shadows", -100, 100),
  s("temp", "Temperature", -100, 100, { track: "temp" }),
  s("tint", "Tint", -100, 100, { track: "tint" }),
  s("saturation", "Saturation", -100, 100),
  s("clarity", "Clarity", -100, 100),
  s("dehaze", "Dehaze", -100, 100),
  s("sharpness", "Sharpness", -100, 100),
];

/** All recipe-level slider groups, in panel order. */
export const SLIDER_GROUPS: SliderGroup[] = [LIGHT, COLOR, PRESENCE, DETAIL, EFFECTS, LENS];

export function clampToSlider(d: SliderDef, v: number): number {
  if (!Number.isFinite(v)) return d.def;
  const stepped = Math.round((v - d.min) / d.step) * d.step + d.min;
  const dec = d.decimals ?? (d.step < 1 ? 2 : 0);
  const r = Number(stepped.toFixed(dec + 2));
  return r < d.min ? d.min : r > d.max ? d.max : r;
}

export function formatSlider(d: SliderDef, v: number): string {
  const dec = d.decimals ?? 0;
  const txt = v.toFixed(dec);
  const sign = d.signed && v > 0 ? "+" : "";
  return `${sign}${txt}${d.unit ?? ""}`;
}

/** Is any slider of the group away from its default? */
export function groupChanged(r: Recipe, g: SliderGroup): boolean {
  return g.sliders.some((d) => Number(getPath(r, d.path)) !== d.def);
}

/** Reset every slider of a group to its default. */
export function resetGroup(r: Recipe, g: SliderGroup): Recipe {
  let out = r;
  for (const d of g.sliders) out = setPath(out, d.path, d.def);
  return out;
}

// ---------------------------------------------------------------- crop and aspect

export interface Box { x: number; y: number; w: number; h: number }

export const ASPECTS = [
  { id: "original", label: "Original" },
  { id: "free", label: "Free" },
  { id: "1:1", label: "1:1" },
  { id: "4:5", label: "4:5" },
  { id: "5:4", label: "5:4" },
  { id: "2:3", label: "2:3" },
  { id: "3:2", label: "3:2" },
  { id: "16:9", label: "16:9" },
  { id: "9:16", label: "9:16" },
] as const;
export type AspectId = (typeof ASPECTS)[number]["id"];

/** Wanted width / height in pixels, or null for free. "original" keeps the photo's own ratio. */
export function aspectRatio(id: AspectId, frameW: number, frameH: number): number | null {
  if (id === "free") return null;
  if (id === "original") return frameW / frameH;
  const [a, b] = id.split(":").map(Number);
  return a / b;
}

const MIN_CROP = 0.05;
const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);

/** Largest centred crop (0..1 of the frame) with the given pixel aspect. */
export function centeredCrop(frameW: number, frameH: number, ratio: number | null): Box {
  if (!ratio) return { x: 0, y: 0, w: 1, h: 1 };
  const frameRatio = frameW / frameH;
  if (ratio > frameRatio) {
    const h = frameRatio / ratio;
    return { x: 0, y: (1 - h) / 2, w: 1, h };
  }
  const w = ratio / frameRatio;
  return { x: (1 - w) / 2, y: 0, w, h: 1 };
}

/** Fit an existing crop to a new aspect, keeping its centre and as much of its area as fits. */
export function fitCropToAspect(c: Box, frameW: number, frameH: number, ratio: number | null): Box {
  if (!ratio) return { ...c };
  const k = ratio * (frameH / frameW); // normalised w / h
  const cx = c.x + c.w / 2, cy = c.y + c.h / 2;
  // keep the area roughly, then shrink to fit inside 0..1
  let w = Math.sqrt(c.w * c.h * k);
  let h = w / k;
  const maxW = Math.min(1, 2 * Math.min(cx, 1 - cx) || 1);
  const maxH = Math.min(1, 2 * Math.min(cy, 1 - cy) || 1);
  const scale = Math.min(1, maxW / w, maxH / h);
  w *= scale;
  h *= scale;
  if (w < MIN_CROP || h < MIN_CROP) return centeredCrop(frameW, frameH, ratio);
  return { x: clamp01(cx - w / 2), y: clamp01(cy - h / 2), w, h };
}

export type CropHandle = "move" | "n" | "s" | "e" | "w" | "ne" | "nw" | "se" | "sw";

/**
 * Drag a crop box. du/dv are the pointer movement as fractions of the frame.
 * With a ratio the box keeps its shape; corners and edges resize from the
 * opposite side. The box always stays inside the frame.
 */
export function dragCrop(start: Box, handle: CropHandle, du: number, dv: number, frameW: number, frameH: number, ratio: number | null): Box {
  if (handle === "move") {
    return { ...start, x: Math.min(1 - start.w, Math.max(0, start.x + du)), y: Math.min(1 - start.h, Math.max(0, start.y + dv)) };
  }
  let x0 = start.x, y0 = start.y, x1 = start.x + start.w, y1 = start.y + start.h;
  if (handle.includes("w")) x0 = Math.min(x1 - MIN_CROP, Math.max(0, x0 + du));
  if (handle.includes("e")) x1 = Math.max(x0 + MIN_CROP, Math.min(1, x1 + du));
  if (handle.includes("n")) y0 = Math.min(y1 - MIN_CROP, Math.max(0, y0 + dv));
  if (handle.includes("s")) y1 = Math.max(y0 + MIN_CROP, Math.min(1, y1 + dv));
  if (!ratio) return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
  const k = ratio * (frameH / frameW); // normalised w / h
  // Anchor: the side or corner opposite the handle.
  const ax = handle.includes("w") ? x1 : handle.includes("e") ? x0 : start.x + start.w / 2;
  const ay = handle.includes("n") ? y1 : handle.includes("s") ? y0 : start.y + start.h / 2;
  let w = x1 - x0, h = y1 - y0;
  if (handle === "n" || handle === "s") w = h * k;
  else if (handle === "e" || handle === "w") h = w / k;
  else if (w / h > k) h = w / k;
  else w = h * k;
  // Room available from the anchor.
  const roomW = handle.includes("w") ? ax : handle.includes("e") ? 1 - ax : 2 * Math.min(ax, 1 - ax);
  const roomH = handle.includes("n") ? ay : handle.includes("s") ? 1 - ay : 2 * Math.min(ay, 1 - ay);
  const scale = Math.min(1, roomW / w, roomH / h);
  w = Math.max(MIN_CROP, w * scale);
  h = Math.max(MIN_CROP, h * scale);
  const x = handle.includes("w") ? ax - w : handle.includes("e") ? ax : ax - w / 2;
  const y = handle.includes("n") ? ay - h : handle.includes("s") ? ay : ay - h / 2;
  return { x: clamp01(x), y: clamp01(y), w: Math.min(w, 1 - clamp01(x)), h: Math.min(h, 1 - clamp01(y)) };
}

/** Quarter turn. The crop is turned with the frame so the same part of the photo stays in. */
export function rotateQuarter(r: Recipe, dir: 1 | -1): Recipe {
  const out = cloneRecipe(r);
  out.geo.rotate90 = (((r.geo.rotate90 + dir) % 4) + 4) % 4;
  const c = r.geo.crop;
  if (c) {
    out.geo.crop = dir === 1 ? { x: 1 - c.y - c.h, y: c.x, w: c.h, h: c.w } : { x: c.y, y: 1 - c.x - c.w, w: c.h, h: c.w };
  }
  return out;
}

/**
 * Mirror what is on screen, left-right ("h") or top-bottom ("v"). The
 * pipeline flips the photo before it rotates it, and a mirror turns the
 * other way round, so the quarter turns and the straighten angle change
 * sign. The crop is mirrored in the frame.
 */
export function flip(r: Recipe, axis: "h" | "v"): Recipe {
  const out = cloneRecipe(r);
  if (axis === "h") out.geo.flipH = !r.geo.flipH;
  else out.geo.flipV = !r.geo.flipV;
  out.geo.rotate90 = (4 - r.geo.rotate90) % 4;
  out.geo.straighten = r.geo.straighten ? -r.geo.straighten : 0;
  const c = r.geo.crop;
  if (c) out.geo.crop = axis === "h" ? { ...c, x: 1 - c.x - c.w } : { ...c, y: 1 - c.y - c.h };
  return out;
}

// ---------------------------------------------------------------- coordinates

/** Normalised output point (0..1 of the shown picture) to 0..1 of the ORIGINAL photo. */
export function viewToOriginal(u: number, v: number, w: number, h: number, r: Recipe, ignoreCrop = false): [number, number] {
  const { outW, outH } = frameInfo(w, h, r, ignoreCrop);
  const inv = makeInverseMap(w, h, r, ignoreCrop);
  const [x, y] = inv(u * outW, v * outH);
  return [clamp01(x / w), clamp01(y / h)];
}

/** 0..1 of the ORIGINAL photo to 0..1 of the shown picture (may be outside 0..1 when cropped away). */
export function originalToView(x: number, y: number, w: number, h: number, r: Recipe, ignoreCrop = false): [number, number] {
  const { outW, outH } = frameInfo(w, h, r, ignoreCrop);
  const fwd = makeForwardMap(w, h, r, ignoreCrop);
  const [ox, oy] = fwd(x * w, y * h);
  return [ox / outW, oy / outH];
}

/** Pointer position to 0..1 of an on-screen rectangle. */
export function pointerToUnit(clientX: number, clientY: number, rect: { left: number; top: number; width: number; height: number }): [number, number] {
  return [(clientX - rect.left) / Math.max(1, rect.width), (clientY - rect.top) / Math.max(1, rect.height)];
}

/** Face boxes (0..1 of the original) to boxes on the rotated, straightened frame, for suggestCrop. */
export function facesToFrame(faces: Box[], w: number, h: number, r: Recipe): Box[] {
  const out: Box[] = [];
  for (const f of faces) {
    const corners = [
      originalToView(f.x, f.y, w, h, r, true),
      originalToView(f.x + f.w, f.y, w, h, r, true),
      originalToView(f.x, f.y + f.h, w, h, r, true),
      originalToView(f.x + f.w, f.y + f.h, w, h, r, true),
    ];
    const xs = corners.map((c) => c[0]), ys = corners.map((c) => c[1]);
    const x0 = clamp01(Math.min(...xs)), x1 = clamp01(Math.max(...xs));
    const y0 = clamp01(Math.min(...ys)), y1 = clamp01(Math.max(...ys));
    if (x1 - x0 > 0.001 && y1 - y0 > 0.001) out.push({ x: x0, y: y0, w: x1 - x0, h: y1 - y0 });
  }
  return out;
}

/** Valid face boxes from a photo's analysis blob (analysis.ai.faces). */
export function facesFromAnalysis(analysis: Record<string, unknown> | null): Box[] {
  const ai = analysis && typeof analysis.ai === "object" && analysis.ai ? (analysis.ai as Record<string, unknown>) : null;
  const faces = ai && Array.isArray(ai.faces) ? ai.faces : [];
  const out: Box[] = [];
  for (const f of faces) {
    if (!f || typeof f !== "object") continue;
    const o = f as Record<string, unknown>;
    const box = o.box && typeof o.box === "object" ? (o.box as Record<string, unknown>) : o;
    const x = Number(box.x), y = Number(box.y), w = Number(box.w ?? box.width), h = Number(box.h ?? box.height);
    if ([x, y, w, h].every(Number.isFinite) && w > 0 && h > 0) out.push({ x, y, w, h });
  }
  return out;
}

// ---------------------------------------------------------------- tone curve

export type CurveChannel = "rgb" | "r" | "g" | "b";
export const CURVE_CHANNELS: { id: CurveChannel; label: string }[] = [
  { id: "rgb", label: "RGB" },
  { id: "r", label: "Red" },
  { id: "g", label: "Green" },
  { id: "b", label: "Blue" },
];
export const MAX_CURVE_POINTS = 16;

const cl255 = (v: number) => Math.round(v < 0 ? 0 : v > 255 ? 255 : v);

/** Add a point (0..255). Returns the new points and the index of the new point. */
export function addCurvePoint(pts: CurvePoint[], x: number, y: number): { points: CurvePoint[]; index: number } {
  const px = cl255(x), py = cl255(y);
  if (pts.length >= MAX_CURVE_POINTS) return { points: pts, index: -1 };
  const at = pts.findIndex((p) => p[0] === px);
  if (at >= 0) {
    const points = pts.map((p, i) => (i === at ? ([px, py] as CurvePoint) : p));
    return { points, index: at };
  }
  const points = [...pts, [px, py] as CurvePoint].sort((a, b) => a[0] - b[0]);
  return { points, index: points.findIndex((p) => p[0] === px) };
}

/** Move one point. End points keep their x; middle points stay between their neighbours. */
export function moveCurvePoint(pts: CurvePoint[], index: number, x: number, y: number): CurvePoint[] {
  if (index < 0 || index >= pts.length) return pts;
  const out = pts.map((p) => [...p] as CurvePoint);
  let nx = cl255(x);
  if (index === 0) nx = Math.min(nx, out[1] ? out[1][0] - 1 : 255);
  else if (index === out.length - 1) nx = Math.max(nx, out[index - 1][0] + 1);
  else nx = Math.min(out[index + 1][0] - 1, Math.max(out[index - 1][0] + 1, nx));
  out[index] = [nx, cl255(y)];
  return out;
}

/** Remove a middle point (the two end points stay). */
export function removeCurvePoint(pts: CurvePoint[], index: number): CurvePoint[] {
  if (index <= 0 || index >= pts.length - 1) return pts;
  return pts.filter((_, i) => i !== index);
}

/** Index of the point nearest (x, y) within `radius` (0..255 units), or -1. */
export function nearestCurvePoint(pts: CurvePoint[], x: number, y: number, radius: number): number {
  let best = -1, bestD = radius * radius;
  pts.forEach((p, i) => {
    const d = (p[0] - x) ** 2 + (p[1] - y) ** 2;
    if (d <= bestD) {
      bestD = d;
      best = i;
    }
  });
  return best;
}

// ---------------------------------------------------------------- colour wheels

/** Point inside a wheel (dx, dy from its centre, radius in the same units) to hue 0..360 and saturation 0..100. Hue 0 (red) is at the top, going clockwise. */
export function wheelFromPoint(dx: number, dy: number, radius: number): { h: number; s: number } {
  const d = Math.sqrt(dx * dx + dy * dy);
  const sat = Math.min(100, Math.round((d / Math.max(1e-6, radius)) * 100));
  let h = (Math.atan2(dx, -dy) * 180) / Math.PI;
  if (h < 0) h += 360;
  return { h: Math.round(h) % 360, s: sat };
}

export function pointFromWheel(h: number, sat: number, radius: number): [number, number] {
  const a = (h * Math.PI) / 180;
  const d = (sat / 100) * radius;
  return [Math.sin(a) * d, -Math.cos(a) * d];
}

/** HSL hue (0..360) to an rgb() string for drawing wheels and swatches. */
export function hueCss(h: number, sat = 100, light = 50): string {
  return `hsl(${Math.round(h)} ${sat}% ${light}%)`;
}

export const GRADE_WHEELS = [
  { id: "shadows", label: "Shadows" },
  { id: "midtones", label: "Midtones" },
  { id: "highlights", label: "Highlights" },
  { id: "global", label: "Global" },
] as const;
export type GradeWheelId = (typeof GRADE_WHEELS)[number]["id"];

export const HSL_PROPS = [
  { id: "h", label: "Hue" },
  { id: "s", label: "Saturation" },
  { id: "l", label: "Luminance" },
] as const;
export const HSL_BAND_LABEL: Record<(typeof HSL_BANDS)[number], string> = {
  red: "Red",
  orange: "Orange",
  yellow: "Yellow",
  green: "Green",
  aqua: "Aqua",
  blue: "Blue",
  purple: "Purple",
  magenta: "Magenta",
};

// ---------------------------------------------------------------- presets

export interface BuiltinPreset {
  id: string;
  name: string;
  description: string;
  groups: SyncGroup[];
  recipe: Recipe;
}

function preset(id: string, name: string, description: string, groups: SyncGroup[], edit: (r: Recipe) => void): BuiltinPreset {
  const r = neutralRecipe();
  edit(r);
  return { id, name, description, groups, recipe: r };
}

const LOOK_GROUPS: SyncGroup[] = ["presence", "curves", "hsl", "grade", "detail", "effects"];

/** Tasteful starting looks. They never touch crop, masks or retouching. */
export const BUILTIN_PRESETS: BuiltinPreset[] = [
  preset("clean", "Clean", "Bright and true to life, a little crisp.", ["light", "color", ...LOOK_GROUPS], (r) => {
    r.exposure = 0.1;
    r.contrast = 8;
    r.highlights = -20;
    r.shadows = 15;
    r.whites = 8;
    r.blacks = -4;
    r.vibrance = 12;
    r.clarity = 6;
    r.sharpen = { amount: 40, radius: 1, masking: 30 };
  }),
  preset("warm-film", "Warm film", "Soft warm tones and gentle grain.", ["color", ...LOOK_GROUPS], (r) => {
    r.temp = 14;
    r.tint = 4;
    r.vibrance = -6;
    r.saturation = -4;
    r.curves.rgb = [[0, 18], [64, 62], [192, 200], [255, 246]];
    r.grade.shadows = { h: 200, s: 10, l: 0 };
    r.grade.highlights = { h: 40, s: 14, l: 0 };
    r.grain = { amount: 22, size: 30 };
    r.hsl.orange = { h: -4, s: 4, l: 6 };
    r.hsl.green = { h: -10, s: -20, l: -4 };
  }),
  preset("matte", "Matte", "Lifted blacks and muted colour.", LOOK_GROUPS, (r) => {
    r.curves.rgb = [[0, 32], [70, 74], [190, 188], [255, 240]];
    r.saturation = -10;
    r.clarity = -4;
    r.grade.midtones = { h: 30, s: 6, l: 0 };
    r.vignette = { amount: -10, midpoint: 50, feather: 60, roundness: 0 };
  }),
  preset("crisp-bw", "Crisp B&W", "Black and white with punch.", ["light", ...LOOK_GROUPS], (r) => {
    r.bw = true;
    r.contrast = 24;
    r.highlights = -16;
    r.shadows = 10;
    r.whites = 14;
    r.blacks = -14;
    r.clarity = 14;
    r.curves.rgb = [[0, 0], [64, 52], [192, 204], [255, 255]];
    r.grain = { amount: 12, size: 20 };
    r.sharpen = { amount: 50, radius: 1, masking: 30 };
  }),
  preset("soft-pastel", "Soft pastel", "Airy, light and low contrast.", ["light", "color", ...LOOK_GROUPS], (r) => {
    r.exposure = 0.25;
    r.contrast = -18;
    r.highlights = -30;
    r.shadows = 30;
    r.blacks = 10;
    r.vibrance = -8;
    r.saturation = -14;
    r.texture = -8;
    r.curves.rgb = [[0, 20], [128, 136], [255, 250]];
    r.grade.highlights = { h: 330, s: 8, l: 0 };
    r.grade.shadows = { h: 190, s: 8, l: 0 };
  }),
  preset("moody", "Moody", "Deep shadows, cool greens, a dark edge.", ["light", "color", ...LOOK_GROUPS], (r) => {
    r.exposure = -0.2;
    r.contrast = 18;
    r.highlights = -40;
    r.shadows = -6;
    r.blacks = -12;
    r.temp = -6;
    r.vibrance = -10;
    r.dehaze = 8;
    r.clarity = 10;
    r.hsl.green = { h: 20, s: -30, l: -20 };
    r.hsl.blue = { h: -6, s: -20, l: -10 };
    r.grade.shadows = { h: 200, s: 16, l: -6 };
    r.vignette = { amount: -24, midpoint: 40, feather: 60, roundness: 0 };
  }),
];

/** Apply a preset (or any saved recipe) to a photo's recipe, only the chosen groups. */
export function applyPresetTo(base: Recipe, presetRecipe: Recipe, groups: readonly SyncGroup[]): Recipe {
  return copyGroups(presetRecipe, base, groups);
}

// ---------------------------------------------------------------- styles, sync and batches

/** What a style or sync must never take away from a photo: its framing and its retouching. */
export function keepPhotoSpecific(base: Recipe | null, next: Recipe): Recipe {
  const out = cloneRecipe(next);
  const b = base ?? neutralRecipe();
  out.geo = JSON.parse(JSON.stringify(b.geo));
  out.masks = JSON.parse(JSON.stringify(b.masks));
  out.heal = JSON.parse(JSON.stringify(b.heal));
  out.retouchUrl = b.retouchUrl;
  return out;
}

/** The "auto tone" part of an adapted recipe: light and white balance only. */
export function autoToneFrom(base: Recipe | null, adapted: Recipe): Recipe {
  return copyGroups(adapted, base ?? neutralRecipe(), ["light", "color"]);
}

export interface PlanItem {
  photo: { id: string };
  state: { inEdit: boolean; analysis: Record<string, unknown> | null; recipe: Recipe | null };
}

export function isLocked(st: { analysis: Record<string, unknown> | null }): boolean {
  return !!(st.analysis && st.analysis.locked === true);
}

export type BatchScope = "current" | "selected" | "inEdit" | "all";

/**
 * Which photos a batch touches, in filmstrip order. Locked photos are left
 * out (and counted), and the source photo is skipped when asked.
 */
export function planBatch(
  items: PlanItem[],
  scope: BatchScope,
  opts: { currentId: string | null; selected: string[]; skipId?: string | null; only?: string[] },
): { ids: string[]; locked: number } {
  let pool: PlanItem[];
  if (opts.only) {
    const set = new Set(opts.only);
    pool = items.filter((i) => set.has(i.photo.id));
  } else if (scope === "current") pool = items.filter((i) => i.photo.id === opts.currentId);
  else if (scope === "selected") {
    const set = new Set(opts.selected);
    pool = items.filter((i) => set.has(i.photo.id));
  } else if (scope === "inEdit") {
    const inEdit = items.filter((i) => i.state.inEdit);
    pool = inEdit.length ? inEdit : items;
  } else pool = items;
  let locked = 0;
  const ids: string[] = [];
  for (const it of pool) {
    if (opts.skipId && it.photo.id === opts.skipId) continue;
    if (isLocked(it.state)) {
      locked++;
      continue;
    }
    ids.push(it.photo.id);
  }
  return { ids, locked };
}

/** Filmstrip contents: photos marked for editing, or all photos when none are. */
export function filmstripItems<T extends { state: { inEdit: boolean } }>(items: T[]): T[] {
  const inEdit = items.filter((i) => i.state.inEdit);
  return inEdit.length ? inEdit : items;
}

/** Next / previous photo id in a list, staying at the ends. */
export function stepId(ids: string[], currentId: string | null, dir: 1 | -1): string | null {
  if (!ids.length) return null;
  const i = currentId ? ids.indexOf(currentId) : -1;
  if (i < 0) return ids[0];
  return ids[Math.min(ids.length - 1, Math.max(0, i + dir))];
}

// ---------------------------------------------------------------- masks

let idCounter = 0;
export function newId(prefix: string): string {
  idCounter = (idCounter + 1) % 1e6;
  return `${prefix}${Date.now().toString(36)}${idCounter.toString(36)}`.slice(0, 40);
}

export const MASK_LABEL: Record<MaskKind, string> = {
  brush: "Brush",
  linear: "Linear",
  radial: "Radial",
  sky: "Sky",
  subject: "Subject",
  background: "Background",
};

/** A new mask with sensible starting geometry and a small exposure lift so its effect shows. */
export function newMask(kind: MaskKind, existing: Mask[], name?: string): Mask {
  const n = existing.filter((m) => m.kind === kind).length + 1;
  const m: Mask = {
    id: newId("m"),
    name: (name ?? MASK_LABEL[kind]) + (n > 1 ? ` ${n}` : ""),
    kind,
    invert: false,
    opacity: 100,
    hidden: false,
    adjust: { ...NEUTRAL_LOCAL },
    strokes: [],
  };
  if (kind === "linear") m.linear = { x1: 0.5, y1: 0.1, x2: 0.5, y2: 0.5 };
  if (kind === "radial") m.radial = { cx: 0.5, cy: 0.5, rx: 0.25, ry: 0.25, angle: 0, feather: 50 };
  return m;
}

export function updateMask(r: Recipe, id: string, patch: Partial<Mask> | ((m: Mask) => Mask)): Recipe {
  const out = cloneRecipe(r);
  out.masks = out.masks.map((m) => (m.id === id ? (typeof patch === "function" ? patch(m) : { ...m, ...patch }) : m));
  return out;
}

export function setLocal(r: Recipe, id: string, key: keyof LocalAdjust, value: number): Recipe {
  return updateMask(r, id, (m) => ({ ...m, adjust: { ...m.adjust, [key]: value } }));
}

/** Drop near-duplicate points so long strokes stay small (points are 0..1). */
export function simplifyStroke(points: [number, number][], minStep: number): [number, number][] {
  if (points.length <= 2) return points.slice();
  const out: [number, number][] = [points[0]];
  for (let i = 1; i < points.length - 1; i++) {
    const [px, py] = out[out.length - 1];
    const [x, y] = points[i];
    if (Math.hypot(x - px, y - py) >= minStep) out.push(points[i]);
  }
  out.push(points[points.length - 1]);
  return out.slice(0, 2000);
}

/**
 * Red overlay (RGBA, the size of the shown picture at outW x outH) for one
 * mask. `original` is a small copy of the photo (for the sky mask), `ai` the
 * decoded AI mask.
 */
export function maskOverlay(mask: Mask, original: RGBAImage, r: Recipe, outW: number, outH: number, src: MaskSources, ignoreCrop = false): RGBAImage {
  const w = original.width, h = original.height;
  const weights = rasterizeMask({ ...mask, opacity: 100, hidden: false }, w, h, src) ?? new Float32Array(w * h);
  const { outW: fw, outH: fh } = frameInfo(w, h, r, ignoreCrop);
  const inv = makeInverseMap(w, h, r, ignoreCrop);
  const data = new Uint8ClampedArray(outW * outH * 4);
  for (let y = 0; y < outH; y++) {
    for (let x = 0; x < outW; x++) {
      const [sx, sy] = inv(((x + 0.5) / outW) * fw, ((y + 0.5) / outH) * fh);
      const ix = Math.floor(sx), iy = Math.floor(sy);
      if (ix < 0 || iy < 0 || ix >= w || iy >= h) continue;
      const a = weights[iy * w + ix];
      const o = (y * outW + x) * 4;
      data[o] = 215;
      data[o + 1] = 38;
      data[o + 2] = 30;
      data[o + 3] = Math.round(a * 140);
    }
  }
  return { width: outW, height: outH, data };
}

/** A white-on-black mask picture (RGBA) at the given size from brush strokes, for AI retouch. */
export function strokesToMaskImage(strokes: BrushStroke[], w: number, h: number): RGBAImage {
  const map = new Float32Array(w * h);
  paintStrokes(map, w, h, strokes);
  const data = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < map.length; i++) {
    const v = Math.round(map[i] * 255);
    data[i * 4] = v;
    data[i * 4 + 1] = v;
    data[i * 4 + 2] = v;
    data[i * 4 + 3] = 255;
  }
  return { width: w, height: h, data };
}

/** Share of a weight map that is painted (above half), 0..1. */
export function coverage(map: FloatMap): number {
  let n = 0;
  for (let i = 0; i < map.data.length; i++) if (map.data[i] >= 0.5) n++;
  return map.data.length ? n / map.data.length : 0;
}

// ---------------------------------------------------------------- retouch

export const MAX_HEAL_SPOTS = 300;

/**
 * On-device "Remove": cover a painted stroke with overlapping heal spots, so
 * the removal stays a normal, editable part of the recipe (recipe.heal).
 * Spots are spaced at 1.2 radius along the path; r is a fraction of the
 * photo width, points are 0..1 of the original; aspect = width / height.
 */
export function spotsAlongStroke(points: [number, number][], r: number, aspect: number, room = MAX_HEAL_SPOTS): HealSpotR[] {
  if (!points.length || room <= 0) return [];
  const out: HealSpotR[] = [];
  const step = r * 1.2;
  // Work in width units so x and y distances compare.
  const P = points.map(([x, y]) => [x, y / aspect] as [number, number]);
  out.push({ x: points[0][0], y: points[0][1], r });
  let carry = 0;
  for (let i = 1; i < P.length && out.length < room; i++) {
    const [ax, ay] = P[i - 1];
    const [bx, by] = P[i];
    const len = Math.hypot(bx - ax, by - ay);
    let t = step - carry;
    while (t <= len && out.length < room) {
      const f = t / len;
      out.push({ x: clamp01(ax + (bx - ax) * f), y: clamp01((ay + (by - ay) * f) * aspect), r });
      t += step;
    }
    carry = len - (t - step);
  }
  return out;
}

/** Index of the heal spot under a point (0..1 of the original), or -1. */
export function spotAt(spots: HealSpotR[], x: number, y: number, aspect: number): number {
  for (let i = spots.length - 1; i >= 0; i--) {
    const sp = spots[i];
    if (Math.hypot(sp.x - x, (sp.y - y) / aspect) <= sp.r) return i;
  }
  return -1;
}

// ---------------------------------------------------------------- copy / paste

export interface Clipboard {
  recipe: Recipe;
  groups: SyncGroup[];
  fromId: string;
}

/** Selected style samples from items: edited photos (non-neutral recipe) or references. */
export function sampleIds(items: { photo: { id: string }; state: { reference: boolean; recipe: Recipe | null; editedAt: string | null } }[], source: "references" | "edits"): string[] {
  if (source === "references") return items.filter((i) => i.state.reference).map((i) => i.photo.id);
  return items.filter((i) => i.state.recipe && i.state.editedAt).map((i) => i.photo.id);
}

// ---------------------------------------------------------------- zoom

/** Render size (long edge, device pixels) for a stage of the given CSS size. */
export function previewEdge(stageW: number, stageH: number, dpr: number, zoom100: boolean, nativeLong: number | null): number {
  if (zoom100) return Math.min(2560, Math.max(512, nativeLong ?? 2560));
  const want = Math.ceil(Math.max(stageW, stageH) * Math.max(1, Math.min(3, dpr || 1)));
  return Math.min(2048, Math.max(256, want));
}

/** Size to show a picture of w x h inside a box, keeping its shape. */
export function fitInto(w: number, h: number, boxW: number, boxH: number): { width: number; height: number } {
  if (!w || !h || !boxW || !boxH) return { width: 0, height: 0 };
  const k = Math.min(boxW / w, boxH / h);
  return { width: Math.max(1, Math.floor(w * k)), height: Math.max(1, Math.floor(h * k)) };
}

/** Keep a pan offset so the picture never leaves a gap bigger than half the stage. */
export function clampPan(px: number, py: number, imgW: number, imgH: number, stageW: number, stageH: number): [number, number] {
  const mx = Math.max(0, (imgW - stageW) / 2), my = Math.max(0, (imgH - stageH) / 2);
  return [Math.min(mx, Math.max(-mx, px)), Math.min(my, Math.max(-my, py))];
}

// ---------------------------------------------------------------- histogram

/**
 * Luminance and red, green, blue histograms of a picture, 64 bins each,
 * scaled so the tallest bin of each is 1 (square-root scaled so small
 * counts still show). Samples at most about 40,000 pixels.
 */
export function histograms(img: RGBAImage): { l: number[]; r: number[]; g: number[]; b: number[] } {
  const n = img.width * img.height;
  const stride = Math.max(1, Math.floor(n / 40000));
  const L = new Array(64).fill(0), R = new Array(64).fill(0), G = new Array(64).fill(0), B = new Array(64).fill(0);
  const d = img.data;
  for (let p = 0; p < n; p += stride) {
    const i = p * 4;
    const r = d[i], g = d[i + 1], b = d[i + 2];
    R[r >> 2]++;
    G[g >> 2]++;
    B[b >> 2]++;
    L[Math.min(255, Math.round(0.2126 * r + 0.7152 * g + 0.0722 * b)) >> 2]++;
  }
  const norm = (a: number[]) => {
    let m = 0;
    for (let i = 0; i < a.length; i++) if (a[i] > m) m = a[i];
    const sm = Math.sqrt(m) || 1;
    return a.map((v) => Math.sqrt(v) / sm);
  };
  return { l: norm(L), r: norm(R), g: norm(G), b: norm(B) };
}
