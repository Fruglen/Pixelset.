import { execFile } from "child_process";
import { promisify } from "util";
import os from "os";
import path from "path";
import { randomBytes } from "crypto";
import { copyFile, mkdir, readFile, rm, stat, writeFile } from "fs/promises";
import { db } from "./db";
import { b2Enabled, getToFile, keyFromStoredUrl, putFile, storedUrlFor } from "./storage";
import { safeFetchBytes } from "./safe-fetch";
import { formatRenditions, neededRenditions, parseRenditions, type RenditionHeight } from "./video-stream";

const execFileAsync = promisify(execFile);

// Film renditions (G11, G12, GLE-175). Every uploaded film gets smaller H.264
// copies: 1080p for films above 1080p (so 4K plays smoothly, and plans without
// 4K are shown and delivered at 1080p) and 720p "Data saver" for phones. Copies
// are built once, in the background, one ffmpeg at a time, and kept in storage
// next to the original under renditions/<collection>/<photo>-<h>p.mp4. The
// Photo.renditions column lists the copies that are ready.

export function renditionKey(collectionId: string, photoId: string, height: RenditionHeight): string {
  return `renditions/${collectionId}/${photoId}-${height}p.mp4`;
}

/** Where a rendition lives on local disk (dev, or no B2). */
// Kept outside public/ so a copy is only ever served through /api/video's access check.
export function localRenditionPath(key: string): string {
  return path.join(process.cwd(), ".media-private", key);
}

/** Copy the file behind a film URL to a local path without holding it all in memory. */
export async function filmToLocalFile(url: string, isExternal: boolean, dest: string): Promise<boolean> {
  const key = !isExternal ? keyFromStoredUrl(url) : null;
  if (key) {
    try {
      await copyFile(path.join(process.cwd(), "public", key), dest);
      return true;
    } catch {}
    if (b2Enabled()) return getToFile(key, dest);
    return false;
  }
  if (!isExternal) return false;
  const bytes = await safeFetchBytes(url);
  if (!bytes) return false;
  await writeFile(dest, bytes);
  return true;
}

/** ffmpeg arguments for one rendition: cap the short edge at `height`, never upscale, even dimensions. */
export function renditionArgs(input: string, output: string, height: number): string[] {
  return [
    "-v", "error",
    "-i", input,
    "-vf", `scale='if(gt(iw,ih),-2,min(${height},iw))':'if(gt(iw,ih),min(${height},ih),-2)'`,
    "-c:v", "libx264",
    "-preset", "veryfast",
    "-crf", height >= 1080 ? "22" : "26",
    "-pix_fmt", "yuv420p",
    "-c:a", "aac",
    "-b:a", "128k",
    "-movflags", "+faststart",
    "-y", output,
  ];
}

type FilmRow = { id: string; collectionId: string; url: string; isExternal: boolean; width: number | null; height: number | null; renditions: string };

/** Build one rendition and store it. Returns the stored URL or null. */
export async function buildRendition(film: FilmRow, height: RenditionHeight, localSource?: string): Promise<string | null> {
  const key = renditionKey(film.collectionId, film.id, height);
  const tmpOut = path.join(os.tmpdir(), `pixora-r-${randomBytes(6).toString("hex")}.mp4`);
  let tmpIn = localSource ?? "";
  const ownInput = !localSource;
  try {
    if (ownInput) {
      tmpIn = path.join(os.tmpdir(), `pixora-film-${randomBytes(6).toString("hex")}.bin`);
      if (!(await filmToLocalFile(film.url, film.isExternal, tmpIn))) return null;
    }
    await execFileAsync("ffmpeg", renditionArgs(tmpIn, tmpOut, height), { timeout: 60 * 60 * 1000 });
    if (b2Enabled()) {
      await putFile(key, tmpOut, "video/mp4");
      return storedUrlFor(key);
    }
    const dest = localRenditionPath(key);
    await mkdir(path.dirname(dest), { recursive: true });
    await copyFile(tmpOut, dest);
    return storedUrlFor(key);
  } catch {
    return null;
  } finally {
    await rm(tmpOut, { force: true }).catch(() => undefined);
    if (ownInput && tmpIn) await rm(tmpIn, { force: true }).catch(() => undefined);
  }
}

// One ffmpeg at a time: the web server is small, and two 4K transcodes at once
// would starve it. A film already queued is not queued twice.
const queue: string[] = [];
const queued = new Set<string>();
let running = false;

async function drain(): Promise<void> {
  if (running) return;
  running = true;
  try {
    while (queue.length) {
      const id = queue.shift()!;
      queued.delete(id);
      try {
        await buildMissingRenditions(id);
      } catch (e) {
        console.error(`[renditions] ${id}: ${(e as Error)?.message ?? e}`);
      }
    }
  } finally {
    running = false;
  }
}

/** Queue a film for its renditions. Safe to call many times. */
export function queueRenditions(photoId: string): void {
  if (process.env.PIXORA_NO_BACKGROUND_RENDITIONS === "1") return;
  if (queued.has(photoId)) return;
  queued.add(photoId);
  queue.push(photoId);
  setImmediate(() => void drain());
}

/** Build every rendition a film still needs. Returns the heights now ready. */
export async function buildMissingRenditions(photoId: string): Promise<RenditionHeight[]> {
  const film = await db.photo.findUnique({
    where: { id: photoId },
    select: { id: true, collectionId: true, url: true, isExternal: true, width: true, height: true, renditions: true, mediaType: true, deletedAt: true },
  });
  if (!film || film.mediaType !== "VIDEO" || film.deletedAt) return [];
  const ready = parseRenditions(film.renditions);
  const todo = neededRenditions(film.width, film.height).filter((h) => !ready.includes(h));
  if (!todo.length) return ready;

  // Fetch the original once for all copies.
  const tmpIn = path.join(os.tmpdir(), `pixora-film-${randomBytes(6).toString("hex")}.bin`);
  try {
    if (!(await filmToLocalFile(film.url, film.isExternal, tmpIn))) return ready;
    for (const h of todo) {
      const url = await buildRendition(film, h, tmpIn);
      if (url) {
        ready.push(h);
        await db.photo.update({ where: { id: film.id }, data: { renditions: formatRenditions(ready) } });
      }
    }
  } finally {
    await rm(tmpIn, { force: true }).catch(() => undefined);
  }
  return parseRenditions(formatRenditions(ready));
}

async function readRendition(key: string): Promise<Buffer | null> {
  try {
    const st = await stat(localRenditionPath(key));
    if (st.size > 0) return await readFile(localRenditionPath(key));
  } catch {}
  if (!b2Enabled()) return null;
  const tmp = path.join(os.tmpdir(), `pixora-m-${randomBytes(6).toString("hex")}.mp4`);
  try {
    return (await getToFile(key, tmp)) ? await readFile(tmp) : null;
  } finally {
    await rm(tmp, { force: true }).catch(() => undefined);
  }
}

/**
 * A rendition's bytes for a download (GLE-175 Mobile-Friendly at 720p, or the
 * 1080p copy that stands in for 4K on plans without 4K). Uses the stored copy
 * when it is ready, otherwise builds it now. Null when the original cannot be
 * read or ffmpeg fails: callers fall back to the original.
 */
export async function renditionBytes(
  photo: { id: string; collectionId: string; url: string; isExternal: boolean; width?: number | null; height?: number | null; renditions?: string },
  height: RenditionHeight
): Promise<{ bytes: Buffer; name: string } | null> {
  const key = renditionKey(photo.collectionId, photo.id, height);
  const name = `${photo.id}-${height}p.mp4`;
  const ready = parseRenditions(photo.renditions);
  if (ready.includes(height)) {
    const bytes = await readRendition(key);
    if (bytes) return { bytes, name };
  }
  const url = await buildRendition(
    { id: photo.id, collectionId: photo.collectionId, url: photo.url, isExternal: photo.isExternal, width: photo.width ?? null, height: photo.height ?? null, renditions: photo.renditions ?? "" },
    height
  );
  if (!url) return null;
  await db.photo
    .update({ where: { id: photo.id }, data: { renditions: formatRenditions([...ready, height]) } })
    .catch(() => undefined);
  const bytes = await readRendition(key);
  return bytes ? { bytes, name } : null;
}

/** GLE-175: the Mobile-Friendly film download (720p). */
export async function mobileRendition(photo: {
  id: string;
  collectionId: string;
  url: string;
  isExternal: boolean;
  width?: number | null;
  height?: number | null;
  renditions?: string;
}): Promise<{ bytes: Buffer; name: string } | null> {
  const r = await renditionBytes(photo, 720);
  return r ? { bytes: r.bytes, name: `${photo.id}-mobile.mp4` } : null;
}
