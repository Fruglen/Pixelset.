// Pixora Photo Editor: turning a mask from the recipe into a weight map.
//
// A weight map is one float per pixel, 0 (untouched) to 1 (full local
// adjustment). Masks are described in normalised coordinates of the
// original photo, so they can be drawn at any size: the 1600 px preview and
// the full size export get the same mask.

import type { Mask, BrushStroke } from "./recipe";
import type { FloatMap } from "./types";

const smooth = (t: number) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));

/** Bilinear resize of a weight map to a new size. */
export function resizeMap(map: FloatMap, w: number, h: number): Float32Array {
  if (map.width === w && map.height === h) return map.data;
  const out = new Float32Array(w * h);
  const sx = map.width / w;
  const sy = map.height / h;
  for (let y = 0; y < h; y++) {
    const fy = Math.min(map.height - 1, Math.max(0, (y + 0.5) * sy - 0.5));
    const y0 = Math.floor(fy);
    const y1 = Math.min(map.height - 1, y0 + 1);
    const ty = fy - y0;
    for (let x = 0; x < w; x++) {
      const fx = Math.min(map.width - 1, Math.max(0, (x + 0.5) * sx - 0.5));
      const x0 = Math.floor(fx);
      const x1 = Math.min(map.width - 1, x0 + 1);
      const tx = fx - x0;
      const a = map.data[y0 * map.width + x0];
      const b = map.data[y0 * map.width + x1];
      const c = map.data[y1 * map.width + x0];
      const d = map.data[y1 * map.width + x1];
      out[y * w + x] = (a * (1 - tx) + b * tx) * (1 - ty) + (c * (1 - tx) + d * tx) * ty;
    }
  }
  return out;
}

/** Paint brush strokes onto a map. Paint strokes raise the weight, erase strokes lower it. */
export function paintStrokes(out: Float32Array, w: number, h: number, strokes: BrushStroke[]) {
  for (const s of strokes) {
    const radius = Math.max(0.75, s.size * w);
    const hard = 1 - s.feather / 100; // fraction of the radius at full strength
    const flow = s.flow / 100;
    const pts = s.points.map(([x, y]) => [x * w, y * h] as [number, number]);
    if (pts.length === 1) pts.push([pts[0][0] + 0.01, pts[0][1]]);
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (const [x, y] of pts) {
      if (x < minX) minX = x;
      if (y < minY) minY = y;
      if (x > maxX) maxX = x;
      if (y > maxY) maxY = y;
    }
    const x0 = Math.max(0, Math.floor(minX - radius));
    const x1 = Math.min(w - 1, Math.ceil(maxX + radius));
    const y0 = Math.max(0, Math.floor(minY - radius));
    const y1 = Math.min(h - 1, Math.ceil(maxY + radius));
    if (x1 < x0 || y1 < y0) continue;
    // Distance field of this stroke inside its bounding box.
    const bw = x1 - x0 + 1;
    const dist = new Float32Array(bw * (y1 - y0 + 1)).fill(Infinity);
    for (let i = 0; i < pts.length - 1; i++) {
      const [ax, ay] = pts[i];
      const [bx, by] = pts[i + 1];
      const dx = bx - ax, dy = by - ay;
      const len2 = dx * dx + dy * dy || 1e-6;
      const sx0 = Math.max(x0, Math.floor(Math.min(ax, bx) - radius));
      const sx1 = Math.min(x1, Math.ceil(Math.max(ax, bx) + radius));
      const sy0 = Math.max(y0, Math.floor(Math.min(ay, by) - radius));
      const sy1 = Math.min(y1, Math.ceil(Math.max(ay, by) + radius));
      for (let y = sy0; y <= sy1; y++) {
        for (let x = sx0; x <= sx1; x++) {
          const px = x + 0.5, py = y + 0.5;
          let t = ((px - ax) * dx + (py - ay) * dy) / len2;
          t = t < 0 ? 0 : t > 1 ? 1 : t;
          const qx = ax + t * dx - px, qy = ay + t * dy - py;
          const d = Math.sqrt(qx * qx + qy * qy);
          const k = (y - y0) * bw + (x - x0);
          if (d < dist[k]) dist[k] = d;
        }
      }
    }
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        const d = dist[(y - y0) * bw + (x - x0)] / radius;
        if (d >= 1) continue;
        const v = (d <= hard ? 1 : 1 - smooth((d - hard) / Math.max(1e-3, 1 - hard))) * flow;
        const i = y * w + x;
        if (s.erase) out[i] = out[i] * (1 - v);
        else out[i] = out[i] + (1 - out[i]) * v;
      }
    }
  }
}

export interface MaskSources {
  /** Sky weight map of the image being rendered (computed lazily). */
  sky?: () => FloatMap;
  /** The stored AI subject map for this mask, any size (white = subject). */
  ai?: FloatMap | null;
}

/**
 * Weight map for one mask at the given size. Returns null when the mask has
 * nothing to show (an AI mask whose picture has not loaded).
 */
export function rasterizeMask(mask: Mask, w: number, h: number, src: MaskSources = {}): Float32Array | null {
  let out = new Float32Array(w * h);
  if (mask.kind === "linear" && mask.linear) {
    const { x1, y1, x2, y2 } = mask.linear;
    const ax = x1 * w, ay = y1 * h, dx = (x2 - x1) * w, dy = (y2 - y1) * h;
    const len2 = dx * dx + dy * dy || 1e-6;
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const t = ((x + 0.5 - ax) * dx + (y + 0.5 - ay) * dy) / len2;
        out[y * w + x] = 1 - smooth(t);
      }
    }
  } else if (mask.kind === "radial" && mask.radial) {
    const { cx, cy, rx, ry, angle, feather } = mask.radial;
    const ca = Math.cos((angle * Math.PI) / 180), sa = Math.sin((angle * Math.PI) / 180);
    const inner = 1 - feather / 100;
    const ex = Math.max(1, rx * w), ey = Math.max(1, ry * h);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const px = x + 0.5 - cx * w, py = y + 0.5 - cy * h;
        const u = (px * ca + py * sa) / ex;
        const v = (-px * sa + py * ca) / ey;
        const d = Math.sqrt(u * u + v * v);
        out[y * w + x] = d <= inner ? 1 : d >= 1 ? 0 : 1 - smooth((d - inner) / Math.max(1e-3, 1 - inner));
      }
    }
  } else if (mask.kind === "sky") {
    if (!src.sky) return null;
    out = Float32Array.from(resizeMap(src.sky(), w, h));
  } else if (mask.kind === "subject" || mask.kind === "background") {
    if (!src.ai) return null;
    out = Float32Array.from(resizeMap(src.ai, w, h));
    if (mask.kind === "background") for (let i = 0; i < out.length; i++) out[i] = 1 - out[i];
  }
  // Brush strokes paint the brush mask and refine every other kind.
  if (mask.strokes && mask.strokes.length) paintStrokes(out, w, h, mask.strokes);
  if (mask.invert) for (let i = 0; i < out.length; i++) out[i] = 1 - out[i];
  const op = mask.opacity / 100;
  if (op < 1) for (let i = 0; i < out.length; i++) out[i] *= op;
  return out;
}

/** Decode a mask picture (white = 1) from RGBA pixels into a weight map. */
export function mapFromRgba(data: Uint8ClampedArray, width: number, height: number): FloatMap {
  const out = new Float32Array(width * height);
  for (let i = 0, j = 0; j < out.length; i += 4, j++) {
    out[j] = ((data[i] * 0.299 + data[i + 1] * 0.587 + data[i + 2] * 0.114) / 255) * (data[i + 3] / 255);
  }
  return { width, height, data: out };
}
