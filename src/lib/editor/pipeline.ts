// Pixora Photo Editor: the render pipeline.
//
// renderRecipe() turns an original photo plus a recipe (recipe.ts) into the
// edited picture. It is pure TypeScript, so the browser preview, the Web
// Worker, the local export, gallery delivery and the tests all run the same
// code and get the same result.
//
// Order of work (all in the original photo's own frame, then geometry last):
//   1. optional downscale (preview), heal spots
//   2. linear light: white balance, exposure, lens vignetting correction
//   3. tone: dehaze, clarity and texture, blacks/whites, highlights/shadows,
//      contrast, tone curve
//   4. colour: vibrance, saturation, HSL, colour grading, channel curves, B&W
//   5. masks with their own local adjustments
//   6. detail: defringe, noise reduction, sharpening
//   7. geometry: lens distortion, rotate, flip, straighten, crop
//   8. effects on the final frame: vignette, grain
//
// Blur radii are fractions of the photo's long edge, so the small preview
// and the full size export look the same.

import type { FloatMap, RGBAImage } from "./types";
import { HSL_BANDS, HSL_BAND_HUE, type CurvePoint, type Mask, type Recipe } from "./recipe";
import { downscale } from "./analysis";
import { applyHeal } from "./heal";
import { skyMask } from "./sky";
import { rasterizeMask } from "./masks";

export interface RenderOptions {
  /** Downscale the original to this long edge first (preview). */
  maxEdge?: number | null;
  /** Show the whole rotated frame (used while the crop tool is open). */
  ignoreCrop?: boolean;
  /** Stored AI mask pictures by mask id (any size). */
  aiMasks?: Record<string, FloatMap | null | undefined>;
  /** Skip the slow detail passes (while a slider is being dragged). */
  fast?: boolean;
}

// ---------------------------------------------------------------- colour maths

const DEC = new Float32Array(256); // sRGB byte -> linear
for (let i = 0; i < 256; i++) {
  const c = i / 255;
  DEC[i] = c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
}
const ENC_N = 4096;
const ENC = new Float32Array(ENC_N + 1); // linear 0..1 -> sRGB 0..1
for (let i = 0; i <= ENC_N; i++) {
  const c = i / ENC_N;
  ENC[i] = c <= 0.0031308 ? c * 12.92 : 1.055 * Math.pow(c, 1 / 2.4) - 0.055;
}
/** Linear light to display value. Values above 1 (blown by exposure) are kept above 1, compressed, so the highlights slider can bring them back. */
function encode(x: number): number {
  if (x <= 0) return 0;
  if (x >= 1) return 1 + Math.log2(x) * 0.25;
  const f = x * ENC_N;
  const i = f | 0;
  return ENC[i] + (ENC[i + 1] - ENC[i]) * (f - i);
}

const luma = (r: number, g: number, b: number) => 0.2126 * r + 0.7152 * g + 0.0722 * b;
const sat01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);
const smooth = (t: number) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));

/** Monotone cubic interpolation through curve points, as a 256-entry 0..1 table. */
export function curveLut(points: CurvePoint[]): Float32Array {
  const lut = new Float32Array(256);
  const pts = points.length >= 2 ? points : [[0, 0], [255, 255]];
  const n = pts.length;
  const xs = pts.map((p) => p[0]);
  const ys = pts.map((p) => p[1]);
  const d: number[] = [];
  for (let i = 0; i < n - 1; i++) d.push((ys[i + 1] - ys[i]) / Math.max(1e-6, xs[i + 1] - xs[i]));
  const m: number[] = new Array(n);
  m[0] = d[0];
  m[n - 1] = d[n - 2];
  for (let i = 1; i < n - 1; i++) m[i] = d[i - 1] * d[i] <= 0 ? 0 : (d[i - 1] + d[i]) / 2;
  for (let i = 0; i < n - 1; i++) {
    if (d[i] === 0) {
      m[i] = 0;
      m[i + 1] = 0;
      continue;
    }
    const a = m[i] / d[i], b = m[i + 1] / d[i];
    const s = a * a + b * b;
    if (s > 9) {
      const t = 3 / Math.sqrt(s);
      m[i] = t * a * d[i];
      m[i + 1] = t * b * d[i];
    }
  }
  for (let x = 0; x < 256; x++) {
    let y: number;
    if (x <= xs[0]) y = ys[0];
    else if (x >= xs[n - 1]) y = ys[n - 1];
    else {
      let k = 0;
      while (k < n - 2 && x > xs[k + 1]) k++;
      const h = xs[k + 1] - xs[k];
      const t = (x - xs[k]) / h;
      const t2 = t * t, t3 = t2 * t;
      y = (2 * t3 - 3 * t2 + 1) * ys[k] + (t3 - 2 * t2 + t) * h * m[k] + (-2 * t3 + 3 * t2) * ys[k + 1] + (t3 - t2) * h * m[k + 1];
    }
    lut[x] = sat01(y / 255);
  }
  return lut;
}

const lutAt = (lut: Float32Array, v: number) => {
  const f = sat01(v) * 255;
  const i = f | 0;
  return i >= 255 ? lut[255] : lut[i] + (lut[i + 1] - lut[i]) * (f - i);
};

const isLine = (c: CurvePoint[]) => c.length === 2 && c[0][0] === 0 && c[0][1] === 0 && c[1][0] === 255 && c[1][1] === 255;

/**
 * The global tone curve from the Basics sliders and the RGB curve, as a
 * table over display values 0..1.5 (values above 1 are recoverable highlights).
 */
export function toneLut(r: Recipe): Float32Array {
  const N = 1536;
  const lut = new Float32Array(N + 1);
  const curve = isLine(r.curves.rgb) ? null : curveLut(r.curves.rgb);
  const wp = 1 - 0.18 * (r.whites / 100); // whites up: white point comes down (brighter)
  const bp = -0.08 * (r.blacks / 100); // blacks up: black point goes below zero (lifted)
  const hi = r.highlights / 100;
  const sh = r.shadows / 100;
  const ct = r.contrast / 100;
  for (let i = 0; i <= N; i++) {
    let x = (i / N) * 1.5;
    x = (x - bp) / (wp - bp);
    // Highlights: bend the top half. At -100 a value 1.5 (blown) lands on 1.0.
    const th = Math.max(0, x - 0.5);
    x = x + hi * th * th * 0.5;
    // Shadows: a bump over the dark half.
    if (x < 0.6 && x > 0) x = x + sh * 0.2 * Math.sin((Math.PI * x) / 0.6);
    // Contrast: an S around mid grey.
    if (x > 0 && x < 1) x = x + ct * 0.6 * (x - 0.5) * (1 - Math.abs(2 * x - 1));
    x = sat01(x);
    if (curve) x = lutAt(curve, x);
    lut[i] = x;
  }
  return lut;
}

const toneAt = (lut: Float32Array, v: number) => {
  const f = (v <= 0 ? 0 : v >= 1.5 ? 1.5 : v) * (1536 / 1.5);
  const i = f | 0;
  return i >= 1536 ? lut[1536] : lut[i] + (lut[i + 1] - lut[i]) * (f - i);
};

/** RGB 0..1 of a pure hue (degrees), used for colour grading tints. */
function hueRgb(h: number): [number, number, number] {
  const hh = (((h % 360) + 360) % 360) / 60;
  const x = 1 - Math.abs((hh % 2) - 1);
  const [r, g, b] = hh < 1 ? [1, x, 0] : hh < 2 ? [x, 1, 0] : hh < 3 ? [0, 1, x] : hh < 4 ? [0, x, 1] : hh < 5 ? [x, 0, 1] : [1, 0, x];
  return [r, g, b];
}

// ---------------------------------------------------------------- blur

/** Approximate gaussian blur (three box passes) of one float plane, radius in pixels. */
export function blurPlane(src: Float32Array, w: number, h: number, radius: number): Float32Array {
  const r = Math.max(1, Math.round(radius / 1.7));
  let a = Float32Array.from(src);
  let b = new Float32Array(src.length);
  for (let pass = 0; pass < 3; pass++) {
    boxH(a, b, w, h, r);
    boxV(b, a, w, h, r);
  }
  return a;
  function boxH(s: Float32Array, d: Float32Array, W: number, H: number, R: number) {
    const inv = 1 / (2 * R + 1);
    for (let y = 0; y < H; y++) {
      const row = y * W;
      let acc = s[row] * (R + 1);
      for (let x = 1; x <= R; x++) acc += s[row + Math.min(W - 1, x)];
      for (let x = 0; x < W; x++) {
        d[row + x] = acc * inv;
        acc += s[row + Math.min(W - 1, x + R + 1)] - s[row + Math.max(0, x - R)];
      }
    }
  }
  function boxV(s: Float32Array, d: Float32Array, W: number, H: number, R: number) {
    const inv = 1 / (2 * R + 1);
    for (let x = 0; x < W; x++) {
      let acc = s[x] * (R + 1);
      for (let y = 1; y <= R; y++) acc += s[Math.min(H - 1, y) * W + x];
      for (let y = 0; y < H; y++) {
        d[y * W + x] = acc * inv;
        acc += s[Math.min(H - 1, y + R + 1) * W + x] - s[Math.max(0, y - R) * W + x];
      }
    }
  }
  // (b is swapped into a by the passes above)
  void b;
}

// ---------------------------------------------------------------- geometry

export interface FrameInfo {
  /** Size of the rotated frame before crop. */
  frameW: number;
  frameH: number;
  /** Size of the output (after crop). */
  outW: number;
  outH: number;
}

export function frameInfo(w: number, h: number, r: Recipe, ignoreCrop = false): FrameInfo {
  const swap = r.geo.rotate90 % 2 === 1;
  const frameW = swap ? h : w;
  const frameH = swap ? w : h;
  const c = !ignoreCrop && r.geo.crop ? r.geo.crop : { x: 0, y: 0, w: 1, h: 1 };
  return { frameW, frameH, outW: Math.max(1, Math.round(c.w * frameW)), outH: Math.max(1, Math.round(c.h * frameH)) };
}

/**
 * Map an output pixel back to the source pixel it samples. Exported so the
 * editor can turn a tap on the preview into original-photo coordinates
 * (for heal spots and masks).
 */
export function makeInverseMap(w: number, h: number, r: Recipe, ignoreCrop = false) {
  const { frameW, frameH } = frameInfo(w, h, r, ignoreCrop);
  const c = !ignoreCrop && r.geo.crop ? r.geo.crop : { x: 0, y: 0, w: 1, h: 1 };
  const theta = (r.geo.straighten * Math.PI) / 180;
  const cos = Math.abs(Math.cos(theta)), sin = Math.abs(Math.sin(theta));
  const zoom = Math.max((frameW * cos + frameH * sin) / frameW, (frameW * sin + frameH * cos) / frameH);
  const k = (r.lens.distortion / 100) * 0.25;
  const distZoom = k > 0 ? 1 / (1 + k) : 1;
  const total = (r.geo.rotate90 * Math.PI) / 2 + theta;
  const ca = Math.cos(-total), sa = Math.sin(-total);
  const fx = r.geo.flipH ? -1 : 1, fy = r.geo.flipV ? -1 : 1;
  const halfDiag = Math.sqrt(w * w + h * h) / 2;
  const ox = c.x * frameW, oy = c.y * frameH;
  return (outX: number, outY: number): [number, number] => {
    const u = ox + outX - frameW / 2;
    const v = oy + outY - frameH / 2;
    // undo rotation, then zoom, then flip
    let sx = (u * ca - v * sa) / zoom;
    let sy = (u * sa + v * ca) / zoom;
    sx *= fx;
    sy *= fy;
    if (k !== 0) {
      sx *= distZoom;
      sy *= distZoom;
      const rn2 = (sx * sx + sy * sy) / (halfDiag * halfDiag);
      const s = 1 + k * rn2;
      sx *= s;
      sy *= s;
    }
    return [sx + w / 2, sy + h / 2];
  };
}

/** Forward map: source pixel to output pixel (inverse of makeInverseMap, ignoring lens distortion). */
export function makeForwardMap(w: number, h: number, r: Recipe, ignoreCrop = false) {
  const { frameW, frameH } = frameInfo(w, h, r, ignoreCrop);
  const c = !ignoreCrop && r.geo.crop ? r.geo.crop : { x: 0, y: 0, w: 1, h: 1 };
  const theta = (r.geo.straighten * Math.PI) / 180;
  const cos = Math.abs(Math.cos(theta)), sin = Math.abs(Math.sin(theta));
  const zoom = Math.max((frameW * cos + frameH * sin) / frameW, (frameW * sin + frameH * cos) / frameH);
  const total = (r.geo.rotate90 * Math.PI) / 2 + theta;
  const ca = Math.cos(total), sa = Math.sin(total);
  const fx = r.geo.flipH ? -1 : 1, fy = r.geo.flipV ? -1 : 1;
  return (srcX: number, srcY: number): [number, number] => {
    const sx = (srcX - w / 2) * fx * zoom;
    const sy = (srcY - h / 2) * fy * zoom;
    const u = sx * ca - sy * sa;
    const v = sx * sa + sy * ca;
    return [u + frameW / 2 - c.x * frameW, v + frameH / 2 - c.y * frameH];
  };
}

function resample(src: RGBAImage, r: Recipe, ignoreCrop: boolean): RGBAImage {
  const { width: w, height: h, data } = src;
  const g = r.geo;
  const plain = !g.rotate90 && !g.flipH && !g.flipV && !g.straighten && (!g.crop || ignoreCrop) && !r.lens.distortion;
  if (plain) return src;
  const { outW, outH } = frameInfo(w, h, r, ignoreCrop);
  const inv = makeInverseMap(w, h, r, ignoreCrop);
  const out = new Uint8ClampedArray(outW * outH * 4);
  for (let y = 0; y < outH; y++) {
    for (let x = 0; x < outW; x++) {
      const [sxf, syf] = inv(x + 0.5, y + 0.5);
      const fx = Math.min(w - 1, Math.max(0, sxf - 0.5));
      const fy = Math.min(h - 1, Math.max(0, syf - 0.5));
      const x0 = fx | 0, y0 = fy | 0;
      const x1 = Math.min(w - 1, x0 + 1), y1 = Math.min(h - 1, y0 + 1);
      const tx = fx - x0, ty = fy - y0;
      const i00 = (y0 * w + x0) * 4, i10 = (y0 * w + x1) * 4, i01 = (y1 * w + x0) * 4, i11 = (y1 * w + x1) * 4;
      const o = (y * outW + x) * 4;
      for (let ch = 0; ch < 4; ch++) {
        const top = data[i00 + ch] + (data[i10 + ch] - data[i00 + ch]) * tx;
        const bot = data[i01 + ch] + (data[i11 + ch] - data[i01 + ch]) * tx;
        out[o + ch] = top + (bot - top) * ty;
      }
    }
  }
  return { width: outW, height: outH, data: out };
}

// ---------------------------------------------------------------- render

/** Is any local adjustment on this mask set? */
function maskActive(m: Mask) {
  if (m.hidden || m.opacity <= 0) return false;
  const a = m.adjust;
  return !!(a.exposure || a.contrast || a.highlights || a.shadows || a.temp || a.tint || a.saturation || a.clarity || a.dehaze || a.sharpness);
}

/** Small deterministic hash noise 0..1 for grain. */
function hash2(x: number, y: number) {
  let n = (x * 374761393 + y * 668265263) | 0;
  n = Math.imul(n ^ (n >>> 13), 1274126177);
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
}

export function renderRecipe(original: RGBAImage, r: Recipe, opts: RenderOptions = {}): RGBAImage {
  let img = opts.maxEdge ? downscale(original, opts.maxEdge) : original;
  if (r.heal.length) img = applyHeal(img, r.heal);
  const W = img.width, H = img.height, N = W * H;
  const long = Math.max(W, H);
  const src = img.data;

  // Planar working buffers in display values (0..1, highlights may go to 1.5).
  const R = new Float32Array(N), G = new Float32Array(N), B = new Float32Array(N);

  // ---- 1. linear light: white balance, exposure, lens vignetting correction
  const t = r.temp / 100, tn = r.tint / 100;
  const wr = (1 + 0.28 * t) * (1 + 0.08 * tn);
  const wg = 1 - 0.18 * tn;
  const wb = (1 - 0.28 * t) * (1 + 0.08 * tn);
  const ev = Math.pow(2, r.exposure);
  const lv = r.lens.vignetting / 100;
  const cx = W / 2, cy = H / 2, hd2 = (W * W + H * H) / 4;
  for (let y = 0, i = 0; y < H; y++) {
    const dy = y + 0.5 - cy;
    for (let x = 0; x < W; x++, i++) {
      const o = i * 4;
      let k = ev;
      if (lv) {
        const dx = x + 0.5 - cx;
        k *= 1 + lv * 0.9 * ((dx * dx + dy * dy) / hd2);
      }
      R[i] = encode(DEC[src[o]] * wr * k);
      G[i] = encode(DEC[src[o + 1]] * wg * k);
      B[i] = encode(DEC[src[o + 2]] * wb * k);
    }
  }

  // Shared luminance blurs for clarity, texture, dehaze (computed once, only when needed).
  const activeMasks = r.masks.filter(maskActive);
  const needClarity = r.clarity !== 0 || activeMasks.some((m) => m.adjust.clarity);
  const needTexture = r.texture !== 0;
  const needHaze = r.dehaze !== 0 || activeMasks.some((m) => m.adjust.dehaze);
  let L: Float32Array | null = null;
  if (needClarity || needTexture) {
    L = new Float32Array(N);
    for (let i = 0; i < N; i++) L[i] = luma(R[i], G[i], B[i]);
  }
  const blurClarity = needClarity && L ? blurPlane(L, W, H, long * 0.012) : null;
  const blurTexture = needTexture && L ? blurPlane(L, W, H, long * 0.0025) : null;
  let haze: Float32Array | null = null;
  if (needHaze) {
    const mn = new Float32Array(N);
    for (let i = 0; i < N; i++) mn[i] = Math.min(R[i], G[i], B[i]);
    haze = blurPlane(mn, W, H, long * 0.02);
  }

  // ---- 2. tone
  const tone = toneLut(r);
  const dh = r.dehaze / 100;
  const cl = r.clarity / 100;
  const tx = r.texture / 100;
  for (let i = 0; i < N; i++) {
    let rr = R[i], gg = G[i], bb = B[i];
    if (haze && dh) {
      if (dh > 0) {
        const a = Math.min(0.85, haze[i] * dh * 0.9);
        rr = (rr - a) / (1 - a);
        gg = (gg - a) / (1 - a);
        bb = (bb - a) / (1 - a);
      } else {
        const a = -dh * 0.35;
        rr += (0.8 - rr) * a;
        gg += (0.8 - gg) * a;
        bb += (0.8 - bb) * a;
      }
    }
    if (L) {
      let add = 0;
      if (blurClarity && cl) {
        const l = L[i];
        const mid = 1 - Math.pow(2 * Math.min(1, l) - 1, 2);
        add += cl * 1.1 * (l - blurClarity[i]) * mid;
      }
      if (blurTexture && tx) add += tx * 1.4 * (L[i] - blurTexture[i]);
      rr += add;
      gg += add;
      bb += add;
    }
    R[i] = toneAt(tone, rr);
    G[i] = toneAt(tone, gg);
    B[i] = toneAt(tone, bb);
  }

  // ---- 3. colour
  const vib = r.vibrance / 100;
  const satF = 1 + r.saturation / 100;
  const hslOn = HSL_BANDS.some((b) => r.hsl[b].h || r.hsl[b].s || r.hsl[b].l);
  const bandH = HSL_BANDS.map((b) => HSL_BAND_HUE[b]);
  const bandAdj = HSL_BANDS.map((b) => r.hsl[b]);
  const gr = r.grade;
  const gradeOn = [gr.shadows, gr.midtones, gr.highlights, gr.global].some((w) => w.s || w.l);
  const tintOf = (w: { h: number; s: number; l: number }) => {
    const [hr, hg, hb] = hueRgb(w.h);
    const y = luma(hr, hg, hb);
    const k = (w.s / 100) * 0.22;
    return [(hr - y) * k, (hg - y) * k, (hb - y) * k, (w.l / 100) * 0.2] as const;
  };
  const tS = tintOf(gr.shadows), tM = tintOf(gr.midtones), tH = tintOf(gr.highlights), tG = tintOf(gr.global);
  const blend = 0.15 + (gr.blending / 100) * 0.35;
  const bal = (gr.balance / 100) * 0.25;
  const chOn = !isLine(r.curves.r) || !isLine(r.curves.g) || !isLine(r.curves.b);
  const lr = chOn ? curveLut(r.curves.r) : null, lg = chOn ? curveLut(r.curves.g) : null, lb = chOn ? curveLut(r.curves.b) : null;
  for (let i = 0; i < N; i++) {
    let rr = R[i], gg = G[i], bb = B[i];
    if (vib || satF !== 1) {
      const y = luma(rr, gg, bb);
      const mx = Math.max(rr, gg, bb), mn = Math.min(rr, gg, bb);
      const s = mx > 0 ? (mx - mn) / mx : 0;
      let v = vib;
      if (v > 0) {
        // protect skin tones (orange hues) from vibrance
        const skin = rr > gg && gg > bb && rr - bb > 0.05 && (gg - bb) / Math.max(1e-4, rr - bb) < 0.7;
        v *= (1 - s) * (skin ? 0.45 : 1);
      } else v *= 1 - s * 0.5;
      const f = satF * (1 + v);
      rr = y + (rr - y) * f;
      gg = y + (gg - y) * f;
      bb = y + (bb - y) * f;
    }
    if (hslOn) {
      const mx = Math.max(rr, gg, bb), mn = Math.min(rr, gg, bb);
      const d = mx - mn;
      if (d > 1e-5 && mx > 0) {
        let h: number;
        if (mx === rr) h = 60 * (((gg - bb) / d) % 6);
        else if (mx === gg) h = 60 * ((bb - rr) / d + 2);
        else h = 60 * ((rr - gg) / d + 4);
        if (h < 0) h += 360;
        let dH = 0, dS = 0, dL = 0;
        for (let k = 0; k < 8; k++) {
          let dist = Math.abs(h - bandH[k]);
          if (dist > 180) dist = 360 - dist;
          if (dist >= 50) continue;
          const wgt = 0.5 + 0.5 * Math.cos((dist / 50) * Math.PI);
          dH += wgt * bandAdj[k].h;
          dS += wgt * bandAdj[k].s;
          dL += wgt * bandAdj[k].l;
        }
        if (dH || dS || dL) {
          const s0 = d / mx;
          const hn = (((h + dH * 0.3) % 360) + 360) % 360;
          const s1 = sat01(s0 * (1 + dS / 100));
          const v1 = mx * (1 + (dL / 100) * 0.45 * s0);
          // HSV back to RGB
          const c = v1 * s1;
          const hh = hn / 60;
          const xx = c * (1 - Math.abs((hh % 2) - 1));
          const m = v1 - c;
          const [a, b2, c2] = hh < 1 ? [c, xx, 0] : hh < 2 ? [xx, c, 0] : hh < 3 ? [0, c, xx] : hh < 4 ? [0, xx, c] : hh < 5 ? [xx, 0, c] : [c, 0, xx];
          rr = a + m;
          gg = b2 + m;
          bb = c2 + m;
        }
      }
    }
    if (gradeOn) {
      const y = sat01(luma(rr, gg, bb));
      const ws = 1 - smooth((y - (0.33 + bal) + blend) / (2 * blend));
      const wh = smooth((y - (0.66 + bal) + blend) / (2 * blend));
      const wm = Math.max(0, 1 - ws - wh);
      rr += tS[0] * ws + tM[0] * wm + tH[0] * wh + tG[0] + tS[3] * ws + tM[3] * wm + tH[3] * wh + tG[3];
      gg += tS[1] * ws + tM[1] * wm + tH[1] * wh + tG[1] + tS[3] * ws + tM[3] * wm + tH[3] * wh + tG[3];
      bb += tS[2] * ws + tM[2] * wm + tH[2] * wh + tG[2] + tS[3] * ws + tM[3] * wm + tH[3] * wh + tG[3];
    }
    if (lr && lg && lb) {
      rr = lutAt(lr, rr);
      gg = lutAt(lg, gg);
      bb = lutAt(lb, bb);
    }
    if (r.bw) {
      const y = luma(rr, gg, bb);
      rr = gg = bb = y;
    }
    R[i] = rr;
    G[i] = gg;
    B[i] = bb;
  }

  // ---- 4. masks with local adjustments
  let sharpBoost: Float32Array | null = null;
  if (activeMasks.length) {
    let skyCache: FloatMap | null = null;
    const sky = () => (skyCache ??= skyMask(img));
    for (const m of activeMasks) {
      const wmap = rasterizeMask(m, W, H, { sky, ai: opts.aiMasks?.[m.id] ?? null });
      if (!wmap) continue;
      const a = m.adjust;
      const evm = a.exposure / 2.2;
      const ctm = a.contrast / 100;
      const hlm = a.highlights / 100, shm = a.shadows / 100;
      const tm = a.temp / 100, tim = a.tint / 100;
      const sm = a.saturation / 100, clm = a.clarity / 100, dzm = a.dehaze / 100;
      if (a.sharpness) {
        sharpBoost ??= new Float32Array(N);
        for (let i = 0; i < N; i++) sharpBoost[i] += wmap[i] * (a.sharpness / 100);
      }
      for (let i = 0; i < N; i++) {
        const w = wmap[i];
        if (w < 0.002) continue;
        let rr = R[i], gg = G[i], bb = B[i];
        if (haze && dzm) {
          const k = Math.max(-0.3, Math.min(0.8, haze[i] * dzm * 0.9 * w));
          if (k > 0) {
            rr = (rr - k) / (1 - k);
            gg = (gg - k) / (1 - k);
            bb = (bb - k) / (1 - k);
          } else {
            rr += (0.8 - rr) * -k;
            gg += (0.8 - gg) * -k;
            bb += (0.8 - bb) * -k;
          }
        }
        if (evm) {
          const k = Math.pow(2, evm * w);
          rr *= k;
          gg *= k;
          bb *= k;
        }
        if (hlm || shm) {
          const y = luma(rr, gg, bb);
          let d = 0;
          if (hlm && y > 0.5) d += hlm * 0.35 * (y - 0.5) * 2 * (y - 0.5) * 2 * 0.5;
          if (shm && y < 0.5) d += shm * 0.2 * Math.sin(Math.PI * Math.max(0, y) * 2);
          rr += d * w;
          gg += d * w;
          bb += d * w;
        }
        if (ctm) {
          const k = 1 + ctm * 0.5 * w;
          rr = 0.5 + (rr - 0.5) * k;
          gg = 0.5 + (gg - 0.5) * k;
          bb = 0.5 + (bb - 0.5) * k;
        }
        if (clm && blurClarity && L) {
          const add = clm * 1.1 * (L[i] - blurClarity[i]) * w;
          rr += add;
          gg += add;
          bb += add;
        }
        if (tm || tim) {
          rr += (tm * 0.08 + tim * 0.03) * w;
          gg -= tim * 0.06 * w;
          bb += (-tm * 0.08 + tim * 0.03) * w;
        }
        if (sm) {
          const y = luma(rr, gg, bb);
          const k = 1 + sm * w;
          rr = y + (rr - y) * k;
          gg = y + (gg - y) * k;
          bb = y + (bb - y) * k;
        }
        R[i] = rr;
        G[i] = gg;
        B[i] = bb;
      }
    }
  }

  // ---- 5. detail: defringe, noise reduction, sharpening
  if (!opts.fast) {
    const needY = r.lens.defringe || r.noise.luminance || r.noise.color || r.sharpen.amount || sharpBoost;
    if (needY) {
      const Y = new Float32Array(N);
      for (let i = 0; i < N; i++) Y[i] = luma(R[i], G[i], B[i]);
      if (r.lens.defringe) {
        const amt = r.lens.defringe / 100;
        for (let y = 1; y < H - 1; y++) {
          for (let x = 1; x < W - 1; x++) {
            const i = y * W + x;
            const gx = Y[i + 1] - Y[i - 1], gy = Y[i + W] - Y[i - W];
            const edge = Math.min(1, Math.sqrt(gx * gx + gy * gy) * 4);
            if (edge < 0.1) continue;
            const rr = R[i], gg = G[i], bb = B[i];
            const purple = bb > gg && rr > gg && (bb - gg) > 0.06;
            const green = gg > rr && gg > bb && gg - Math.max(rr, bb) > 0.06;
            if (!purple && !green) continue;
            const k = amt * edge;
            const yy = Y[i];
            R[i] = rr + (yy - rr) * k;
            G[i] = gg + (yy - gg) * k;
            B[i] = bb + (yy - bb) * k;
          }
        }
      }
      if (r.noise.color) {
        // Chroma noise: blur the colour difference planes, keep luminance.
        const cr = new Float32Array(N), cb = new Float32Array(N);
        for (let i = 0; i < N; i++) {
          const yy = luma(R[i], G[i], B[i]);
          cr[i] = R[i] - yy;
          cb[i] = B[i] - yy;
        }
        const rad = long * 0.003 * (0.4 + r.noise.color / 60);
        const crb = blurPlane(cr, W, H, rad), cbb = blurPlane(cb, W, H, rad);
        const k = Math.min(1, r.noise.color / 60);
        for (let i = 0; i < N; i++) {
          const yy = luma(R[i], G[i], B[i]);
          const ncr = cr[i] + (crb[i] - cr[i]) * k;
          const ncb = cb[i] + (cbb[i] - cb[i]) * k;
          const rr = yy + ncr, bb = yy + ncb;
          const gg = (yy - 0.2126 * rr - 0.0722 * bb) / 0.7152;
          R[i] = rr;
          G[i] = gg;
          B[i] = bb;
        }
      }
      for (let i = 0; i < N; i++) Y[i] = luma(R[i], G[i], B[i]);
      if (r.noise.luminance) {
        // Edge-aware smoothing: blend toward a blur only where the difference is small (noise, not edges).
        const amt = r.noise.luminance / 100;
        const yb = blurPlane(Y, W, H, Math.max(1, long * 0.0012 * (1 + amt * 2)));
        const sigma = 0.02 + amt * 0.06;
        for (let i = 0; i < N; i++) {
          const d = yb[i] - Y[i];
          const k = amt * Math.exp(-(d * d) / (2 * sigma * sigma));
          const add = d * k;
          R[i] += add;
          G[i] += add;
          B[i] += add;
          Y[i] += add;
        }
      }
      if (r.sharpen.amount || sharpBoost) {
        const amt = (r.sharpen.amount / 100) * 1.2;
        const rad = Math.max(0.6, (r.sharpen.radius * long) / 2400);
        const yb = blurPlane(Y, W, H, rad);
        const maskT = (r.sharpen.masking / 100) * 0.12;
        for (let y = 0; y < H; y++) {
          for (let x = 0; x < W; x++) {
            const i = y * W + x;
            let k = amt + (sharpBoost ? sharpBoost[i] * 1.2 : 0);
            if (k === 0) continue;
            if (maskT > 0 && x > 0 && y > 0 && x < W - 1 && y < H - 1) {
              const gx = Y[i + 1] - Y[i - 1], gy = Y[i + W] - Y[i - W];
              const e = Math.sqrt(gx * gx + gy * gy);
              k *= smooth(e / maskT);
            }
            const add = (Y[i] - yb[i]) * k;
            R[i] += add;
            G[i] += add;
            B[i] += add;
          }
        }
      }
    }
  }

  // ---- 6. back to bytes, then geometry
  const out = new Uint8ClampedArray(N * 4);
  for (let i = 0; i < N; i++) {
    const o = i * 4;
    out[o] = R[i] * 255 + 0.5;
    out[o + 1] = G[i] * 255 + 0.5;
    out[o + 2] = B[i] * 255 + 0.5;
    out[o + 3] = src[o + 3];
  }
  let res = resample({ width: W, height: H, data: out }, r, !!opts.ignoreCrop);

  // ---- 7. effects on the final frame
  const vg = r.vignette;
  if (vg.amount || r.grain.amount) {
    const ow = res.width, oh = res.height;
    const d = res === img ? new Uint8ClampedArray(res.data) : res.data;
    const amt = vg.amount / 100;
    const start = 0.25 + (vg.midpoint / 100) * 0.7;
    const width = 0.15 + (vg.feather / 100) * 0.85;
    const round = vg.roundness / 100;
    const aspect = ow / oh;
    const ax = round >= 0 ? 1 + (aspect - 1) * round : 1;
    const ay = round >= 0 ? 1 : 1 + (1 / aspect - 1) * -round;
    const gAmt = (r.grain.amount / 100) * 0.16 * 255;
    const cell = Math.max(1, ((1 + r.grain.size / 18) * Math.max(ow, oh)) / 2400);
    for (let y = 0; y < oh; y++) {
      const ny = ((y + 0.5) / oh) * 2 - 1;
      for (let x = 0; x < ow; x++) {
        const o = (y * ow + x) * 4;
        let rr = d[o], gg = d[o + 1], bb = d[o + 2];
        if (amt) {
          const nx = ((x + 0.5) / ow) * 2 - 1;
          const dist = Math.sqrt((nx * ax) * (nx * ax) + (ny * ay) * (ny * ay)) / Math.SQRT2 * 1.2;
          const f = smooth((dist - start) / width);
          if (f > 0) {
            if (amt < 0) {
              const k = 1 + amt * f;
              rr *= k;
              gg *= k;
              bb *= k;
            } else {
              const k = amt * f;
              rr += (255 - rr) * k;
              gg += (255 - gg) * k;
              bb += (255 - bb) * k;
            }
          }
        }
        if (gAmt) {
          const n = (hash2(Math.floor(x / cell), Math.floor(y / cell)) - 0.5) * gAmt;
          rr += n;
          gg += n;
          bb += n;
        }
        d[o] = rr;
        d[o + 1] = gg;
        d[o + 2] = bb;
      }
    }
    res = { width: ow, height: oh, data: d };
  }
  return res;
}

/** Output size a recipe produces for a photo of the given size. */
export function outputSize(w: number, h: number, r: Recipe) {
  const f = frameInfo(w, h, r);
  return { width: f.outW, height: f.outH };
}

/** Scale an image down so its long edge is at most maxEdge (export sizes). */
export function fitLongEdge(img: RGBAImage, maxEdge: number | null | undefined): RGBAImage {
  if (!maxEdge) return img;
  return downscale(img, maxEdge);
}
