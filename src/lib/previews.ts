import { mkdir, readFile, rename, stat, writeFile } from "fs/promises";
import path from "path";
import { loadPhotoBytes } from "./watermark";
import { b2Enabled, getBytes, putBuffer } from "./storage";
import { withRenderSlot } from "./render-slots";

// Phase 5B platform: photographer controlled preview renditions.
//
// Gallery previews are generated with sharp at the photographer's chosen
// longest edge and JPEG quality (Settings, Gallery, Preview quality) and
// cached on disk. Originals are never touched and still download untouched.

export const PREVIEW_SIZES = [1024, 1600, 2048, 2560, 3200];
// Fix batch 2026-11-20 (client complaint 6): three standard renditions,
// generated at upload time: 640 for grids, 1024 for large grids and phones,
// 2048 for the full screen view. Larger account sizes add 2560 and 3200.
export const STANDARD_RENDITIONS = [640, 1024, 2048];
export const PREVIEW_WIDTHS = [640, 1024, 2048, 2560, 3200];
export const QUALITY_MIN = 60;
export const QUALITY_MAX = 95;

export function clampPreviewSize(n: number): number {
  return PREVIEW_SIZES.includes(n) ? n : 2048;
}
export function clampQuality(n: number): number {
  return Math.min(QUALITY_MAX, Math.max(QUALITY_MIN, Math.round(n || 85)));
}

/** Pick the rendition width for a request: the next standard width, capped by the account size. */
export function renditionWidth(asked: number, maxSize: number): number {
  const w = PREVIEW_WIDTHS.find((x) => x >= (asked || 1600)) ?? PREVIEW_WIDTHS[PREVIEW_WIDTHS.length - 1];
  return Math.min(w, clampPreviewSize(maxSize));
}

// Gallery build 2026-12-11 (G16): optional sharpening after the resize.
// "standard" is the resize on its own (what every account had before), so
// existing cached previews stay valid; "light" and "strong" add a sharpening
// pass and are cached under their own file names.
export const SHARPEN_LEVELS = [
  { id: "standard", label: "None (resize only)", sigma: 0 },
  { id: "light", label: "Light", sigma: 0.5 },
  { id: "strong", label: "Strong", sigma: 1.0 },
] as const;
export function sharpenSigma(level: string | undefined | null): number {
  return SHARPEN_LEVELS.find((l) => l.id === level)?.sigma ?? 0;
}
function sharpenTag(level: string | undefined | null): string {
  return sharpenSigma(level) > 0 ? `-s${level}` : "";
}

export function renditionFile(photoId: string, width: number, quality: number, sharpen?: string): string {
  return path.join(process.cwd(), ".cache", "preview", `${photoId}-${width}-q${quality}${sharpenTag(sharpen)}.jpg`);
}

/** True when the rendition is already on disk (generated at upload or on an earlier view). */
export async function renditionCached(photoId: string, width: number, quality: number): Promise<boolean> {
  try {
    await stat(renditionFile(photoId, width, quality));
    return true;
  } catch {
    return false;
  }
}

/** The widths generated for an account: the standard set, capped by its preview size. */
export function accountRenditionWidths(previewSize: number): number[] {
  const max = clampPreviewSize(previewSize);
  return Array.from(new Set(STANDARD_RENDITIONS.map((w) => Math.min(w, max))));
}

// One rendition job at a time per process: an upload burst must not run
// dozens of sharp resizes in parallel on a small instance.
let queue: Promise<unknown> = Promise.resolve();

/**
 * Generate a photo's standard renditions at the account's quality setting.
 * Runs in the background after an upload is stored; failures are harmless
 * because the preview route renders any missing rendition on first view.
 */
export function warmRenditions(photoId: string): Promise<number[]> {
  const job = queue.then(async () => {
    const photo = await (await import("./db")).db.photo.findUnique({
      where: { id: photoId },
      include: { collection: { select: { user: { select: { previewSize: true, previewQuality: true, previewSharpen: true } } } } },
    });
    if (!photo) return [];
    const src = photo.mediaType === "RAW" ? photo.posterUrl : photo.mediaType === "IMAGE" ? photo.url : "";
    if (!src || /\.gif$/i.test(src)) return [];
    const quality = clampQuality(photo.collection.user.previewQuality);
    const done: number[] = [];
    // Largest first: the smaller sizes are then cut from the cached large
    // rendition instead of decoding the multi-MB original three times.
    const widths = [...accountRenditionWidths(photo.collection.user.previewSize)].sort((a, b) => b - a);
    for (const w of widths) {
      const out = await previewRendition({ id: photo.id, url: src, isExternal: photo.isExternal && photo.mediaType === "IMAGE" }, w, quality, photo.collection.user.previewSharpen);
      if (out) done.push(w);
    }
    return done;
  });
  queue = job.catch(() => undefined);
  return job.catch(() => []);
}

// ---------------------------------------------------------------------------
// Mobile fix 2026-12-10 (gallery photos failing / slow to load on phones).
//
// Root causes found in this pipeline:
//  1. Every on-demand rendition ran its own unbounded sharp job. A phone
//     opening a gallery fires 20-40 tile requests at once; on a cold instance
//     (the .cache disk is wiped on every Render deploy) that meant 20-40
//     parallel decodes of 10-50 MB originals on a 512 MB server, which starved
//     memory and made a share of the requests fail (tiles never loaded).
//  2. Two requests for the same rendition both rendered it.
//  3. A 640px tile was always cut from the full original even when a 2048px
//     rendition of the same photo was already cached next to it.
//  4. Renditions lived only on the ephemeral disk, so after each deploy every
//     photo was re-rendered from its original on first view.
//
// Fixes: a small render slot limiter shared with the watermark route, an
// in-flight map so identical requests share one job, deriving smaller sizes
// from the largest cached rendition, and (when B2 is configured) a durable
// copy of each rendition under renditions/<photoId>/ that cold instances read
// instead of re-rendering.
// ---------------------------------------------------------------------------

/** Durable copy of a rendition in object storage (B2 only). */
export function renditionKey(photoId: string, width: number, quality: number, sharpen?: string): string {
  return `renditions/${photoId}/${width}-q${quality}${sharpenTag(sharpen)}.jpg`;
}

async function readCachedRendition(file: string): Promise<Buffer | null> {
  try {
    await stat(file);
    return await readFile(file);
  } catch {
    return null;
  }
}

async function writeCachedRendition(file: string, out: Buffer): Promise<void> {
  await mkdir(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.${Date.now()}.tmp`;
  await writeFile(tmp, out);
  await rename(tmp, file);
}

/**
 * Bytes to resize from: the smallest cached rendition that is still larger
 * than the requested width (already rotated and colour-managed), else the
 * original file.
 */
async function renditionSource(
  photo: { id: string; url: string; isExternal: boolean },
  width: number,
  quality: number
): Promise<Buffer | null> {
  for (const w of PREVIEW_WIDTHS) {
    if (w <= width) continue;
    const larger = await readCachedRendition(renditionFile(photo.id, w, quality));
    if (larger) return larger;
  }
  return loadPhotoBytes(photo.url, photo.isExternal);
}

const inflight = new Map<string, Promise<Buffer | null>>();

/** Cached JPEG rendition of a photo at a width and quality. */
export async function previewRendition(
  photo: { id: string; url: string; isExternal: boolean },
  width: number,
  quality: number,
  sharpen?: string
): Promise<Buffer | null> {
  const file = renditionFile(photo.id, width, quality, sharpen);
  const key = renditionKey(photo.id, width, quality, sharpen);
  const cached = await readCachedRendition(file);
  if (cached) return cached;

  const running = inflight.get(file);
  if (running) return running;

  const job = (async (): Promise<Buffer | null> => {
    // Durable copy from an earlier instance (survives deploys).
    if (b2Enabled()) {
      const stored = await getBytes(key);
      if (stored && stored.length > 0) {
        await writeCachedRendition(file, stored).catch(() => undefined);
        return stored;
      }
    }
    return withRenderSlot(async () => {
      // Another request may have finished this rendition while we waited.
      const now = await readCachedRendition(file);
      if (now) return now;
      // The source is the original or a larger rendition WITHOUT sharpening,
      // so the sharpening pass below is only ever applied once.
      const src = await renditionSource(photo, width, quality);
      if (!src) return null;
      try {
        const sharp = (await import("sharp")).default;
        let img = sharp(src, { limitInputPixels: 300_000_000 })
          .rotate()
          .resize({ width, height: width, fit: "inside", withoutEnlargement: true });
        const sigma = sharpenSigma(sharpen);
        if (sigma > 0) img = img.sharpen({ sigma });
        const out = await img
          .jpeg({ quality, mozjpeg: true, chromaSubsampling: quality >= 90 ? "4:4:4" : "4:2:0" })
          .toBuffer();
        await writeCachedRendition(file, out).catch(() => undefined);
        if (b2Enabled()) {
          // Best effort, after responding: the next cold instance reads this
          // ~100-500 KB file instead of the multi-MB original.
          putBuffer(key, out, "image/jpeg").catch(() => undefined);
        }
        return out;
      } catch {
        return null;
      }
    });
  })();
  inflight.set(file, job);
  try {
    return await job;
  } finally {
    inflight.delete(file);
  }
}
