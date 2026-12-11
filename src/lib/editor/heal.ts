// Pixora Photo Editor: spot healing and small-object removal.
//
// Pure TypeScript, no DOM, no dependencies: runs in the browser and in Node.
//
// Coordinates: a spot's x and sx are fractions of the image width, y and sy
// fractions of the image height, and r is a fraction of the image WIDTH (so a
// round spot stays round on any image shape).
//
// Healing a spot:
//   1. Pick a source patch nearby whose surroundings look like the spot's
//      surroundings (findHealSource), unless the caller chose one.
//   2. Copy the source patch over the spot with a soft edge: fully replaced
//      inside 0.7 r, fading out to nothing at r.
//   3. Shift the patch colour by (average colour of the thin ring around the
//      spot) minus (average colour of the same ring around the source). This
//      is a cheap stand-in for a Poisson blend: on a smooth gradient it lands
//      the patch exactly on the gradient, so a dust spot simply disappears.
//
// Removing an object (removeObject): fill the masked area by diffusion from
// its border inward, coarse first and then fine, and sprinkle back a little
// noise that matches the surrounding grain so the fill does not look plastic.

import type { RGBAImage, FloatMap } from "./types";

export interface HealSpot {
  /** Spot centre, fraction of image width. */
  x: number;
  /** Spot centre, fraction of image height. */
  y: number;
  /** Spot radius, fraction of image width. */
  r: number;
  /** Optional chosen source centre, fraction of image width. */
  sx?: number;
  /** Optional chosen source centre, fraction of image height. */
  sy?: number;
}

/** Spot radius in pixels (at least 1). */
const radiusPx = (img: RGBAImage, spot: HealSpot) => Math.max(1, spot.r * img.width);
/** Width of the comparison ring just outside the spot. */
const ringWidth = (r: number) => Math.max(2, 0.35 * r);

/** Offsets (dx, dy) of the thin ring just outside radius r, thinned out to at most `cap` points. */
function ringOffsets(r: number, cap = 600): Int32Array {
  const outer = r + ringWidth(r);
  const R = Math.ceil(outer);
  const pts: number[] = [];
  for (let dy = -R; dy <= R; dy++) {
    for (let dx = -R; dx <= R; dx++) {
      const d = Math.sqrt(dx * dx + dy * dy);
      if (d > r && d <= outer) pts.push(dx, dy);
    }
  }
  const count = pts.length / 2;
  if (count <= cap) return Int32Array.from(pts);
  const step = count / cap;
  const outPts = new Int32Array(cap * 2);
  for (let i = 0; i < cap; i++) {
    const s = Math.floor(i * step) * 2;
    outPts[i * 2] = pts[s];
    outPts[i * 2 + 1] = pts[s + 1];
  }
  return outPts;
}

/** Mean RGB of the ring around (cx, cy), with coordinates clamped to the image. */
function ringMean(data: Uint8ClampedArray, W: number, H: number, cx: number, cy: number, ring: Int32Array): [number, number, number] {
  let r = 0, g = 0, b = 0;
  const m = ring.length / 2;
  for (let i = 0; i < ring.length; i += 2) {
    const x = Math.min(W - 1, Math.max(0, cx + ring[i]));
    const y = Math.min(H - 1, Math.max(0, cy + ring[i + 1]));
    const o = (y * W + x) * 4;
    r += data[o]; g += data[o + 1]; b += data[o + 2];
  }
  return [r / m, g / m, b / m];
}

/**
 * Find a good source centre for a heal spot: search rings of candidates
 * 2.2 r to 6 r away, compare the thin border ring around each candidate with
 * the border ring around the spot (sum of squared differences), and add a small
 * penalty for distance. Returns the best centre, normalised like the spot.
 */
export function findHealSource(img: RGBAImage, spot: HealSpot): { sx: number; sy: number } {
  const W = img.width, H = img.height, data = img.data;
  const r = radiusPx(img, spot);
  const tx = Math.round(spot.x * W), ty = Math.round(spot.y * H);
  const ring = ringOffsets(r);
  const margin = Math.ceil(r + ringWidth(r));
  const m = ring.length / 2;

  // The spot's own border ring, sampled once.
  const tgt = new Float32Array(m * 3);
  for (let i = 0; i < m; i++) {
    const x = Math.min(W - 1, Math.max(0, tx + ring[i * 2]));
    const y = Math.min(H - 1, Math.max(0, ty + ring[i * 2 + 1]));
    const o = (y * W + x) * 4;
    tgt[i * 3] = data[o]; tgt[i * 3 + 1] = data[o + 1]; tgt[i * 3 + 2] = data[o + 2];
  }

  const score = (cx: number, cy: number, dist: number) => {
    let ssd = 0;
    for (let i = 0; i < m; i++) {
      const x = Math.min(W - 1, Math.max(0, cx + ring[i * 2]));
      const y = Math.min(H - 1, Math.max(0, cy + ring[i * 2 + 1]));
      const o = (y * W + x) * 4;
      const dr = data[o] - tgt[i * 3], dg = data[o + 1] - tgt[i * 3 + 1], db = data[o + 2] - tgt[i * 3 + 2];
      ssd += dr * dr + dg * dg + db * db;
    }
    // Mean squared difference per point, nudged towards nearer sources.
    return (ssd / m) * (1 + 0.02 * (dist / r)) + dist / r;
  };

  const DISTS = [2.2, 2.8, 3.5, 4.3, 5.1, 6.0];
  const ANGLES = 32;
  let best: { x: number; y: number } | null = null;
  let bestS = Infinity;
  // First pass: whole source patch (plus its ring) inside the image.
  // Second pass, only when nothing fits: any centre inside the image.
  for (let pass = 0; pass < 2 && !best; pass++) {
    const pad = pass === 0 ? margin : 0;
    for (const f of DISTS) {
      const d = f * r;
      for (let a = 0; a < ANGLES; a++) {
        const ang = (a / ANGLES) * Math.PI * 2 + f; // stagger rings so angles differ
        const cx = Math.round(tx + Math.cos(ang) * d);
        const cy = Math.round(ty + Math.sin(ang) * d);
        if (cx < pad || cy < pad || cx > W - 1 - pad || cy > H - 1 - pad) continue;
        const dist = Math.hypot(cx - tx, cy - ty);
        if (dist < 2 * r) continue;
        const s = score(cx, cy, dist);
        if (s < bestS) { bestS = s; best = { x: cx, y: cy }; }
      }
    }
  }
  if (!best) {
    // Tiny image: fall back to the far side of the image from the spot.
    best = { x: tx < W / 2 ? W - 1 : 0, y: ty < H / 2 ? H - 1 : 0 };
  }
  return { sx: best.x / W, sy: best.y / H };
}

/**
 * Heal a list of spots. Returns a NEW image; the input is not changed.
 * Spots are healed in order, so a later spot sees the earlier fixes.
 */
export function applyHeal(img: RGBAImage, spots: HealSpot[]): RGBAImage {
  const W = img.width, H = img.height;
  const out: RGBAImage = { width: W, height: H, data: new Uint8ClampedArray(img.data) };
  const data = out.data;
  for (const spot of spots) {
    if (!(spot.r > 0)) continue;
    const r = radiusPx(out, spot);
    const src = spot.sx !== undefined && spot.sy !== undefined ? { sx: spot.sx, sy: spot.sy } : findHealSource(out, spot);
    const tx = Math.round(spot.x * W), ty = Math.round(spot.y * H);
    const scx = Math.round(src.sx * W), scy = Math.round(src.sy * H);
    const ring = ringOffsets(r);
    const mt = ringMean(data, W, H, tx, ty, ring);
    const ms = ringMean(data, W, H, scx, scy, ring);
    const dR = mt[0] - ms[0], dG = mt[1] - ms[1], dB = mt[2] - ms[2];

    // Copy the source patch first, so a source that overlaps the spot still
    // reads the original pixels.
    const R = Math.ceil(r);
    const size = 2 * R + 1;
    const patch = new Float32Array(size * size * 3);
    for (let dy = -R; dy <= R; dy++) {
      for (let dx = -R; dx <= R; dx++) {
        const x = Math.min(W - 1, Math.max(0, scx + dx));
        const y = Math.min(H - 1, Math.max(0, scy + dy));
        const o = (y * W + x) * 4;
        const p = ((dy + R) * size + dx + R) * 3;
        patch[p] = data[o] + dR; patch[p + 1] = data[o + 1] + dG; patch[p + 2] = data[o + 2] + dB;
      }
    }
    // Paste with a soft edge: full inside 0.7 r, smooth fade to 0 at r.
    const inner = 0.7 * r, fade = r - inner;
    for (let dy = -R; dy <= R; dy++) {
      const y = ty + dy;
      if (y < 0 || y >= H) continue;
      for (let dx = -R; dx <= R; dx++) {
        const x = tx + dx;
        if (x < 0 || x >= W) continue;
        const d = Math.sqrt(dx * dx + dy * dy);
        if (d >= r) continue;
        let a = 1;
        if (d > inner) { const t = (r - d) / fade; a = t * t * (3 - 2 * t); }
        const o = (y * W + x) * 4;
        const p = ((dy + R) * size + dx + R) * 3;
        data[o] = data[o] + (patch[p] - data[o]) * a;
        data[o + 1] = data[o + 1] + (patch[p + 1] - data[o + 1]) * a;
        data[o + 2] = data[o + 2] + (patch[p + 2] - data[o + 2]) * a;
        // Alpha is left as it was.
      }
    }
  }
  return out;
}

/**
 * On-device "erase" fallback: fill every pixel where mask > 0.5 from its
 * surroundings. Returns a NEW image. Best for small objects and blemishes; a
 * large object leaves a smooth, plausible but plain fill.
 *
 * Steps:
 *   1. Work only on the mask's bounding box plus a margin.
 *   2. Coarse level: average the box down, fill unknown cells by onion peeling
 *      (each pass fills the cells touching known cells with the average of
 *      their known neighbours), then smooth them with diffusion passes.
 *   3. Fine level: start the unknown pixels from the coarse fill (bilinear),
 *      then run diffusion passes (each unknown pixel becomes the average of its
 *      four neighbours) so the fill meets the border smoothly.
 *   4. Measure the grain in a thin band around the hole and add matching noise
 *      (seeded, so the same input always gives the same output).
 */
export function removeObject(img: RGBAImage, mask: FloatMap): RGBAImage {
  const W = img.width, H = img.height;
  const out: RGBAImage = { width: W, height: H, data: new Uint8ClampedArray(img.data) };
  const data = out.data;
  const mw = mask.width, mh = mask.height;
  const sameSize = mw === W && mh === H;
  const maskAt = (x: number, y: number) =>
    sameSize ? mask.data[y * W + x] : mask.data[Math.min(mh - 1, ((y * mh) / H) | 0) * mw + Math.min(mw - 1, ((x * mw) / W) | 0)];

  // Bounding box of the hole.
  let bx0 = W, by0 = H, bx1 = -1, by1 = -1;
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      if (maskAt(x, y) > 0.5) {
        if (x < bx0) bx0 = x;
        if (x > bx1) bx1 = x;
        if (y < by0) by0 = y;
        if (y > by1) by1 = y;
      }
    }
  }
  if (bx1 < 0) return out;

  const holeSide = Math.max(bx1 - bx0 + 1, by1 - by0 + 1);
  const f = Math.max(1, Math.ceil(holeSide / 48)); // coarse cell size
  const margin = Math.max(6, 2 * f + 2);
  const x0 = Math.max(0, bx0 - margin), y0 = Math.max(0, by0 - margin);
  const x1 = Math.min(W - 1, bx1 + margin), y1 = Math.min(H - 1, by1 + margin);
  const rw = x1 - x0 + 1, rh = y1 - y0 + 1, rn = rw * rh;

  // Region buffers: three channels as floats, and which pixels are known.
  const ch = [new Float32Array(rn), new Float32Array(rn), new Float32Array(rn)];
  const known = new Uint8Array(rn);
  const holeIdx: number[] = [];
  for (let y = 0; y < rh; y++) {
    for (let x = 0; x < rw; x++) {
      const j = y * rw + x;
      const o = ((y + y0) * W + x + x0) * 4;
      ch[0][j] = data[o]; ch[1][j] = data[o + 1]; ch[2][j] = data[o + 2];
      if (maskAt(x + x0, y + y0) > 0.5) holeIdx.push(j);
      else known[j] = 1;
    }
  }
  let anyKnown = false;
  for (let j = 0; j < rn; j++) if (known[j]) { anyKnown = true; break; }
  if (!anyKnown) return out; // nothing to fill from (the whole image is masked)

  if (f > 1) {
    // ---- Coarse level ----
    const cw = Math.ceil(rw / f), chh = Math.ceil(rh / f), cn = cw * chh;
    const cc = [new Float32Array(cn), new Float32Array(cn), new Float32Array(cn)];
    const cknown = new Uint8Array(cn);
    for (let cy = 0; cy < chh; cy++) {
      for (let cx = 0; cx < cw; cx++) {
        let s0 = 0, s1 = 0, s2 = 0, nk = 0, nt = 0;
        for (let y = cy * f; y < Math.min(rh, cy * f + f); y++) {
          for (let x = cx * f; x < Math.min(rw, cx * f + f); x++) {
            const j = y * rw + x;
            nt++;
            if (known[j]) { nk++; s0 += ch[0][j]; s1 += ch[1][j]; s2 += ch[2][j]; }
          }
        }
        const c = cy * cw + cx;
        // A cell counts as known only when all its pixels are known, so the
        // hole's edge does not bias the coarse values.
        if (nk === nt && nk > 0) {
          cknown[c] = 1;
          cc[0][c] = s0 / nk; cc[1][c] = s1 / nk; cc[2][c] = s2 / nk;
        }
      }
    }
    let anyCoarse = false;
    for (let c = 0; c < cn; c++) if (cknown[c]) { anyCoarse = true; break; }
    if (anyCoarse) {
      const cHole: number[] = [];
      for (let c = 0; c < cn; c++) if (!cknown[c]) cHole.push(c);
      onionPeel(cc, cknown.slice(), cw, chh);
      diffuse(cc, cHole, cw, chh, 60);
      // Start each fine hole pixel from the coarse fill (bilinear).
      for (const j of holeIdx) {
        const x = j % rw, y = (j / rw) | 0;
        let u = (x + 0.5) / f - 0.5, v = (y + 0.5) / f - 0.5;
        u = Math.min(cw - 1, Math.max(0, u));
        v = Math.min(chh - 1, Math.max(0, v));
        const ux = u | 0, vy = v | 0;
        const ux1 = Math.min(cw - 1, ux + 1), vy1 = Math.min(chh - 1, vy + 1);
        const tx = u - ux, ty = v - vy;
        for (let k = 0; k < 3; k++) {
          const a = cc[k][vy * cw + ux] + (cc[k][vy * cw + ux1] - cc[k][vy * cw + ux]) * tx;
          const b = cc[k][vy1 * cw + ux] + (cc[k][vy1 * cw + ux1] - cc[k][vy1 * cw + ux]) * tx;
          ch[k][j] = a + (b - a) * ty;
        }
      }
    } else {
      onionPeel(ch, known.slice(), rw, rh);
    }
  } else {
    onionPeel(ch, known.slice(), rw, rh);
  }

  // ---- Fine level diffusion ----
  diffuse(ch, holeIdx, rw, rh, Math.min(120, 40 + 6 * f));

  // ---- Grain: measure in a thin band of known pixels around the hole ----
  const BAND = 4;
  const near = new Uint8Array(rn);
  for (const j of holeIdx) {
    const x = j % rw, y = (j / rw) | 0;
    // Mark only the hole's edge pixels' neighbourhoods (cheap enough for small holes).
    if (x > 0 && y > 0 && x < rw - 1 && y < rh - 1 &&
      !known[j - 1] && !known[j + 1] && !known[j - rw] && !known[j + rw]) continue;
    for (let yy = Math.max(0, y - BAND); yy <= Math.min(rh - 1, y + BAND); yy++) {
      for (let xx = Math.max(0, x - BAND); xx <= Math.min(rw - 1, x + BAND); xx++) {
        const q = yy * rw + xx;
        if (known[q]) near[q] = 1;
      }
    }
  }
  const sq = [0, 0, 0];
  let ns = 0;
  for (let y = 1; y < rh - 1; y++) {
    for (let x = 1; x < rw - 1; x++) {
      const j = y * rw + x;
      if (!near[j]) continue;
      // Residual = pixel minus the mean of its known 3x3 neighbours.
      let c = 0;
      const s = [0, 0, 0];
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          if (!dx && !dy) continue;
          const q = j + dy * rw + dx;
          if (!known[q]) continue;
          c++;
          s[0] += ch[0][q]; s[1] += ch[1][q]; s[2] += ch[2][q];
        }
      }
      if (c < 3) continue;
      for (let k = 0; k < 3; k++) { const d = ch[k][j] - s[k] / c; sq[k] += d * d; }
      ns++;
    }
  }
  // Neighbour-mean residuals understate the grain a little; 1.05 roughly undoes that.
  const sd = ns > 0 ? sq.map((v) => Math.sqrt(v / ns) * 1.05) : [0, 0, 0];

  // ---- Write back with matching grain ----
  const rand = mulberry32((W * 73856093) ^ (H * 19349663) ^ (bx0 * 83492791) ^ by0);
  for (const j of holeIdx) {
    const x = j % rw, y = (j / rw) | 0;
    const o = ((y + y0) * W + x + x0) * 4;
    // One shared normal value keeps the grain mostly in brightness, like real noise.
    const z = gauss(rand);
    data[o] = ch[0][j] + z * sd[0];
    data[o + 1] = ch[1][j] + z * sd[1];
    data[o + 2] = ch[2][j] + z * sd[2];
  }
  return out;
}

/**
 * Onion-peel fill: each pass fills every unknown pixel that touches a known
 * pixel (8 neighbours, diagonals weighted 0.7) with the weighted average of its
 * known neighbours, then marks it known. Repeats until nothing is left.
 */
function onionPeel(chs: Float32Array[], known: Uint8Array, w: number, h: number): void {
  let remaining: number[] = [];
  for (let j = 0; j < w * h; j++) if (!known[j]) remaining.push(j);
  const vals = new Float32Array(3);
  while (remaining.length) {
    const filled: number[] = [];
    const filledVals: number[] = [];
    const next: number[] = [];
    for (const j of remaining) {
      const x = j % w, y = (j / w) | 0;
      let wsum = 0;
      vals[0] = vals[1] = vals[2] = 0;
      for (let dy = -1; dy <= 1; dy++) {
        const yy = y + dy;
        if (yy < 0 || yy >= h) continue;
        for (let dx = -1; dx <= 1; dx++) {
          if (!dx && !dy) continue;
          const xx = x + dx;
          if (xx < 0 || xx >= w) continue;
          const q = yy * w + xx;
          if (!known[q]) continue;
          const wt = dx && dy ? 0.7 : 1;
          wsum += wt;
          vals[0] += chs[0][q] * wt; vals[1] += chs[1][q] * wt; vals[2] += chs[2][q] * wt;
        }
      }
      if (wsum > 0) { filled.push(j); filledVals.push(vals[0] / wsum, vals[1] / wsum, vals[2] / wsum); }
      else next.push(j);
    }
    if (!filled.length) break; // cut off from everything known
    for (let i = 0; i < filled.length; i++) {
      const j = filled[i];
      chs[0][j] = filledVals[i * 3]; chs[1][j] = filledVals[i * 3 + 1]; chs[2][j] = filledVals[i * 3 + 2];
      known[j] = 1;
    }
    remaining = next;
  }
}

/** Diffusion (Gauss-Seidel) passes: each listed pixel becomes the mean of its in-bounds 4 neighbours. */
function diffuse(chs: Float32Array[], idx: number[], w: number, h: number, iters: number): void {
  for (let it = 0; it < iters; it++) {
    for (const j of idx) {
      const x = j % w, y = (j / w) | 0;
      let c = 0, a = 0, b = 0, d = 0;
      if (x > 0) { c++; a += chs[0][j - 1]; b += chs[1][j - 1]; d += chs[2][j - 1]; }
      if (x < w - 1) { c++; a += chs[0][j + 1]; b += chs[1][j + 1]; d += chs[2][j + 1]; }
      if (y > 0) { c++; a += chs[0][j - w]; b += chs[1][j - w]; d += chs[2][j - w]; }
      if (y < h - 1) { c++; a += chs[0][j + w]; b += chs[1][j + w]; d += chs[2][j + w]; }
      chs[0][j] = a / c; chs[1][j] = b / c; chs[2][j] = d / c;
    }
  }
}

/** Small seeded random generator (0..1). */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Standard normal sample (Box-Muller). */
function gauss(rand: () => number): number {
  const u = Math.max(1e-12, rand());
  const v = rand();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}
