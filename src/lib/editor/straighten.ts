// Pixora Photo Editor: automatic straightening (find the tilt of the horizon).
//
// Pure TypeScript, no DOM, no dependencies: runs in the browser and in Node.
//
// SIGN CONVENTION (read this before using the result):
//   Image coordinates have x growing to the right and y growing DOWN.
//   The returned `angle` is how many degrees to rotate the image so its lines
//   become level, clockwise-positive (as you see it on screen).
//   Example: a horizon that runs from (0, h/2) to (w, h/2 + w*tan 3deg), so it
//   drops 3 degrees going right, means the scene is tilted 3 degrees clockwise.
//   To level it we rotate 3 degrees counter-clockwise, so angle = -3.
//   A horizon that rises 5 degrees going right gives angle = +5.
//
// How it works:
//   1. Shrink to at most 640 px on the long edge, turn grey, soften slightly.
//   2. Scharr (Sobel-style) gradients. Keep only strong edges.
//   3. For each strong edge pixel, work out how far its line is from level
//      (for near-horizontal lines) or from plumb (for near-vertical lines).
//      Both give the same "tilt" number, so they vote together.
//   4. Weighted histogram of the tilt in 0.1 degree bins within +-15 degrees,
//      smoothed, peak picked, then refined with a local weighted mean.
//   5. Confidence comes from how much of the vote sits in the peak compared
//      with how spread out it is. No clear peak: angle 0, low confidence.

import type { RGBAImage } from "./types";

const MAX_SIDE = 640;
const RANGE = 15; // degrees either side of level
const BINS_PER_DEG = 10; // 0.1 degree bins
const NBINS = RANGE * 2 * BINS_PER_DEG + 1; // 301 bins, centre bin = level
const RAD = 180 / Math.PI;

/** Box-average the image down to at most `maxSide` on the long edge, as grey 0..255. */
function greyDown(img: RGBAImage, maxSide: number): { w: number; h: number; g: Float32Array } {
  const { width: W, height: H, data } = img;
  const k = Math.max(1, Math.ceil(Math.max(W, H) / maxSide));
  const w = Math.max(1, Math.floor(W / k));
  const h = Math.max(1, Math.floor(H / k));
  const g = new Float32Array(w * h);
  const inv = 1 / (k * k);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let s = 0;
      for (let yy = y * k; yy < y * k + k; yy++) {
        let i = (yy * W + x * k) * 4;
        for (let xx = 0; xx < k; xx++, i += 4) {
          s += 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
        }
      }
      g[y * w + x] = s * inv;
    }
  }
  return { w, h, g };
}

/** One pass of a [1 2 1] / 4 blur across and down, with clamped edges. */
function binomialBlur(src: Float32Array, w: number, h: number): Float32Array {
  const tmp = new Float32Array(w * h);
  const out = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    const row = y * w;
    for (let x = 0; x < w; x++) {
      const l = src[row + (x > 0 ? x - 1 : x)], r = src[row + (x < w - 1 ? x + 1 : x)];
      tmp[row + x] = (l + 2 * src[row + x] + r) * 0.25;
    }
  }
  for (let y = 0; y < h; y++) {
    const up = (y > 0 ? y - 1 : y) * w, dn = (y < h - 1 ? y + 1 : y) * w, row = y * w;
    for (let x = 0; x < w; x++) out[row + x] = (tmp[up + x] + 2 * tmp[row + x] + tmp[dn + x]) * 0.25;
  }
  return out;
}

export function autoStraighten(img: RGBAImage): { angle: number; confidence: number } {
  if (img.width < 8 || img.height < 8) return { angle: 0, confidence: 0 };
  const { w, h, g: raw } = greyDown(img, MAX_SIDE);
  if (w < 5 || h < 5) return { angle: 0, confidence: 0 };
  // Soften very sharp edges first (about a 1 px Gaussian). On a one-pixel-wide
  // edge each pixel's gradient direction depends on where the edge happens to
  // cross it; a slight blur makes every pixel along a line point the same way.
  const g = binomialBlur(binomialBlur(raw, w, h), w, h);

  // Gradients (skip the 1 px border so the image frame never counts as a line).
  const n = w * h;
  const gxA = new Float32Array(n);
  const gyA = new Float32Array(n);
  const mag = new Float32Array(n);
  const magHist = new Uint32Array(1500);
  let count = 0;
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const i = y * w + x;
      const tl = g[i - w - 1], tc = g[i - w], tr = g[i - w + 1];
      const ml = g[i - 1], mr = g[i + 1];
      const bl = g[i + w - 1], bc = g[i + w], br = g[i + w + 1];
      // Scharr weights (3, 10, 3), scaled by 1/4 to match Sobel's range.
      // Scharr is far more even across directions than Sobel, which matters
      // when we want tilt to a tenth of a degree.
      const gx = (3 * (tr + br - tl - bl) + 10 * (mr - ml)) * 0.25;
      const gy = (3 * (bl + br - tl - tr) + 10 * (bc - tc)) * 0.25;
      const m = Math.sqrt(gx * gx + gy * gy);
      gxA[i] = gx;
      gyA[i] = gy;
      mag[i] = m;
      magHist[Math.min(1499, m | 0)]++;
      count++;
    }
  }

  // "Strong" edge threshold: at least 40 (a soft 10-level step), and at least
  // 30% of the 99.5th percentile magnitude so faint texture does not vote.
  let target = count * 0.995, acc = 0, p995 = 0;
  for (let b = 0; b < 1500; b++) {
    acc += magHist[b];
    if (acc >= target) { p995 = b; break; }
  }
  const thresh = Math.max(40, 0.3 * p995);

  // Vote for the tilt of each strong edge.
  const hist = new Float64Array(NBINS);
  const cnt = new Uint32Array(NBINS);
  let totalW = 0; // every strong edge, any orientation
  let rangeW = 0; // strong edges within +-15 degrees of level or plumb
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const i = y * w + x;
      const m = mag[i];
      if (m < thresh) continue;
      const gx = gxA[i], gy = gyA[i];
      const wt = m - thresh * 0.5;
      totalW += wt;
      // Line direction is perpendicular to the gradient.
      // Near-horizontal line (gradient mostly vertical): tilt = atan(-gx/gy).
      // Near-vertical line (gradient mostly horizontal): tilt = atan(gy/gx).
      // Both equal the clockwise tilt of the scene (see the convention above).
      const dev = Math.abs(gy) >= Math.abs(gx) ? Math.atan(-gx / gy) * RAD : Math.atan(gy / gx) * RAD;
      if (dev < -RANGE || dev > RANGE) continue;
      const b = Math.round((dev + RANGE) * BINS_PER_DEG);
      hist[b] += wt;
      cnt[b]++;
      rangeW += wt;
    }
  }
  if (rangeW <= 0) return { angle: 0, confidence: 0 };

  // Smooth with a small Gaussian (sigma 0.3 degrees) and find the peak.
  const sigma = 3;
  const rad = 9;
  const ker: number[] = [];
  for (let d = -rad; d <= rad; d++) ker.push(Math.exp(-(d * d) / (2 * sigma * sigma)));
  let best = -1, bestV = -1;
  for (let b = 0; b < NBINS; b++) {
    let s = 0;
    for (let d = -rad; d <= rad; d++) {
      const j = b + d;
      if (j >= 0 && j < NBINS) s += hist[j] * ker[d + rad];
    }
    // Ties go to the bin nearest level, so a flat histogram reads as 0.
    if (s > bestV + 1e-9 || (Math.abs(s - bestV) <= 1e-9 && Math.abs(b - (NBINS >> 1)) < Math.abs(best - (NBINS >> 1)))) {
      bestV = s;
      best = b;
    }
  }

  // Rough tilt from the histogram: weighted mean of the raw votes within
  // +-0.6 degrees of the peak.
  let sw = 0, swd = 0;
  for (let b = Math.max(0, best - 6); b <= Math.min(NBINS - 1, best + 6); b++) {
    sw += hist[b];
    swd += hist[b] * (b / BINS_PER_DEG - RANGE);
  }
  const rough = sw > 0 ? swd / sw : best / BINS_PER_DEG - RANGE;

  // Refine with a structure tensor over the edges that voted within +-2
  // degrees of the rough tilt. Averaging gradient vectors (as a tensor) is
  // less biased than averaging per-pixel angles, which pixel steps on a
  // slanted edge pull towards level. Near-vertical edges have their gradient
  // turned 90 degrees so they line up with the near-horizontal ones.
  let sxx = 0, syy = 0, sxy = 0;
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const i = y * w + x;
      if (mag[i] < thresh) continue;
      let gx = gxA[i], gy = gyA[i];
      const horiz = Math.abs(gy) >= Math.abs(gx);
      const dev = horiz ? Math.atan(-gx / gy) * RAD : Math.atan(gy / gx) * RAD;
      if (Math.abs(dev - rough) > 2) continue;
      if (!horiz) { const t = gx; gx = -gy; gy = t; }
      sxx += gx * gx; syy += gy * gy; sxy += gx * gy;
    }
  }
  // Main gradient direction phi; for a line tilted by t its normal points at 90 + t degrees.
  let tilt = rough;
  if (sxx + syy > 0) {
    let t = 0.5 * Math.atan2(2 * sxy, sxx - syy) * RAD - 90;
    while (t <= -90) t += 180;
    while (t > 90) t -= 180;
    if (Math.abs(t - rough) <= 2) tilt = t;
  }

  // Confidence.
  //  c1: share of the in-range vote within +-1 degree of the peak, rescaled so
  //      a uniform spread (2 of 30 degrees) scores 0 and a single line scores 1.
  //  c2: enough pixels back the peak (about a quarter of the short side).
  //  c3: the in-range edges are not a small minority of all strong edges.
  const peakBin = Math.round((tilt + RANGE) * BINS_PER_DEG);
  let peakW = 0, peakN = 0;
  for (let b = Math.max(0, peakBin - 10); b <= Math.min(NBINS - 1, peakBin + 10); b++) {
    peakW += hist[b];
    peakN += cnt[b];
  }
  const base = 2 / (2 * RANGE);
  const frac = peakW / rangeW;
  const c1 = Math.min(1, Math.max(0, (frac - base) / (1 - base)));
  const c2 = Math.min(1, peakN / (0.25 * Math.min(w, h)));
  const c3 = Math.min(1, (rangeW / totalW) * 1.5);
  const confidence = Math.round(Math.min(1, c1 * c2 * c3) * 1000) / 1000;

  if (confidence < 0.12) return { angle: 0, confidence };
  // Rotate the opposite way to the tilt to level it.
  let angle = Math.round(-tilt * 10) / 10;
  if (angle === 0) angle = 0; // no -0
  angle = Math.max(-RANGE, Math.min(RANGE, angle));
  return { angle, confidence };
}
