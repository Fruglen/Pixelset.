// Pixora Photo Editor: image analysis for culling (picking the best photos
// from a shoot).
//
// Pure TypeScript: no DOM, no Node-only APIs, no dependencies. It runs on
// the photographer's own device (browser or Web Worker) and in Node (tests,
// server jobs) on plain RGBA pixels.
//
// What it does, in plain terms:
//   1. computeStats() measures one photo: how bright, how contrasty, how
//      colourful, any colour cast, clipped highlights or shadows, how sharp
//      (overall, in the centre, and in its sharpest area), how noisy, and a
//      small fingerprint (dHash) used to spot near-duplicates.
//   2. exposureIssues() / exposureRecoverable() / blurFlag() turn those
//      numbers into plain problems ("Blown highlights", "Blurry").
//   3. cull() scores a whole set, groups near-duplicates (bursts, same pose),
//      picks the best of each group and sorts every photo into
//      "top", "candidate" or "reject".
//   4. similarTo() finds other photos from the same scene or lighting, so an
//      edit can be copied across them.
//
// Everything is deterministic: the same input always gives the same output.

import type { RGBAImage } from "./types";

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

/** Measurements of one photo. All 0..1 values are fractions of full scale. */
export interface ImageStats {
  /** Size of the original photo (before any internal downscale). */
  width: number;
  height: number;
  /** Mean luminance, 0 (black) .. 1 (white). */
  brightness: number;
  /** Standard deviation of luminance, 0 .. ~0.5. */
  contrast: number;
  /** Mean HSV saturation, 0 (grey) .. 1 (fully saturated). */
  saturation: number;
  /** -1 (blue) .. 1 (red/orange): (R - B) / (R + B) of the channel means. */
  warmth: number;
  /** -1 (magenta) .. 1 (green): (G - (R+B)/2) / (G + (R+B)/2) of the means. */
  tint: number;
  /** Luminance percentiles (1st, 50th = median, 99th), 0..1. */
  p01: number;
  p50: number;
  p99: number;
  /** Fraction of pixels with any channel at 250 or more (blown highlights). */
  clipHigh: number;
  /** Fraction of pixels with luminance at 5/255 or less (crushed shadows). */
  clipLow: number;
  /**
   * Overall sharpness: RMS of the Laplacian (edge strength) on a grey copy
   * no bigger than 512 px on its long edge, scale-normalised so the same
   * picture at half the size gives a similar value.
   */
  sharpness: number;
  /** The same measure over the central 50% of the frame. */
  centerSharpness: number;
  /** The sharpest tile of a 4x4 grid: how sharp the in-focus part is. */
  subjectSharpness: number;
  /** Estimated noise level (grey 0..1 units) from the flattest areas. */
  noise: number;
  /** 64-bit difference hash (dHash) as 16 hex characters. */
  hash: string;
  /** 64-bin luminance histogram, normalised to sum to 1. */
  hist: number[];
  /** Mean red, green and blue, each 0..1. */
  meanRGB: [number, number, number];
}

export type ExposureIssue =
  | "underexposed"
  | "overexposed"
  | "blown highlights"
  | "crushed shadows"
  | "low contrast"
  | "colour cast";

export interface CullInput {
  id: string;
  stats: ImageStats;
  /** Optional face detection results (from a face model, if one ran). */
  faces?: { count: number; eyesClosed: number; faceSharp?: number /* 0..1 */ } | null;
}

export interface CullResult {
  id: string;
  /** Overall quality score, 0..100 (higher is better). */
  score: number;
  tier: "top" | "candidate" | "reject";
  /** Near-duplicate group number (0, 1, 2 ... in order of first appearance). */
  group: number;
  /** True for the best photo in its group (also true for photos on their own). */
  groupBest: boolean;
  /** Short plain-English reasons, e.g. "Sharpest in its group", "Eyes closed". */
  reasons: string[];
}

export interface CullOptions {
  /** 0..100. Higher is stricter: more photos become rejects. */
  sensitivity: number;
  /** How many top picks to choose overall. 0 = automatic (best of each group). */
  topPicks: number;
  /** dHash distance at or below which two photos count as near-duplicates. Default 10. */
  groupThreshold?: number;
}

// ---------------------------------------------------------------------------
// Resampling
// ---------------------------------------------------------------------------

/** Analysis works on at most this many pixels on the long edge (speed). */
const ANALYSIS_MAX_EDGE = 768;
/** Sharpness is measured on a grey copy at most this size. */
const SHARPNESS_MAX_EDGE = 512;

interface AxisPlan {
  starts: Int32Array;
  counts: Int32Array;
  offsets: Int32Array;
  weights: Float64Array;
}

/**
 * For each output position along one axis, which input pixels it covers and
 * how much of each (area averaging, with partial pixels at the edges).
 */
function axisPlan(src: number, dst: number): AxisPlan {
  const scale = src / dst;
  const starts = new Int32Array(dst);
  const counts = new Int32Array(dst);
  const offsets = new Int32Array(dst);
  const weights: number[] = [];
  for (let i = 0; i < dst; i++) {
    const a = i * scale;
    const b = (i + 1) * scale;
    const j0 = Math.min(src - 1, Math.floor(a));
    const j1 = Math.max(j0 + 1, Math.min(src, Math.ceil(b - 1e-9)));
    starts[i] = j0;
    counts[i] = j1 - j0;
    offsets[i] = weights.length;
    let total = 0;
    const first = weights.length;
    for (let j = j0; j < j1; j++) {
      const overlap = Math.max(0, Math.min(b, j + 1) - Math.max(a, j));
      weights.push(overlap);
      total += overlap;
    }
    // Normalise so the weights of each output pixel sum to exactly 1
    // (this is what keeps the mean colour unchanged).
    for (let k = first; k < weights.length; k++) weights[k] = total > 0 ? weights[k] / total : 1 / (j1 - j0);
  }
  return { starts, counts, offsets, weights: Float64Array.from(weights) };
}

/**
 * Area-average resample of an interleaved image with `ch` channels.
 * Done as two passes (horizontal, then vertical) for speed.
 */
function resampleArea(
  src: ArrayLike<number>,
  w: number,
  h: number,
  ch: number,
  dw: number,
  dh: number,
): Float32Array {
  const xp = axisPlan(w, dw);
  const yp = axisPlan(h, dh);

  // Horizontal pass: w x h -> dw x h.
  const tmp = new Float32Array(dw * h * ch);
  for (let y = 0; y < h; y++) {
    const rowIn = y * w * ch;
    const rowOut = y * dw * ch;
    for (let x = 0; x < dw; x++) {
      const start = xp.starts[x];
      const count = xp.counts[x];
      const off = xp.offsets[x];
      const o = rowOut + x * ch;
      for (let k = 0; k < count; k++) {
        const wt = xp.weights[off + k];
        const s = rowIn + (start + k) * ch;
        for (let c = 0; c < ch; c++) tmp[o + c] += wt * src[s + c];
      }
    }
  }

  // Vertical pass: dw x h -> dw x dh.
  const out = new Float32Array(dw * dh * ch);
  const rowLen = dw * ch;
  for (let y = 0; y < dh; y++) {
    const start = yp.starts[y];
    const count = yp.counts[y];
    const off = yp.offsets[y];
    const o = y * rowLen;
    for (let k = 0; k < count; k++) {
      const wt = yp.weights[off + k];
      const s = (start + k) * rowLen;
      for (let i = 0; i < rowLen; i++) out[o + i] += wt * tmp[s + i];
    }
  }
  return out;
}

/**
 * Shrink an image so its long edge is at most `maxEdge` pixels, averaging
 * the area each new pixel covers (a box filter, which keeps the mean colour).
 * Images that are already small enough are returned unchanged (same object).
 */
export function downscale(img: RGBAImage, maxEdge: number): RGBAImage {
  const { width: w, height: h } = img;
  const long = Math.max(w, h);
  if (w <= 0 || h <= 0 || !(maxEdge >= 1) || long <= maxEdge) return img;
  const scale = maxEdge / long;
  const dw = Math.max(1, Math.min(maxEdge, Math.round(w * scale)));
  const dh = Math.max(1, Math.min(maxEdge, Math.round(h * scale)));
  const f = resampleArea(img.data, w, h, 4, dw, dh);
  // Uint8ClampedArray rounds and clamps for us.
  return { width: dw, height: dh, data: new Uint8ClampedArray(f) };
}

// ---------------------------------------------------------------------------
// computeStats
// ---------------------------------------------------------------------------

function emptyStats(width: number, height: number): ImageStats {
  return {
    width,
    height,
    brightness: 0,
    contrast: 0,
    saturation: 0,
    warmth: 0,
    tint: 0,
    p01: 0,
    p50: 0,
    p99: 0,
    clipHigh: 0,
    clipLow: 0,
    sharpness: 0,
    centerSharpness: 0,
    subjectSharpness: 0,
    noise: 0,
    hash: "0000000000000000",
    hist: new Array(64).fill(0),
    meanRGB: [0, 0, 0],
  };
}

/** Value at which a fraction `q` of the pixels are at or below (from a 256-bin histogram). */
function percentile(hist: Uint32Array, total: number, q: number): number {
  const target = Math.max(1, Math.ceil(q * total));
  let cum = 0;
  for (let i = 0; i < 256; i++) {
    cum += hist[i];
    if (cum >= target) return i / 255;
  }
  return 1;
}

interface SharpnessResult {
  sharpness: number;
  centerSharpness: number;
  subjectSharpness: number;
  noise: number;
}

/**
 * Edge strength (Laplacian) measures on a grey image with values 0..1.
 * The 4-neighbour Laplacian is large where brightness changes abruptly
 * (crisp edges) and small where the picture is soft or out of focus.
 */
function measureSharpness(grey: Float32Array, w: number, h: number): SharpnessResult {
  if (w < 3 || h < 3) return { sharpness: 0, centerSharpness: 0, subjectSharpness: 0, noise: 0 };

  // Laplacian for every interior pixel (border pixels stay 0 and are skipped).
  const lap = new Float32Array(w * h);
  for (let y = 1; y < h - 1; y++) {
    const row = y * w;
    for (let x = 1; x < w - 1; x++) {
      const i = row + x;
      lap[i] = 4 * grey[i] - grey[i - 1] - grey[i + 1] - grey[i - w] - grey[i + w];
    }
  }

  // Scale normalisation. For ordinary photos, edges cover a larger share of
  // the pixels in a smaller copy, which raises the RMS by about sqrt(2) per
  // halving. Multiplying by sqrt(longEdge / 512) cancels that, so a photo
  // and its 2x smaller copy score about the same. (Photos bigger than 512 px
  // are always measured at 512 px, so for them the factor is 1.)
  const norm = Math.sqrt(Math.max(w, h) / SHARPNESS_MAX_EDGE);

  const rmsRegion = (x0: number, y0: number, x1: number, y1: number): number => {
    // Interior pixels only.
    const xa = Math.max(1, x0), ya = Math.max(1, y0);
    const xb = Math.min(w - 1, x1), yb = Math.min(h - 1, y1);
    let acc = 0;
    let n = 0;
    for (let y = ya; y < yb; y++) {
      const row = y * w;
      for (let x = xa; x < xb; x++) {
        const v = lap[row + x];
        acc += v * v;
        n++;
      }
    }
    return n > 0 ? Math.sqrt(acc / n) * norm : 0;
  };

  const sharpness = rmsRegion(0, 0, w, h);
  const centerSharpness = rmsRegion(Math.floor(w / 4), Math.floor(h / 4), Math.ceil((3 * w) / 4), Math.ceil((3 * h) / 4));

  // Sharpest tile of a 4x4 grid: in a portrait with a blurred background,
  // the face tile is sharp even though the frame as a whole is soft.
  let subjectSharpness = 0;
  for (let ty = 0; ty < 4; ty++) {
    for (let tx = 0; tx < 4; tx++) {
      const v = rmsRegion(
        Math.floor((tx * w) / 4),
        Math.floor((ty * h) / 4),
        Math.floor(((tx + 1) * w) / 4),
        Math.floor(((ty + 1) * h) / 4),
      );
      if (v > subjectSharpness) subjectSharpness = v;
    }
  }

  // Noise: look only at the flattest 8x8 blocks (lowest quarter by local
  // spread), where any Laplacian response is mostly noise rather than detail.
  // For random noise with standard deviation s, the Laplacian has standard
  // deviation s*sqrt(20); the median absolute value of a normal variable is
  // 0.6745 x its standard deviation (hence the 1.4826 factor).
  const B = 8;
  const bw = Math.floor((w - 2) / B);
  const bh = Math.floor((h - 2) / B);
  let noise = 0;
  if (bw > 0 && bh > 0) {
    const spread = new Float64Array(bw * bh);
    for (let by = 0; by < bh; by++) {
      for (let bx = 0; bx < bw; bx++) {
        let s = 0, s2 = 0;
        for (let y = 1 + by * B; y < 1 + (by + 1) * B; y++) {
          for (let x = 1 + bx * B; x < 1 + (bx + 1) * B; x++) {
            const v = grey[y * w + x];
            s += v;
            s2 += v * v;
          }
        }
        const m = s / (B * B);
        spread[by * bw + bx] = Math.max(0, s2 / (B * B) - m * m);
      }
    }
    const sorted = Float64Array.from(spread).sort();
    const cutoff = sorted[Math.floor((sorted.length - 1) * 0.25)];
    const values: number[] = [];
    for (let by = 0; by < bh; by++) {
      for (let bx = 0; bx < bw; bx++) {
        if (spread[by * bw + bx] > cutoff) continue;
        for (let y = 1 + by * B; y < 1 + (by + 1) * B; y++) {
          for (let x = 1 + bx * B; x < 1 + (bx + 1) * B; x++) values.push(Math.abs(lap[y * w + x]));
        }
      }
    }
    if (values.length > 0) {
      values.sort((a, b) => a - b);
      const med = values[Math.floor(values.length / 2)];
      noise = (med * 1.4826) / Math.sqrt(20);
    }
  }

  return { sharpness, centerSharpness, subjectSharpness, noise };
}

/** 64-bit dHash: is each cell of a 9x8 grey thumbnail darker than its right neighbour? */
function dHash(grey: Float32Array, w: number, h: number): string {
  const t = resampleArea(grey, w, h, 1, 9, 8);
  let hex = "";
  for (let y = 0; y < 8; y++) {
    // Two hex characters (8 bits) per row, first column = most significant bit.
    let byte = 0;
    for (let x = 0; x < 8; x++) {
      const bit = t[y * 9 + x] < t[y * 9 + x + 1] ? 1 : 0;
      byte = (byte << 1) | bit;
    }
    hex += byte.toString(16).padStart(2, "0");
  }
  return hex;
}

/**
 * Measure one photo. Photos bigger than 768 px on the long edge are first
 * shrunk to 768 px (area average), which keeps this fast on big files.
 */
export function computeStats(input: RGBAImage): ImageStats {
  if (input.width <= 0 || input.height <= 0) return emptyStats(Math.max(0, input.width), Math.max(0, input.height));
  const img = downscale(input, ANALYSIS_MAX_EDGE);
  const { width: w, height: h, data } = img;
  const n = w * h;

  const grey = new Float32Array(n); // luminance 0..1
  const lumaHist = new Uint32Array(256);
  const hist64 = new Float64Array(64);
  let sumR = 0, sumG = 0, sumB = 0;
  let sumL = 0, sumL2 = 0, sumSat = 0;
  let clipHi = 0, clipLo = 0;

  for (let i = 0, p = 0; i < n; i++, p += 4) {
    const r = data[p], g = data[p + 1], b = data[p + 2];
    // Rec. 709 luminance on the stored (gamma-encoded) values.
    const L = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    grey[i] = L / 255;
    sumR += r;
    sumG += g;
    sumB += b;
    sumL += L;
    sumL2 += L * L;
    const mx = r > g ? (r > b ? r : b) : g > b ? g : b;
    const mn = r < g ? (r < b ? r : b) : g < b ? g : b;
    if (mx > 0) sumSat += (mx - mn) / mx;
    if (r >= 250 || g >= 250 || b >= 250) clipHi++;
    if (L <= 5) clipLo++;
    const li = Math.min(255, Math.round(L));
    lumaHist[li]++;
    hist64[li >> 2]++;
  }

  const mR = sumR / n / 255, mG = sumG / n / 255, mB = sumB / n / 255;
  const meanL = sumL / n;
  const varL = Math.max(0, sumL2 / n - meanL * meanL);
  const rb = mR + mB;
  const half = (mR + mB) / 2;

  // Grey copy for sharpness and the hash, at most 512 px on the long edge.
  let gw = w, gh = h, g = grey;
  const long = Math.max(w, h);
  if (long > SHARPNESS_MAX_EDGE) {
    const s = SHARPNESS_MAX_EDGE / long;
    gw = Math.max(1, Math.round(w * s));
    gh = Math.max(1, Math.round(h * s));
    g = resampleArea(grey, w, h, 1, gw, gh);
  }
  const sharp = measureSharpness(g, gw, gh);

  return {
    width: input.width,
    height: input.height,
    brightness: meanL / 255,
    contrast: Math.sqrt(varL) / 255,
    saturation: sumSat / n,
    warmth: rb > 0 ? (mR - mB) / rb : 0,
    tint: mG + half > 0 ? (mG - half) / (mG + half) : 0,
    p01: percentile(lumaHist, n, 0.01),
    p50: percentile(lumaHist, n, 0.5),
    p99: percentile(lumaHist, n, 0.99),
    clipHigh: clipHi / n,
    clipLow: clipLo / n,
    sharpness: sharp.sharpness,
    centerSharpness: sharp.centerSharpness,
    subjectSharpness: sharp.subjectSharpness,
    noise: sharp.noise,
    hash: dHash(g, gw, gh),
    hist: Array.from(hist64, (v) => v / n),
    meanRGB: [mR, mG, mB],
  };
}

// ---------------------------------------------------------------------------
// Hash distance and histogram similarity
// ---------------------------------------------------------------------------

const NIBBLE_BITS = [0, 1, 1, 2, 1, 2, 2, 3, 1, 2, 2, 3, 2, 3, 3, 4];

/** Number of differing bits between two hex dHashes (0 = identical, 64 = opposite). */
export function hashDistance(a: string, b: string): number {
  const n = Math.min(a.length, b.length, 16);
  let d = 0;
  for (let i = 0; i < n; i++) {
    const x = parseInt(a[i], 16);
    const y = parseInt(b[i], 16);
    if (Number.isNaN(x) || Number.isNaN(y)) d += 4;
    else d += NIBBLE_BITS[x ^ y];
  }
  // Missing characters count as fully different.
  d += 4 * (16 - n);
  return Math.min(64, d);
}

/** Histogram intersection: 1 = identical tonal distribution, 0 = no overlap. */
function histIntersection(a: number[], b: number[]): number {
  const n = Math.min(a.length, b.length);
  let s = 0;
  for (let i = 0; i < n; i++) s += Math.min(a[i], b[i]);
  return s;
}

// ---------------------------------------------------------------------------
// Exposure and blur
// ---------------------------------------------------------------------------

/** Plain exposure problems, in a fixed order. An empty list means none found. */
export function exposureIssues(s: ImageStats): ExposureIssue[] {
  const out: ExposureIssue[] = [];
  // Dark overall, and even the brightest parts are not bright.
  if (s.brightness < 0.12 || (s.brightness < 0.22 && s.p99 < 0.75)) out.push("underexposed");
  // Bright overall, and even the darkest parts are light.
  if (s.brightness > 0.85 || (s.brightness > 0.75 && s.p01 > 0.3)) out.push("overexposed");
  if (s.clipHigh > 0.02) out.push("blown highlights");
  if (s.clipLow > 0.05) out.push("crushed shadows");
  if (s.contrast < 0.06 || s.p99 - s.p01 < 0.3) out.push("low contrast");
  // A cast only matters where there is colour to judge. In near-black or
  // near-white frames the colour ratios swing wildly on tiny differences.
  if (s.brightness > 0.15 && s.brightness < 0.9 && (Math.abs(s.warmth) > 0.2 || Math.abs(s.tint) > 0.12)) {
    out.push("colour cast");
  }
  return out;
}

/**
 * Can editing bring the exposure back? No when too much is clipped to pure
 * white (over ~8%) or pure black (over ~12%), or the frame is almost entirely
 * black or white.
 */
export function exposureRecoverable(s: ImageStats): boolean {
  return !(s.clipHigh > 0.08 || s.clipLow > 0.12 || s.brightness < 0.08 || s.brightness > 0.92);
}

/** Below this subject sharpness a photo is blurry whatever the rest of the set is like. */
const ABSOLUTE_BLUR_FLOOR = 0.006;
/** A photo whose sharpest part is under this share of the set's median is flagged. */
const RELATIVE_BLUR_RATIO = 0.5;

/**
 * True when the sharpest part of the photo is well below the typical photo
 * in the set (under half the set median), or so soft it is blurry anyway.
 */
export function blurFlag(s: ImageStats, setMedianSharpness: number): boolean {
  if (s.subjectSharpness < ABSOLUTE_BLUR_FLOOR) return true;
  return setMedianSharpness > 0 && s.subjectSharpness < RELATIVE_BLUR_RATIO * setMedianSharpness;
}

// ---------------------------------------------------------------------------
// Culling
// ---------------------------------------------------------------------------

function median(values: number[]): number {
  if (values.length === 0) return 0;
  const v = [...values].sort((a, b) => a - b);
  const m = v.length >> 1;
  return v.length % 2 ? v[m] : (v[m - 1] + v[m]) / 2;
}

const clampN = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v);

/** Points taken off photos that are not the best of their duplicate group. */
const DUPLICATE_PENALTY = 8;

/**
 * Score below which a photo is a reject. Sensitivity 0 rejects nothing on
 * score alone (only hard failures), 50 rejects below 38, 100 below 60.
 */
export function rejectThreshold(sensitivity: number): number {
  const s = clampN(Number.isFinite(sensitivity) ? sensitivity : 50, 0, 100);
  return s <= 50 ? (38 * s) / 50 : 38 + (22 * (s - 50)) / 50;
}

interface Scored {
  index: number;
  raw: number;
  score: number;
  hardFail: boolean;
  blurry: boolean;
  reasons: string[];
  group: number;
}

/** Union-find: near-duplicate chains (A~B and B~C puts A, B, C together). */
function groupByHash(stats: ImageStats[], threshold: number): number[] {
  const n = stats.length;
  const parent = Array.from({ length: n }, (_, i) => i);
  const find = (i: number): number => {
    while (parent[i] !== i) {
      parent[i] = parent[parent[i]];
      i = parent[i];
    }
    return i;
  };
  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      if (hashDistance(stats[i].hash, stats[j].hash) <= threshold) {
        const a = find(i), b = find(j);
        // Keep the lower index as root so numbering is stable.
        if (a !== b) parent[Math.max(a, b)] = Math.min(a, b);
      }
    }
  }
  // Number groups 0, 1, 2 ... in order of their first photo.
  const label = new Map<number, number>();
  return Array.from({ length: n }, (_, i) => {
    const r = find(i);
    if (!label.has(r)) label.set(r, label.size);
    return label.get(r)!;
  });
}

/**
 * Score, group and sort a set of photos into top picks, candidates and rejects.
 * Results come back in the same order as `items`.
 */
export function cull(items: CullInput[], opts: CullOptions): CullResult[] {
  const n = items.length;
  if (n === 0) return [];
  const sensitivity = clampN(Number.isFinite(opts.sensitivity) ? opts.sensitivity : 50, 0, 100);
  const topPicks = Math.max(0, Math.floor(Number.isFinite(opts.topPicks) ? opts.topPicks : 0));
  const groupThreshold = opts.groupThreshold ?? 10;

  const stats = items.map((it) => it.stats);
  const setMedian = median(stats.map((s) => s.subjectSharpness));
  const groups = groupByHash(stats, groupThreshold);

  // 1. Score each photo on its own merits (relative to the set for sharpness).
  const scored: Scored[] = items.map((it, index) => {
    const s = it.stats;
    const reasons: string[] = [];

    // Sharpness (0..45): relative to the set median, on a log scale.
    // Same as the median = 30, twice as sharp = 45, half as sharp = 15.
    let rel: number;
    if (setMedian > 0) rel = s.subjectSharpness / setMedian;
    else rel = s.subjectSharpness > 0 ? 4 : 0;
    const sharpPart = rel > 0 ? clampN(30 + 15 * Math.log2(rel), 0, 45) : 0;

    // Exposure (0..25): best near middle grey, minus clipping.
    let exposurePart = 25 * Math.max(0, 1 - Math.abs(s.brightness - 0.47) * 2.2);
    exposurePart -= Math.min(10, s.clipHigh * 150);
    exposurePart -= Math.min(8, s.clipLow * 80);

    // Contrast (0..12).
    const contrastPart = Math.min(12, s.contrast * 50);

    let raw = 8 + sharpPart + exposurePart + contrastPart;

    const blurryBySharpness = blurFlag(s, setMedian);
    const faces = it.faces && it.faces.count > 0 ? it.faces : null;
    const faceSoft = faces?.faceSharp != null && faces.faceSharp < 0.2;
    const blurry = blurryBySharpness || faceSoft;
    if (blurry) {
      raw -= 10;
      reasons.push(faceSoft && !blurryBySharpness ? "Face out of focus" : "Blurry");
    } else if (rel >= 1.4) {
      reasons.push("Sharp focus");
    }

    // Faces: closed eyes are a big penalty, a sharp face a bonus.
    let eyesClosed = false;
    if (faces) {
      const closed = clampN(faces.eyesClosed, 0, faces.count);
      if (closed > 0) {
        eyesClosed = true;
        raw -= 40 + 20 * (closed / faces.count);
        reasons.push("Eyes closed");
      }
      if (faces.faceSharp != null) raw += 10 * clampN(faces.faceSharp, 0, 1);
    }

    // Exposure problems in plain words.
    const issues = exposureIssues(s);
    const recoverable = exposureRecoverable(s);
    for (const issue of issues) {
      if (issue === "colour cast") raw -= 3;
      if (issue === "low contrast") continue; // already reflected in the contrast points
      reasons.push(issue[0].toUpperCase() + issue.slice(1));
    }
    if (issues.includes("low contrast")) reasons.push("Low contrast");
    if (!recoverable) {
      raw -= 20;
      reasons.push("Exposure can't be recovered");
    }

    // Hard failures are rejects at any sensitivity.
    const blank = s.brightness < 0.03 || s.brightness > 0.97;
    if (blank) reasons.push("Blank frame");
    const hardFail = (eyesClosed && blurry) || (blurry && !recoverable) || blank;

    raw = clampN(raw, 0, 100);
    return { index, raw, score: raw, hardFail, blurry, reasons, group: groups[index] };
  });

  // 2. Best of each group: no hard failure first, then highest score, then
  //    sharpest, then earliest in the input.
  const members = new Map<number, Scored[]>();
  for (const sc of scored) {
    const list = members.get(sc.group);
    if (list) list.push(sc);
    else members.set(sc.group, [sc]);
  }
  const best = new Set<number>();
  for (const list of Array.from(members.values())) {
    const ordered = [...list].sort(
      (a, b) =>
        Number(a.hardFail) - Number(b.hardFail) ||
        b.raw - a.raw ||
        stats[b.index].subjectSharpness - stats[a.index].subjectSharpness ||
        a.index - b.index,
    );
    const winner = ordered[0];
    best.add(winner.index);
    if (list.length > 1) {
      const sharpest = Math.max(...list.map((m) => stats[m.index].subjectSharpness));
      winner.reasons.unshift(
        stats[winner.index].subjectSharpness >= sharpest ? "Sharpest in its group" : "Best of its group",
      );
      for (const m of list) {
        if (m === winner) continue;
        m.score = Math.max(0, m.raw - DUPLICATE_PENALTY);
        m.reasons.unshift("Weaker duplicate");
      }
    }
  }

  // 3. Rejects: hard failures, or a score under the sensitivity threshold.
  const threshold = rejectThreshold(sensitivity);
  const isReject = scored.map((sc) => sc.hardFail || sc.score < threshold);

  // 4. Top picks.
  const tops = new Set<number>();
  if (topPicks === 0) {
    // Automatic: the best of each group, unless it is a reject.
    best.forEach((i) => {
      if (!isReject[i]) tops.add(i);
    });
  } else {
    // Rank within each group among the keepers (0 = best, 1 = second ...),
    // then take one per group first, then second-bests, and so on.
    const rank = new Map<number, number>();
    for (const list of Array.from(members.values())) {
      const keepers = list
        .filter((m) => !isReject[m.index])
        .sort((a, b) => b.score - a.score || a.index - b.index);
      keepers.forEach((m, r) => rank.set(m.index, r));
    }
    const order = scored
      .filter((sc) => !isReject[sc.index])
      .sort((a, b) => rank.get(a.index)! - rank.get(b.index)! || b.score - a.score || a.index - b.index);
    for (const sc of order.slice(0, topPicks)) tops.add(sc.index);
  }

  return scored.map((sc) => {
    const reject = isReject[sc.index];
    const tier: CullResult["tier"] = reject ? "reject" : tops.has(sc.index) ? "top" : "candidate";
    const reasons = [...sc.reasons];
    if (tier === "top") reasons.unshift("Top pick");
    if (reject && !sc.hardFail && reasons.length === 0) reasons.push("Lower quality than the rest");
    return {
      id: items[sc.index].id,
      score: Math.round(sc.score),
      tier,
      group: sc.group,
      groupBest: best.has(sc.index),
      reasons,
    };
  });
}

// ---------------------------------------------------------------------------
// Similar photos
// ---------------------------------------------------------------------------

/**
 * Photos that look like the same scene or lighting as `target`: either a
 * close fingerprint (hash distance 20 or less), or close brightness, close
 * warmth and a matching tonal histogram (intersection 0.8 or more).
 * Most similar first, at most `max` ids. A photo whose stats object is the
 * target itself is skipped.
 */
export function similarTo(
  target: ImageStats,
  others: { id: string; stats: ImageStats }[],
  max = 30,
): string[] {
  const found: { id: string; sim: number; index: number }[] = [];
  others.forEach((o, index) => {
    if (o.stats === target) return;
    const d = hashDistance(target.hash, o.stats.hash);
    const hi = histIntersection(target.hist, o.stats.hist);
    const dBright = Math.abs(target.brightness - o.stats.brightness);
    const dWarm = Math.abs(target.warmth - o.stats.warmth);
    const lightingMatch = dBright <= 0.08 && dWarm <= 0.08 && hi >= 0.8;
    if (d > 20 && !lightingMatch) return;
    // Higher is more similar: mix of fingerprint, histogram and light/colour.
    const sim = 0.45 * (1 - d / 64) + 0.35 * hi + 0.2 * Math.max(0, 1 - 4 * dBright - 4 * dWarm);
    found.push({ id: o.id, sim, index });
  });
  found.sort((a, b) => b.sim - a.sim || a.index - b.index);
  return found.slice(0, Math.max(0, max)).map((f) => f.id);
}
