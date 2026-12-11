import { readdir, unlink } from "fs/promises";
import path from "path";
import { NextResponse } from "next/server";
import { db } from "./db";
import { deleteStored, isStoredUrl } from "./storage";
import { PREVIEW_WIDTHS, warmRenditions } from "./previews";

// Gallery build 2026-12-11 (D01, G115): shared pieces of the token API used by
// a desktop publish plugin and by future phone apps. Everything here is plain
// JSON in, plain JSON out, with one error shape: { error: "..." }.

export function apiError(message: string, status: number, extra: Record<string, unknown> = {}) {
  return NextResponse.json({ error: message, ...extra }, { status });
}

export async function readJson(req: Request): Promise<Record<string, unknown>> {
  try {
    const body = await req.json();
    return body && typeof body === "object" && !Array.isArray(body) ? (body as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

/** A tidy display name: trimmed, single spaces, at most 120 characters. "" when unusable. */
export function cleanName(raw: unknown): string {
  if (typeof raw !== "string") return "";
  return raw.replace(/[\u0000-\u001f]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 120);
}

/** A safe file name that keeps the current extension, for "rename" sync. "" when unusable. */
export function renameKeepingExtension(current: string, raw: unknown): string {
  if (typeof raw !== "string" || !raw.trim()) return "";
  const ext = current.match(/\.[a-z0-9]+$/i)?.[0] ?? "";
  let next = raw.trim().replace(/[^a-zA-Z0-9._ -]+/g, "_").replace(/^\.+/, "").slice(0, 120);
  if (!next) return "";
  // drop a different extension the caller typed, then put the real one back
  if (ext && !next.toLowerCase().endsWith(ext.toLowerCase())) next = next.replace(/\.[a-z0-9]{1,5}$/i, "") + ext;
  return next;
}

/** Page size for list calls: 1 to 500, default 200. */
export function pageLimit(raw: string | null): number {
  const n = Math.round(Number(raw));
  if (!Number.isFinite(n) || n <= 0) return 200;
  return Math.min(500, n);
}

type PhotoRow = {
  id: string;
  setId: string;
  filename: string;
  mediaType: string;
  width: number | null;
  height: number | null;
  fileSize: number | null;
  storageKb: number;
  order: number;
  isPrivate: boolean;
  starred: boolean;
  capturedAt: Date | null;
  createdAt: Date;
  replacedAt: Date | null;
};

/** What the owner's token sees for a photo. Never a storage address or a secret. */
export function ownerPhoto(p: PhotoRow) {
  return {
    id: p.id,
    setId: p.setId,
    filename: p.filename,
    mediaType: p.mediaType,
    width: p.width,
    height: p.height,
    bytes: p.storageKb > 0 ? p.storageKb * 1024 : p.fileSize ?? null,
    order: p.order,
    isPrivate: p.isPrivate,
    starred: p.starred,
    capturedAt: p.capturedAt ? p.capturedAt.toISOString() : null,
    uploadedAt: p.createdAt.toISOString(),
    replacedAt: p.replacedAt ? p.replacedAt.toISOString() : null,
    previewUrl: p.mediaType === "VIDEO" || p.mediaType === "EMBED" ? null : `/api/preview/${p.id}?w=1024`,
  };
}

/** Remove every cached preview of a photo, so a replaced file is never shown stale. */
export async function clearRenditions(photoId: string) {
  // plain previews and watermarked previews are cached in two folders
  for (const folder of ["preview", "wm"]) {
    const dir = path.join(process.cwd(), ".cache", folder);
    let names: string[] = [];
    try {
      names = await readdir(dir);
    } catch {
      continue;
    }
    const mine = names.filter((n) => n.startsWith(`${photoId}-`));
    await Promise.all(mine.map((n) => unlink(path.join(dir, n)).catch(() => undefined)));
  }
}

/**
 * Republish: the freshly uploaded row `freshId` gives its file to the existing
 * photo `keepId`, which keeps its id, place in the set, favorites and comments.
 * The old file is removed from storage and the helper row disappears.
 */
export async function swapPhotoFile(keepId: string, freshId: string): Promise<boolean> {
  const [keep, fresh] = await Promise.all([db.photo.findUnique({ where: { id: keepId } }), db.photo.findUnique({ where: { id: freshId } })]);
  if (!keep || !fresh || keep.collectionId !== fresh.collectionId) return false;
  await db.$transaction([
    db.photo.update({
      where: { id: keep.id },
      data: {
        filename: fresh.filename,
        url: fresh.url,
        isExternal: fresh.isExternal,
        width: fresh.width,
        height: fresh.height,
        mediaType: fresh.mediaType,
        durationSec: fresh.durationSec,
        posterUrl: fresh.posterUrl,
        fileSize: fresh.fileSize,
        storageKb: fresh.storageKb,
        capturedAt: fresh.capturedAt,
        playbackUrl: fresh.playbackUrl,
        posterTime: fresh.posterTime,
        replacedAt: new Date(),
      },
    }),
    db.photo.delete({ where: { id: fresh.id } }),
  ]);
  if (!keep.isExternal && isStoredUrl(keep.url) && keep.url !== fresh.url) await deleteStored(keep.url).catch(() => undefined);
  if (keep.posterUrl && isStoredUrl(keep.posterUrl) && keep.posterUrl !== fresh.posterUrl) await deleteStored(keep.posterUrl).catch(() => undefined);
  if (keep.playbackUrl && isStoredUrl(keep.playbackUrl) && keep.playbackUrl !== fresh.playbackUrl) await deleteStored(keep.playbackUrl).catch(() => undefined);
  await clearRenditions(keep.id);
  await clearRenditions(fresh.id);
  if (fresh.mediaType === "IMAGE" || (fresh.mediaType === "RAW" && fresh.posterUrl)) void warmRenditions(keep.id);
  return true;
}

export const API_PREVIEW_WIDTHS = PREVIEW_WIDTHS;
