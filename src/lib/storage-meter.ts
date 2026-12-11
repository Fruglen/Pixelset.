import { stat } from "fs/promises";
import path from "path";
import { db } from "./db";
import { isFreePlan, planFor, type PlanState } from "./plans";
import { FREE_STORAGE_BYTES, PLAN_RAW_STORAGE_BYTES, PLAN_STORAGE_BYTES, STORAGE_ADDON_BLOCK_BYTES } from "./pricing";

// Gallery build 2026-12-11: real storage metering.
//
// Every stored item carries Photo.storageKb (kilobytes: the original plus any
// playback copy made for it). The account's limit comes from ONE constant per
// plan in src/lib/pricing.ts, plus any extra-storage blocks on the billing
// state. Uploads that would go over the limit are refused before bytes are
// kept (see precheckUpload in uploads.ts).

const KB = 1024;

export function kbFor(bytes: number): number {
  return Math.max(0, Math.ceil(bytes / KB));
}

/** fileSize is a 32-bit column: clamp so a 4 GB film still saves (storageKb holds the true size). */
export function clampFileSize(bytes: number): number {
  return Math.min(Math.max(0, Math.round(bytes)), 2147483647);
}

/** Storage limit in bytes for a plan state (plan + extra-storage blocks). */
export function storageLimitBytes(plan: Pick<PlanState, "gallery" | "website" | "studio" | "billing">): number {
  const base = isFreePlan(plan) ? FREE_STORAGE_BYTES : PLAN_STORAGE_BYTES;
  const blocks = plan.billing?.addOns?.extraStorageBlocks ?? 0;
  return base + blocks * STORAGE_ADDON_BLOCK_BYTES;
}

/** RAW cap in bytes: free accounts cannot store RAW; paid accounts get the RAW cap plus add-on blocks. */
export function rawLimitBytes(plan: Pick<PlanState, "gallery" | "website" | "studio" | "billing">): number {
  if (isFreePlan(plan)) return 0;
  const blocks = plan.billing?.addOns?.extraStorageBlocks ?? 0;
  return PLAN_RAW_STORAGE_BYTES + blocks * STORAGE_ADDON_BLOCK_BYTES;
}

export function formatStorage(bytes: number): string {
  if (!Number.isFinite(bytes)) return "Unlimited";
  if (bytes >= 1024 ** 4) return `${trim(bytes / 1024 ** 4)} TB`;
  if (bytes >= 1024 ** 3) return `${trim(bytes / 1024 ** 3)} GB`;
  if (bytes >= 1024 ** 2) return `${trim(bytes / 1024 ** 2)} MB`;
  return `${Math.max(0, Math.round(bytes / 1024))} KB`;
}
function trim(n: number): string {
  return n >= 100 ? String(Math.round(n)) : n.toFixed(1).replace(/\.0$/, "");
}

export interface StorageUsage {
  usedBytes: number;
  limitBytes: number;
  rawBytes: number;
  rawLimitBytes: number;
  videoBytes: number;
  photoBytes: number;
  percent: number;
  free: boolean;
}

export async function storageUsage(userId: string): Promise<StorageUsage> {
  const [plan, groups] = await Promise.all([
    planFor(userId),
    db.photo.groupBy({ by: ["mediaType"], where: { collection: { userId } }, _sum: { storageKb: true } }),
  ]);
  let raw = 0;
  let video = 0;
  let photo = 0;
  for (const g of groups) {
    const b = (g._sum.storageKb ?? 0) * KB;
    if (g.mediaType === "RAW") raw += b;
    else if (g.mediaType === "VIDEO") video += b;
    else photo += b;
  }
  const used = raw + video + photo;
  const limit = storageLimitBytes(plan);
  return {
    usedBytes: used,
    limitBytes: limit,
    rawBytes: raw,
    rawLimitBytes: rawLimitBytes(plan),
    videoBytes: video,
    photoBytes: photo,
    percent: limit > 0 ? Math.min(100, Math.round((used / limit) * 1000) / 10) : 100,
    free: isFreePlan(plan),
  };
}

/** Pure check used by uploads and tests. Returns a friendly message when the file does not fit. */
export function storageRefusal(opts: {
  name: string;
  size: number;
  mediaType: string;
  usage: Pick<StorageUsage, "usedBytes" | "limitBytes" | "rawBytes" | "rawLimitBytes">;
}): string | null {
  const { name, size, mediaType, usage } = opts;
  if (usage.usedBytes + size > usage.limitBytes) {
    const left = Math.max(0, usage.limitBytes - usage.usedBytes);
    return `${name}: not enough storage. You have used ${formatStorage(usage.usedBytes)} of ${formatStorage(usage.limitBytes)} and this file is ${formatStorage(size)} (${formatStorage(left)} left). Free up space in Storage, or add more storage in Settings > Plan.`;
  }
  if (mediaType === "RAW" && usage.rawLimitBytes > 0 && usage.rawBytes + size > usage.rawLimitBytes) {
    return `${name}: your RAW storage is full (${formatStorage(usage.rawBytes)} of ${formatStorage(usage.rawLimitBytes)}). Remove some RAW files in Storage, or add more storage in Settings > Plan.`;
  }
  return null;
}

/** Per-collection breakdown, biggest first. */
export async function storageByCollection(userId: string) {
  const [groups, cols] = await Promise.all([
    db.photo.groupBy({
      by: ["collectionId", "mediaType"],
      where: { collection: { userId } },
      _sum: { storageKb: true },
      _count: { _all: true },
    }),
    db.collection.findMany({ where: { userId }, select: { id: true, name: true, slug: true, deletedAt: true, createdAt: true } }),
  ]);
  const map = new Map<string, { bytes: number; items: number; rawBytes: number; videoBytes: number }>();
  for (const g of groups) {
    const row = map.get(g.collectionId) ?? { bytes: 0, items: 0, rawBytes: 0, videoBytes: 0 };
    const b = (g._sum.storageKb ?? 0) * KB;
    row.bytes += b;
    row.items += g._count._all;
    if (g.mediaType === "RAW") row.rawBytes += b;
    if (g.mediaType === "VIDEO") row.videoBytes += b;
    map.set(g.collectionId, row);
  }
  return cols
    .map((c) => ({ ...c, ...(map.get(c.id) ?? { bytes: 0, items: 0, rawBytes: 0, videoBytes: 0 }) }))
    .sort((a, b) => b.bytes - a.bytes);
}

/**
 * Older rows (and seeded demo files) were saved before metering. Measure
 * locally stored files that still read 0 KB so the meter is honest. Bounded,
 * so it is cheap to call when the Storage page opens.
 */
export async function backfillStorage(userId: string, max = 400): Promise<number> {
  const rows = await db.photo.findMany({
    where: { collection: { userId }, storageKb: 0, isExternal: false, mediaType: { not: "EMBED" } },
    select: { id: true, url: true, fileSize: true, playbackUrl: true },
    take: max,
  });
  let fixed = 0;
  for (const r of rows) {
    let bytes = r.fileSize ?? 0;
    if (!bytes && r.url.startsWith("/uploads/")) {
      try {
        bytes = (await stat(path.join(process.cwd(), "public", r.url))).size;
      } catch {}
    }
    if (!bytes && r.url.startsWith("/media/")) {
      try {
        const { headObject } = await import("./storage");
        const head = await headObject(r.url.replace(/^\/media\//, ""));
        if (head.state === "found") bytes = head.size;
      } catch {}
    }
    if (r.playbackUrl.startsWith("/uploads/")) {
      try {
        bytes += (await stat(path.join(process.cwd(), "public", r.playbackUrl))).size;
      } catch {}
    }
    if (bytes > 0) {
      await db.photo.update({ where: { id: r.id }, data: { storageKb: kbFor(bytes), fileSize: r.fileSize ?? clampFileSize(bytes) } });
      fixed++;
    }
  }
  return fixed;
}
