// Pure rules for the gallery app. No React Native imports, so they run in unit tests.
import { gallerySlug } from "../lib/format";
import type { DownloadsInfo, FavoriteList, FavoritePhoto, GalleryPhoto } from "../api/gallery";

// ---------- Galleries this phone has opened ----------

export type SavedGallery = {
  slug: string;
  name: string;
  studio: string;
  /** Server path of a cover thumbnail, resolved against the API base when drawn. */
  cover: string | null;
  /** ISO time it was last opened. */
  lastOpened: string;
  /** The gallery asked for a password on this phone (a browser won't have it). */
  locked?: boolean;
};

/** Secure storage keeps small values; this many galleries is plenty for one client. */
export const SAVED_MAX = 20;

const clip = (s: unknown, n: number) => (typeof s === "string" ? s.slice(0, n) : "");

/** Read the stored list, dropping anything damaged. Newest first. */
export function parseSaved(raw: string | null | undefined): SavedGallery[] {
  if (!raw) return [];
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return [];
  }
  if (!Array.isArray(data)) return [];
  const out: SavedGallery[] = [];
  for (const d of data) {
    if (!d || typeof d !== "object") continue;
    const r = d as Record<string, unknown>;
    const slug = typeof r.slug === "string" ? gallerySlug(r.slug) : null;
    if (!slug || out.some((x) => x.slug === slug)) continue;
    const when = typeof r.lastOpened === "string" && !Number.isNaN(Date.parse(r.lastOpened)) ? r.lastOpened : new Date(0).toISOString();
    const entry: SavedGallery = { slug, name: clip(r.name, 80) || slug, studio: clip(r.studio, 80), cover: typeof r.cover === "string" ? clip(r.cover, 200) : null, lastOpened: when };
    if (r.locked === true) entry.locked = true;
    out.push(entry);
  }
  return sortSaved(out).slice(0, SAVED_MAX);
}

export function sortSaved(list: SavedGallery[]): SavedGallery[] {
  return [...list].sort((a, b) => Date.parse(b.lastOpened) - Date.parse(a.lastOpened));
}

/** Add or refresh one gallery; keeps the old cover when the new visit has none. */
export function upsertSaved(list: SavedGallery[], g: Omit<SavedGallery, "lastOpened"> & { lastOpened?: string }, now: Date = new Date()): SavedGallery[] {
  const old = list.find((x) => x.slug === g.slug);
  const entry: SavedGallery = {
    slug: g.slug,
    name: clip(g.name, 80) || old?.name || g.slug,
    studio: clip(g.studio, 80) || old?.studio || "",
    cover: g.cover ? clip(g.cover, 200) : old?.cover ?? null,
    lastOpened: g.lastOpened ?? now.toISOString(),
  };
  if (g.locked || old?.locked) entry.locked = true;
  return sortSaved([entry, ...list.filter((x) => x.slug !== g.slug)]).slice(0, SAVED_MAX);
}

export function removeSaved(list: SavedGallery[], slug: string): SavedGallery[] {
  return list.filter((x) => x.slug !== slug);
}

// ---------- Links ----------

export type LinkTarget = { slug: string; share?: string };

/**
 * pixora-gallery://g/<slug>, https://<host>/g/<slug>, optionally with ?list=<share token>.
 * Anything else (an Expo dev address, another page) is not a gallery link.
 */
export function linkTarget(url: string | null | undefined): LinkTarget | null {
  if (!url) return null;
  const m = url.trim().match(/^(?:pixora-gallery:\/\/\/?|https?:\/\/[^/?#\s]+\/)g\/([A-Za-z0-9_-]{2,80})(?=$|[/?#])([^#]*)/i);
  if (!m) return null;
  const share = m[2].match(/[?&]list=([A-Za-z0-9_-]{8,40})(?:&|$)/)?.[1];
  return share ? { slug: m[1], share } : { slug: m[1] };
}

/** What the visitor typed in "Open a gallery": a link, a path or the code itself. */
export function typedTarget(input: string): LinkTarget | null {
  const viaLink = linkTarget(input);
  if (viaLink) return viaLink;
  const slug = gallerySlug(input);
  return slug ? { slug } : null;
}

// ---------- Display ----------

/** "2026-06-14" -> "14.06.2026", read as a calendar day (no time zone shift). */
export function eventDay(iso: string | null | undefined): string | null {
  const m = iso?.match(/^(\d{4})-(\d{2})-(\d{2})/);
  return m ? `${m[3]}.${m[2]}.${m[1]}` : null;
}

/** "248 FRAMES", or "60+ FRAMES" while more pages are still to come. */
export function framesLabel(loaded: number, more: boolean): string {
  const n = loaded.toLocaleString("en-US");
  return `${n}${more ? "+" : ""} ${loaded === 1 && !more ? "FRAME" : "FRAMES"}`;
}

export const isFilm = (p: Pick<GalleryPhoto, "mediaType">) => p.mediaType === "VIDEO" || p.mediaType === "EMBED";

// ---------- Favorites ----------

/** The list a heart adds to: the first one not yet sent to the photographer. */
export function activeList(lists: FavoriteList[]): FavoriteList | null {
  return lists.find((l) => !l.submittedAt && !l.shared) ?? null;
}

/** Photos the hearts show as picked: the ones in the active list. */
export function pickedIds(lists: FavoriteList[]): Set<string> {
  return new Set(activeList(lists)?.photos.map((p) => p.id) ?? []);
}

export function favoriteFromPhoto(p: GalleryPhoto): FavoritePhoto {
  return { id: p.id, filename: p.filename, note: "", thumbUrl: isFilm(p) ? null : p.thumbUrl };
}

/** Put a photo in a list or take it out, as the server's toggle does. */
export function setInList(lists: FavoriteList[], listId: string, photo: FavoritePhoto, on: boolean): FavoriteList[] {
  return lists.map((l) => {
    if (l.id !== listId) return l;
    const has = l.photos.some((p) => p.id === photo.id);
    if (on === has) return l;
    return { ...l, photos: on ? [...l.photos, photo] : l.photos.filter((p) => p.id !== photo.id) };
  });
}

export function inList(lists: FavoriteList[], listId: string, photoId: string): boolean {
  return !!lists.find((l) => l.id === listId)?.photos.some((p) => p.id === photoId);
}

/** "12 PICKED", or "12 OF 30 PICKED" when the photographer set a limit. */
export function pickedLabel(list: FavoriteList | null): string {
  const n = list?.photos.length ?? 0;
  return list?.selectionLimit ? `${n} OF ${list.selectionLimit} PICKED` : `${n} PICKED`;
}

// ---------- Downloads ----------

export type PhotoDownload =
  | { ok: true }
  | { ok: false; why: "off" | "film" | "embed" | "set" | "no-sizes" };

/** Whether the download button shows for this photo, before any PIN or email step. */
export function photoDownload(info: DownloadsInfo | null, p: Pick<GalleryPhoto, "mediaType" | "setId">): PhotoDownload {
  if (!info || !info.enabled || !info.singlePhoto) return { ok: false, why: "off" };
  if (p.mediaType === "EMBED") return { ok: false, why: "embed" };
  if (p.mediaType === "VIDEO" && !info.films) return { ok: false, why: "film" };
  if (info.setsWithDownloadsOff.includes(p.setId)) return { ok: false, why: "set" };
  if (info.sizes.length === 0 && p.mediaType !== "VIDEO") return { ok: false, why: "no-sizes" };
  return { ok: true };
}

/** Largest offered size first is the usual pick; films always come as filmed. */
export function defaultSize(info: DownloadsInfo | null): string {
  return info?.sizes[0]?.id ?? "original";
}

/**
 * A browser on the phone has none of the app's gallery cookie, so a ZIP opened
 * there carries a ten minute download ticket instead, which covers the password
 * and email steps. A favorites list ZIP is checked against the list's owner,
 * which only the app's own requests prove, so lists stay in the app.
 */
export function browserCanDownload(info: DownloadsInfo | null, o: { locked: boolean; listId?: string; tickets?: boolean }): boolean {
  if (!info || o.listId) return false;
  if (o.tickets) return true;
  return !o.locked && !info.emailNeeded.forWholeGallery;
}

/** A simple email check before we send it to the server. */
export function looksLikeEmail(s: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s.trim());
}

// ---------- Photo viewer zoom ----------

export const ZOOM_MIN = 1;
export const ZOOM_MAX = 4;
/** A double tap jumps to this much, or back to fit. */
export const ZOOM_TAP = 2.5;

/** Two fingers moved apart or together: the new scale, kept between fit and 4x. */
export function pinchScale(startScale: number, startDistance: number, distance: number): number {
  if (!(startDistance > 0) || !(distance > 0)) return clampScale(startScale);
  return clampScale(startScale * (distance / startDistance));
}

export function clampScale(s: number): number {
  if (!Number.isFinite(s)) return ZOOM_MIN;
  return Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, s));
}

/** How far a zoomed photo may slide before its edge leaves the screen edge. */
export function clampPan(offset: number, scale: number, size: number): number {
  const room = Math.max(0, (size * scale - size) / 2);
  return Math.min(room, Math.max(-room, offset));
}

/** Double tap: zoom in when at fit, back to fit when zoomed. */
export function tapZoom(scale: number): number {
  return scale > ZOOM_MIN + 0.05 ? ZOOM_MIN : ZOOM_TAP;
}

/** Below this the photo counts as at fit, and swiping to the next frame works again. */
export const isZoomed = (scale: number) => scale > ZOOM_MIN + 0.02;

// ---------- Downloads written straight to disk ----------

const TYPES: Record<string, string> = {
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
  heic: "image/heic",
  gif: "image/gif",
  tif: "image/tiff",
  tiff: "image/tiff",
  mp4: "video/mp4",
  mov: "video/quicktime",
  m4v: "video/x-m4v",
  zip: "application/zip",
  pdf: "application/pdf",
};

/** The file's type from its name, for files the phone saved without reading them. */
export function contentTypeFor(name: string): string {
  const ext = /\.([a-z0-9]+)$/i.exec(name.trim())?.[1]?.toLowerCase();
  return (ext && TYPES[ext]) || "application/octet-stream";
}

/** A cached download ticket is reused while it has more than a minute left. */
export function ticketFresh(t: { expiresAt: string } | null | undefined, now: Date = new Date()): boolean {
  if (!t) return false;
  const exp = Date.parse(t.expiresAt);
  return Number.isFinite(exp) && exp - now.getTime() > 60_000;
}

/** The HTTP status in a system download's error ("response has status: 401"), or 0. */
export function downloadErrorStatus(e: unknown): number {
  const text = e instanceof Error ? e.message : typeof e === "string" ? e : "";
  const m = /status:?\s*(\d{3})/i.exec(text);
  return m ? Number(m[1]) : 0;
}
