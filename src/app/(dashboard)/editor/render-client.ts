"use client";

// Pixora Photo Editor: the bridge between the editor screens and the render
// engine. Decodes photos in the browser, keeps a few in memory, renders
// recipes in Web Workers (one for the live preview, one for full-size
// exports) and turns results back into canvases, blobs and data URLs.
// Nothing here uploads pixels; everything runs on the photographer's device.

import type { RGBAImage, FloatMap } from "@/lib/editor/types";
import type { Recipe } from "@/lib/editor/recipe";
import { computeStats, downscale, type ImageStats } from "@/lib/editor/analysis";
import { mapFromRgba } from "@/lib/editor/masks";
import { renderRecipe, fitLongEdge, frameInfo } from "@/lib/editor/pipeline";
import type { EditorPhotoInfo } from "./editor-store";

// ---------------------------------------------------------------- decoding

const decodeCache = new Map<string, Promise<RGBAImage>>();
const MAX_DECODED = 6;

function remember(key: string, p: Promise<RGBAImage>) {
  decodeCache.delete(key);
  decodeCache.set(key, p);
  while (decodeCache.size > MAX_DECODED) {
    const first = decodeCache.keys().next().value as string;
    decodeCache.delete(first);
  }
  p.catch(() => decodeCache.delete(key));
}

async function fetchBlob(url: string): Promise<Blob> {
  const res = await fetch(url, { credentials: "same-origin" });
  if (!res.ok) throw new Error(`Could not load the photo (${res.status})`);
  return res.blob();
}

function makeCanvas(w: number, h: number): HTMLCanvasElement | OffscreenCanvas {
  if (typeof OffscreenCanvas !== "undefined") return new OffscreenCanvas(w, h);
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  return c;
}

async function decodeUrl(url: string, maxEdge?: number | null): Promise<RGBAImage> {
  const blob = await fetchBlob(url);
  let bmp: ImageBitmap;
  try {
    bmp = await createImageBitmap(blob, { imageOrientation: "from-image" } as ImageBitmapOptions);
  } catch {
    throw new Error("This browser cannot open this photo's file type");
  }
  const scale = maxEdge ? Math.min(1, maxEdge / Math.max(bmp.width, bmp.height)) : 1;
  const w = Math.max(1, Math.round(bmp.width * scale));
  const h = Math.max(1, Math.round(bmp.height * scale));
  const canvas = makeCanvas(w, h);
  const ctx = canvas.getContext("2d") as CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D | null;
  if (!ctx) throw new Error("Canvas is not available");
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(bmp, 0, 0, w, h);
  bmp.close?.();
  const id = ctx.getImageData(0, 0, w, h);
  return { width: w, height: h, data: id.data };
}

/** The base picture a recipe starts from: the AI retouch result when set, else the photo itself. */
export function baseUrl(photo: EditorPhotoInfo, recipe?: Recipe | null) {
  return recipe?.retouchUrl || photo.src;
}

/** Decode a photo (or its retouch base) at most maxEdge on the long edge. Cached. */
export function loadOriginal(photo: EditorPhotoInfo, maxEdge?: number | null, recipe?: Recipe | null): Promise<RGBAImage> {
  const url = baseUrl(photo, recipe);
  const key = `${url}|${maxEdge ?? "full"}`;
  const hit = decodeCache.get(key);
  if (hit) {
    remember(key, hit);
    return hit;
  }
  const p = decodeUrl(url, maxEdge);
  remember(key, p);
  return p;
}

// ---------------------------------------------------------------- AI masks

const maskCache = new Map<string, Promise<FloatMap>>();

/** Load a stored AI mask picture (white = selected) as a 0..1 map. */
export function loadAiMask(url: string): Promise<FloatMap> {
  let p = maskCache.get(url);
  if (!p) {
    p = decodeUrl(url, 2048).then((img) => mapFromRgba(img.data, img.width, img.height));
    p.catch(() => maskCache.delete(url));
    maskCache.set(url, p);
  }
  return p;
}

async function masksFor(recipe: Recipe): Promise<Record<string, FloatMap>> {
  const out: Record<string, FloatMap> = {};
  await Promise.all(
    recipe.masks
      .filter((m) => m.aiUrl && !m.hidden)
      .map(async (m) => {
        try {
          out[m.id] = await loadAiMask(m.aiUrl as string);
        } catch {
          /* missing mask: the mask simply has no effect */
        }
      }),
  );
  return out;
}

// ---------------------------------------------------------------- workers

interface Lane {
  worker: Worker | null;
  has: string[]; // keys the worker holds (mirror of its 3-entry cache)
  seq: number;
  waiting: Map<number, { resolve: (img: RGBAImage) => void; reject: (e: Error) => void }>;
}

function makeLane(): Lane {
  let worker: Worker | null = null;
  try {
    if (typeof Worker !== "undefined") worker = new Worker(new URL("./render-worker.ts", import.meta.url));
  } catch {
    worker = null;
  }
  const lane: Lane = { worker, has: [], seq: 0, waiting: new Map() };
  if (worker) {
    worker.onmessage = (ev: MessageEvent) => {
      const m = ev.data as { type: string; seq: number; image?: RGBAImage; message?: string };
      const w = lane.waiting.get(m.seq);
      if (!w) return;
      lane.waiting.delete(m.seq);
      if (m.type === "done" && m.image) w.resolve(m.image);
      else w.reject(new Error(m.message || "render failed"));
    };
    worker.onerror = () => {
      lane.worker = null;
      lane.waiting.forEach((w) => w.reject(new Error("render worker stopped")));
      lane.waiting.clear();
    };
  }
  return lane;
}

let previewLane: Lane | null = null;
let fullLane: Lane | null = null;
const lane = (kind: "preview" | "full") => (kind === "preview" ? (previewLane ??= makeLane()) : (fullLane ??= makeLane()));

async function runInLane(
  kind: "preview" | "full",
  key: string,
  getImage: () => Promise<RGBAImage>,
  recipe: Recipe,
  opts: { maxEdge?: number | null; fast?: boolean; ignoreCrop?: boolean; outEdge?: number | null },
  masks: Record<string, FloatMap>,
): Promise<RGBAImage> {
  const L = lane(kind);
  if (!L.worker) {
    // No worker support: render on the main thread.
    const img = await getImage();
    let out = renderRecipe(img, recipe, { maxEdge: opts.maxEdge ?? null, fast: opts.fast, ignoreCrop: opts.ignoreCrop, aiMasks: masks });
    if (opts.outEdge) out = fitLongEdge(out, opts.outEdge);
    return out;
  }
  const send = async (withImage: boolean): Promise<RGBAImage> => {
    const seq = ++L.seq;
    let image: RGBAImage | undefined;
    if (withImage) {
      const src = await getImage();
      // copy so the cached original stays usable here
      image = { width: src.width, height: src.height, data: new Uint8ClampedArray(src.data) };
      L.has = [...L.has.filter((k) => k !== key), key].slice(-3);
    }
    return new Promise<RGBAImage>((resolve, reject) => {
      L.waiting.set(seq, { resolve, reject });
      const msg = { type: "render", seq, key, image, recipe, opts, masks };
      if (image) L.worker!.postMessage(msg, [image.data.buffer]);
      else L.worker!.postMessage(msg);
    });
  };
  try {
    return await send(!L.has.includes(key));
  } catch (e) {
    if (e instanceof Error && e.message === "missing-original") {
      L.has = L.has.filter((k) => k !== key);
      return send(true);
    }
    throw e;
  }
}

// ---------------------------------------------------------------- public API

/**
 * Live preview at maxEdge. Runs in the preview worker; when a newer preview is
 * asked for before this one starts, this one rejects with "superseded".
 */
export async function renderPreview(photo: EditorPhotoInfo, recipe: Recipe, opts: { maxEdge: number; fast?: boolean; ignoreCrop?: boolean }): Promise<RGBAImage> {
  // Decode a little larger than the preview so a crop still looks sharp.
  const crop = !opts.ignoreCrop && recipe.geo.crop ? Math.max(recipe.geo.crop.w, recipe.geo.crop.h) : 1;
  const edge = Math.min(4096, Math.ceil(opts.maxEdge / Math.max(0.25, crop)));
  const key = `${baseUrl(photo, recipe)}|${edge}`;
  const masks = await masksFor(recipe);
  return runInLane("preview", key, () => loadOriginal(photo, edge, recipe), recipe, { fast: opts.fast, ignoreCrop: opts.ignoreCrop, outEdge: opts.maxEdge }, masks);
}

/** Full quality render for export or delivery. maxEdge limits the OUTPUT long edge (null = full size). */
export async function renderFull(photo: EditorPhotoInfo, recipe: Recipe, opts: { maxEdge?: number | null } = {}): Promise<RGBAImage> {
  const masks = await masksFor(recipe);
  let srcEdge: number | null = null;
  if (opts.maxEdge) {
    const crop = recipe.geo.crop ? Math.max(recipe.geo.crop.w, recipe.geo.crop.h) : 1;
    srcEdge = Math.ceil(opts.maxEdge / Math.max(0.05, crop)) + 2;
  }
  const key = `${baseUrl(photo, recipe)}|${srcEdge ?? "full"}`;
  const img = await runInLane("full", key, () => loadOriginal(photo, srcEdge, recipe), recipe, { outEdge: opts.maxEdge ?? null }, masks);
  // A full-size original is big: let the browser drop it after an export.
  if (!opts.maxEdge) decodeCache.delete(key);
  return img;
}

const statsCache = new Map<string, Promise<{ stats: ImageStats; thumb: RGBAImage }>>();

/** On-device analysis of one photo: a 256px copy and its measurements. Cached per photo. */
export function thumbStats(photo: EditorPhotoInfo): Promise<{ stats: ImageStats; thumb: RGBAImage }> {
  let p = statsCache.get(photo.id);
  if (!p) {
    p = (async () => {
      let img: RGBAImage;
      try {
        img = await decodeUrl(photo.thumb || photo.src, 256);
      } catch {
        img = await decodeUrl(photo.src, 256);
      }
      const thumb = downscale(img, 256);
      const stats = computeStats(thumb);
      if (photo.width && photo.height) {
        stats.width = photo.width;
        stats.height = photo.height;
      }
      return { stats, thumb };
    })();
    p.catch(() => statsCache.delete(photo.id));
    statsCache.set(photo.id, p);
    if (statsCache.size > 3000) statsCache.delete(statsCache.keys().next().value as string);
  }
  return p;
}

/** Output size of a recipe for a photo whose size is known. */
export function outputSizeFor(photo: EditorPhotoInfo, recipe: Recipe) {
  if (!photo.width || !photo.height) return null;
  const f = frameInfo(photo.width, photo.height, recipe);
  return { width: f.outW, height: f.outH };
}

export function toCanvas(img: RGBAImage): HTMLCanvasElement {
  const c = document.createElement("canvas");
  c.width = img.width;
  c.height = img.height;
  const ctx = c.getContext("2d");
  if (ctx) ctx.putImageData(new ImageData(new Uint8ClampedArray(img.data), img.width, img.height), 0, 0);
  return c;
}

export function toBlob(img: RGBAImage, type: "image/jpeg" | "image/png" = "image/jpeg", quality = 0.92): Promise<Blob> {
  const c = toCanvas(img);
  return new Promise((resolve, reject) => c.toBlob((b) => (b ? resolve(b) : reject(new Error("Could not encode the picture"))), type, quality));
}

export async function toDataUrl(img: RGBAImage, type: "image/jpeg" | "image/png" = "image/jpeg", quality = 0.92): Promise<string> {
  return toCanvas(img).toDataURL(type, quality);
}
