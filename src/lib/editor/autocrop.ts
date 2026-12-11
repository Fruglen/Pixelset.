// Pixora Photo Editor: smart crop suggestion.
//
// Pure TypeScript, no DOM, no dependencies: runs in the browser and in Node.
//
// How it works:
//   1. Build a small "saliency" map (what looks interesting): edge energy plus
//      how far each pixel's colour is from the image's average colour, blurred,
//      with a strong boost inside any face boxes we are given.
//   2. Try crops of the wanted aspect ratio at scales 1.0, 0.92, 0.85 and 0.78
//      of the largest crop that fits, at positions on a grid (plus positions
//      that line up with each face box).
//   3. Score each crop: share of the saliency kept inside, plus a small bonus
//      when the saliency's centre of mass sits on a rule-of-thirds line, minus a
//      big penalty for slicing through a face, plus a mild nudge towards
//      bigger crops. Crops that cut a face are never chosen when any crop
//      avoids it. Ties go to the larger crop.
//
// The result is normalised to 0..1 of the image width and height. Its pixel
// aspect (w * width) / (h * height) matches the requested aspect to within
// rounding of one pixel.

import type { RGBAImage } from "./types";

export interface CropBox { x: number; y: number; w: number; h: number }
export interface SuggestCropOptions {
  /** Wanted width / height of the crop in pixels. null keeps the image's own ratio. */
  aspect: number | null;
  /** Face boxes, normalised 0..1 of the image width and height. */
  faces?: { x: number; y: number; w: number; h: number }[];
}

const MAP_SIDE = 160;
const SCALES = [1.0, 0.92, 0.85, 0.78];
const GRID_STEPS = 24;

export function suggestCrop(img: RGBAImage, opts: SuggestCropOptions): CropBox {
  const W = img.width, H = img.height;
  if (W < 2 || H < 2) return { x: 0, y: 0, w: 1, h: 1 };
  const aspect = opts.aspect && opts.aspect > 0 && isFinite(opts.aspect) ? opts.aspect : W / H;
  const faces = (opts.faces ?? []).map((f) => ({
    x0: Math.max(0, f.x * W),
    y0: Math.max(0, f.y * H),
    x1: Math.min(W, (f.x + f.w) * W),
    y1: Math.min(H, (f.y + f.h) * H),
  })).filter((f) => f.x1 > f.x0 && f.y1 > f.y0);

  // ---- 1. Saliency map on a small copy ----
  const k = Math.max(1, Math.ceil(Math.max(W, H) / MAP_SIDE));
  const sw = Math.max(1, Math.floor(W / k));
  const sh = Math.max(1, Math.floor(H / k));
  const n = sw * sh;
  const R = new Float32Array(n), G = new Float32Array(n), B = new Float32Array(n), L = new Float32Array(n);
  const data = img.data;
  const inv = 1 / (k * k);
  let mr = 0, mg = 0, mb = 0;
  for (let y = 0; y < sh; y++) {
    for (let x = 0; x < sw; x++) {
      let r = 0, g = 0, b = 0;
      for (let yy = y * k; yy < y * k + k; yy++) {
        let i = (yy * W + x * k) * 4;
        for (let xx = 0; xx < k; xx++, i += 4) { r += data[i]; g += data[i + 1]; b += data[i + 2]; }
      }
      const j = y * sw + x;
      R[j] = r * inv; G[j] = g * inv; B[j] = b * inv;
      L[j] = 0.299 * R[j] + 0.587 * G[j] + 0.114 * B[j];
      mr += R[j]; mg += G[j]; mb += B[j];
    }
  }
  mr /= n; mg /= n; mb /= n;

  const grad = new Float32Array(n);
  const dist = new Float32Array(n);
  let gMax = 1e-6, dMax = 1e-6;
  for (let y = 0; y < sh; y++) {
    for (let x = 0; x < sw; x++) {
      const j = y * sw + x;
      const xl = x > 0 ? j - 1 : j, xr = x < sw - 1 ? j + 1 : j;
      const yu = y > 0 ? j - sw : j, yd = y < sh - 1 ? j + sw : j;
      const gx = L[xr] - L[xl], gy = L[yd] - L[yu];
      grad[j] = Math.sqrt(gx * gx + gy * gy);
      const dr = R[j] - mr, dg = G[j] - mg, db = B[j] - mb;
      dist[j] = Math.sqrt(dr * dr + dg * dg + db * db);
      if (grad[j] > gMax) gMax = grad[j];
      if (dist[j] > dMax) dMax = dist[j];
    }
  }
  let sal = new Float32Array(n);
  for (let j = 0; j < n; j++) {
    const gn = grad[j] / gMax, dn = dist[j] / dMax;
    sal[j] = 0.5 * gn + 0.5 * dn * dn;
  }
  const blurR = Math.max(1, Math.round(Math.min(sw, sh) / 40));
  sal = boxBlur(boxBlur(sal, sw, sh, blurR), sw, sh, blurR);
  let sMax = 1e-6;
  for (let j = 0; j < n; j++) if (sal[j] > sMax) sMax = sal[j];
  for (let j = 0; j < n; j++) sal[j] /= sMax;
  // Faces matter most: add a strong constant weight inside each face box.
  for (const f of faces) {
    const cx0 = Math.floor(f.x0 / k), cx1 = Math.min(sw, Math.ceil(f.x1 / k));
    const cy0 = Math.floor(f.y0 / k), cy1 = Math.min(sh, Math.ceil(f.y1 / k));
    for (let y = cy0; y < cy1; y++) for (let x = cx0; x < cx1; x++) sal[y * sw + x] += 3;
  }

  // Integral images of saliency and of saliency * x, saliency * y (for centroids).
  const iw = sw + 1;
  const S = new Float64Array(iw * (sh + 1));
  const SX = new Float64Array(iw * (sh + 1));
  const SY = new Float64Array(iw * (sh + 1));
  for (let y = 0; y < sh; y++) {
    let rs = 0, rx = 0, ry = 0;
    for (let x = 0; x < sw; x++) {
      const v = sal[y * sw + x];
      rs += v; rx += v * (x + 0.5); ry += v * (y + 0.5);
      const o = (y + 1) * iw + x + 1;
      S[o] = S[o - iw] + rs;
      SX[o] = SX[o - iw] + rx;
      SY[o] = SY[o - iw] + ry;
    }
  }
  const total = S[sh * iw + sw] || 1e-9;
  const rect = (T: Float64Array, x0: number, y0: number, x1: number, y1: number) =>
    T[y1 * iw + x1] - T[y0 * iw + x1] - T[y1 * iw + x0] + T[y0 * iw + x0];

  // ---- 2. Candidate crops ----
  // Largest crop of this aspect that fits.
  let baseW: number, baseH: number;
  if (aspect >= W / H) { baseW = W; baseH = W / aspect; } else { baseH = H; baseW = H * aspect; }

  const thirdsBonus = (c: number) => {
    const d = Math.min(Math.abs(c - 1 / 3), Math.abs(c - 2 / 3));
    return Math.exp(-(d * d) / (2 * 0.1 * 0.1));
  };

  let best: CropBox = { x: 0, y: 0, w: 1, h: 1 };
  let bestScore = -Infinity;
  let bestCut = Infinity;

  for (const s of SCALES) {
    // Whole pixels; keep the aspect as close as rounding allows.
    let cw = Math.max(1, Math.min(W, Math.round(baseW * s)));
    let ch = Math.max(1, Math.min(H, Math.round(cw / aspect)));
    if (ch > H) { ch = H; cw = Math.max(1, Math.min(W, Math.round(ch * aspect))); }
    const maxX = W - cw, maxY = H - ch;
    // Positions also line up with each face box (just containing it, centred on
    // it, or just clear of it) so a face is never missed by the grid.
    const xs = positions(maxX, faces.flatMap((f) => [Math.floor(f.x0), Math.ceil(f.x1) - cw, Math.round((f.x0 + f.x1) / 2 - cw / 2), Math.ceil(f.x1), Math.floor(f.x0) - cw]));
    const ys = positions(maxY, faces.flatMap((f) => [Math.floor(f.y0), Math.ceil(f.y1) - ch, Math.round((f.y0 + f.y1) / 2 - ch / 2), Math.ceil(f.y1), Math.floor(f.y0) - ch]));
    for (const px of xs) {
      for (const py of ys) {
        // Saliency-map cells covered by this crop.
        const cx0 = Math.min(sw, Math.max(0, Math.round(px / k)));
        const cx1 = Math.min(sw, Math.max(cx0 + 1, Math.round((px + cw) / k)));
        const cy0 = Math.min(sh, Math.max(0, Math.round(py / k)));
        const cy1 = Math.min(sh, Math.max(cy0 + 1, Math.round((py + ch) / k)));
        const inside = rect(S, cx0, cy0, cx1, cy1);
        const kept = inside / total;
        let thirds = 0;
        if (inside > 1e-9) {
          const cx = (rect(SX, cx0, cy0, cx1, cy1) / inside - cx0) / (cx1 - cx0);
          const cy = (rect(SY, cx0, cy0, cx1, cy1) / inside - cy0) / (cy1 - cy0);
          thirds = 0.5 * thirdsBonus(cx) + 0.5 * thirdsBonus(cy);
        }
        // How much of any face is sliced off (0 when each face is fully in or fully out).
        let cut = 0;
        for (const f of faces) {
          const ix = Math.max(0, Math.min(px + cw, f.x1) - Math.max(px, f.x0));
          const iy = Math.max(0, Math.min(py + ch, f.y1) - Math.max(py, f.y0));
          const inter = ix * iy;
          const area = (f.x1 - f.x0) * (f.y1 - f.y0);
          if (inter > 1e-6 && inter < area - 1e-6) cut += 1 - inter / area;
        }
        // A mild preference for bigger crops, so the thirds bonus only zooms in
        // when it is worth it (a suggested crop should feel gentle).
        const size = 0.05 * (s - SCALES[SCALES.length - 1]) / (1 - SCALES[SCALES.length - 1]);
        const score = kept + 0.12 * thirds + size - 2 * cut;
        // Never cut a face if any crop avoids it; otherwise cut as little as possible.
        const cutKey = cut > 1e-9 ? cut : 0;
        const better = cutKey < bestCut - 1e-9 || (Math.abs(cutKey - bestCut) <= 1e-9 && score > bestScore + 1e-9);
        if (better) {
          bestCut = cutKey;
          bestScore = score;
          best = { x: px / W, y: py / H, w: cw / W, h: ch / H };
        }
      }
    }
  }
  return best;
}

/** Evenly spaced positions from 0 to max, plus any extra positions (clamped). */
function positions(max: number, extra: number[]): number[] {
  if (max <= 0) return [0];
  const set = new Set<number>();
  const steps = Math.min(GRID_STEPS, max);
  for (let i = 0; i <= steps; i++) set.add(Math.round((max * i) / steps));
  for (const e of extra) if (isFinite(e)) set.add(Math.min(max, Math.max(0, Math.round(e))));
  return Array.from(set).sort((a, b) => a - b);
}

/** Separable box blur with clamped edges. */
function boxBlur(src: Float32Array, w: number, h: number, r: number): Float32Array {
  const tmp = new Float32Array(w * h);
  const out = new Float32Array(w * h);
  const norm = 1 / (2 * r + 1);
  for (let y = 0; y < h; y++) {
    const row = y * w;
    for (let x = 0; x < w; x++) {
      let s = 0;
      for (let d = -r; d <= r; d++) s += src[row + Math.min(w - 1, Math.max(0, x + d))];
      tmp[row + x] = s * norm;
    }
  }
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let s = 0;
      for (let d = -r; d <= r; d++) s += tmp[Math.min(h - 1, Math.max(0, y + d)) * w + x];
      out[y * w + x] = s * norm;
    }
  }
  return out;
}
