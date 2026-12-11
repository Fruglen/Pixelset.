// Pixora Photo Editor: sky mask (1 = sky, 0 = not sky).
//
// Pure TypeScript, no DOM, no dependencies: runs in the browser and in Node.
//
// This is a fast heuristic, not a learned model. It works on a copy no larger
// than 512 px and then scales the mask back up with bilinear filtering.
//
// How it works:
//   1. Mark "sky candidate" pixels: fairly bright, smooth (low texture), and
//      either blue/cyan, near-white/grey (overcast) or warm sunset orange/pink.
//   2. Real sky touches the top of the frame, so flood-fill from the top row
//      through candidate pixels only, and only step to a neighbour whose colour
//      is close to the current pixel (so gradients are followed but a jump into
//      a white wall is not).
//   3. Fill small holes inside the sky (birds, wires, specks).
//   4. Soften the edge with a small blur, then scale back up.
// When no sky touches the top, the mask is all zeros.

import type { RGBAImage, FloatMap } from "./types";

const MAX_SIDE = 512;
const TEXTURE_MAX = 0.035; // mean local gradient (0..1 scale) still counted as smooth
const STEP_COLOUR = 0.1; // max RGB distance (0..1 scale) between neighbouring sky pixels
const HOLE_FRACTION = 0.03; // enclosed non-sky blobs smaller than this share of the image are filled
const MIN_SKY_FRACTION = 0.002; // less sky than this counts as none

export function skyMask(img: RGBAImage): FloatMap {
  const W = img.width, H = img.height;
  const out: FloatMap = { width: W, height: H, data: new Float32Array(W * H) };
  if (W < 2 || H < 2) return out;

  // ---- Small copy, channels 0..1 ----
  const k = Math.max(1, Math.ceil(Math.max(W, H) / MAX_SIDE));
  const w = Math.max(1, Math.floor(W / k));
  const h = Math.max(1, Math.floor(H / k));
  const n = w * h;
  const R = new Float32Array(n), G = new Float32Array(n), B = new Float32Array(n), L = new Float32Array(n);
  const data = img.data;
  const inv = 1 / (k * k * 255);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let r = 0, g = 0, b = 0;
      for (let yy = y * k; yy < y * k + k; yy++) {
        let i = (yy * W + x * k) * 4;
        for (let xx = 0; xx < k; xx++, i += 4) { r += data[i]; g += data[i + 1]; b += data[i + 2]; }
      }
      const j = y * w + x;
      R[j] = r * inv; G[j] = g * inv; B[j] = b * inv;
      L[j] = 0.299 * R[j] + 0.587 * G[j] + 0.114 * B[j];
    }
  }

  // ---- Texture: local gradient, averaged over 3x3 ----
  const grad = new Float32Array(n);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const j = y * w + x;
      const xl = x > 0 ? j - 1 : j, xr = x < w - 1 ? j + 1 : j;
      const yu = y > 0 ? j - w : j, yd = y < h - 1 ? j + w : j;
      grad[j] = (Math.abs(L[xr] - L[xl]) + Math.abs(L[yd] - L[yu])) * 0.5;
    }
  }
  const texture = blur(grad, w, h, 1);

  // ---- 1. Sky candidates ----
  const cand = new Uint8Array(n);
  for (let j = 0; j < n; j++) {
    if (texture[j] > TEXTURE_MAX) continue;
    const r = R[j], g = G[j], b = B[j], l = L[j];
    const mx = Math.max(r, g, b), mn = Math.min(r, g, b);
    const sat = (mx - mn) / (mx + 1e-6);
    const blue = b > 0.35 && l > 0.25 && b >= r + 0.04 && b >= g - 0.06;
    const overcast = sat < 0.18 && l > 0.55;
    const sunset = r > 0.45 && l > 0.3 && r >= g && r > b + 0.08;
    if (blue || overcast || sunset) cand[j] = 1;
  }

  // ---- 2. Flood fill from the top row ----
  const sky = new Uint8Array(n);
  const queue = new Int32Array(n);
  let qh = 0, qt = 0;
  for (let x = 0; x < w; x++) if (cand[x]) { sky[x] = 1; queue[qt++] = x; }
  const lim2 = STEP_COLOUR * STEP_COLOUR;
  while (qh < qt) {
    const j = queue[qh++];
    const x = j % w, y = (j / w) | 0;
    for (let d = 0; d < 4; d++) {
      let nj: number;
      if (d === 0) { if (x === 0) continue; nj = j - 1; }
      else if (d === 1) { if (x === w - 1) continue; nj = j + 1; }
      else if (d === 2) { if (y === 0) continue; nj = j - w; }
      else { if (y === h - 1) continue; nj = j + w; }
      if (sky[nj] || !cand[nj]) continue;
      const dr = R[nj] - R[j], dg = G[nj] - G[j], db = B[nj] - B[j];
      if (dr * dr + dg * dg + db * db > lim2) continue;
      sky[nj] = 1;
      queue[qt++] = nj;
    }
  }
  if (qt < Math.max(1, n * MIN_SKY_FRACTION)) return out;

  // ---- 3. Fill small enclosed holes ----
  const seen = new Uint8Array(n);
  const holeMax = n * HOLE_FRACTION;
  for (let s = 0; s < n; s++) {
    if (sky[s] || seen[s]) continue;
    // Collect one non-sky blob.
    qh = 0; qt = 0;
    queue[qt++] = s;
    seen[s] = 1;
    let touchesEdge = false;
    while (qh < qt) {
      const j = queue[qh++];
      const x = j % w, y = (j / w) | 0;
      if (x === 0 || y === 0 || x === w - 1 || y === h - 1) touchesEdge = true;
      if (x > 0 && !sky[j - 1] && !seen[j - 1]) { seen[j - 1] = 1; queue[qt++] = j - 1; }
      if (x < w - 1 && !sky[j + 1] && !seen[j + 1]) { seen[j + 1] = 1; queue[qt++] = j + 1; }
      if (y > 0 && !sky[j - w] && !seen[j - w]) { seen[j - w] = 1; queue[qt++] = j - w; }
      if (y < h - 1 && !sky[j + w] && !seen[j + w]) { seen[j + w] = 1; queue[qt++] = j + w; }
    }
    if (!touchesEdge && qt < holeMax) for (let q = 0; q < qt; q++) sky[queue[q]] = 1;
  }

  // ---- 4. Feather and scale back up ----
  const m = new Float32Array(n);
  for (let j = 0; j < n; j++) m[j] = sky[j];
  const soft = blur(blur(m, w, h, 1), w, h, 1);
  const od = out.data;
  const fx = w / W, fy = h / H;
  for (let y = 0; y < H; y++) {
    let sy = (y + 0.5) * fy - 0.5;
    if (sy < 0) sy = 0; else if (sy > h - 1) sy = h - 1;
    const y0 = sy | 0, y1 = Math.min(h - 1, y0 + 1), ty = sy - y0;
    for (let x = 0; x < W; x++) {
      let sx = (x + 0.5) * fx - 0.5;
      if (sx < 0) sx = 0; else if (sx > w - 1) sx = w - 1;
      const x0 = sx | 0, x1 = Math.min(w - 1, x0 + 1), tx = sx - x0;
      const a = soft[y0 * w + x0] + (soft[y0 * w + x1] - soft[y0 * w + x0]) * tx;
      const b = soft[y1 * w + x0] + (soft[y1 * w + x1] - soft[y1 * w + x0]) * tx;
      od[y * W + x] = a + (b - a) * ty;
    }
  }
  return out;
}

/** Separable box blur with clamped edges. */
function blur(src: Float32Array, w: number, h: number, r: number): Float32Array {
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
