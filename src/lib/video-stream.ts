import { createHmac } from "crypto";
import { SESSION_SECRET, safeEqual } from "./session-secret";

// Film streaming (G11, G12). A film plays from /api/video/<id>?q=<quality>.
//
// The gallery page signs each film URL for the visitor who is already allowed
// to see it. A signed URL works without the gallery cookie, which is what
// AirPlay and Chromecast need: the TV fetches the film itself and never sees
// the visitor's cookies. Signatures are short-lived and tied to one film and
// one quality.

export type FilmQuality = "orig" | "1080" | "720";
export const FILM_QUALITIES: FilmQuality[] = ["orig", "1080", "720"];

/** Rendition heights we can build, largest first. A rendition is named by its short edge. */
export const RENDITION_HEIGHTS = [1080, 720] as const;
export type RenditionHeight = (typeof RENDITION_HEIGHTS)[number];

/** How long a signed film URL keeps working. Long enough for a feature-length film on a TV. */
export const SIGNED_FILM_TTL_SEC = 6 * 60 * 60;

export function isFilmQuality(v: unknown): v is FilmQuality {
  return typeof v === "string" && (FILM_QUALITIES as string[]).includes(v);
}

function signature(photoId: string, q: FilmQuality, exp: number): string {
  return createHmac("sha256", SESSION_SECRET).update(`film:${photoId}:${q}:${exp}`).digest("base64url");
}

/** A signed, cookie-free URL for one film at one quality. */
export function signedFilmUrl(photoId: string, q: FilmQuality, nowMs = Date.now(), ttlSec = SIGNED_FILM_TTL_SEC): string {
  const exp = Math.floor(nowMs / 1000) + ttlSec;
  return `/api/video/${encodeURIComponent(photoId)}?q=${q}&exp=${exp}&sig=${signature(photoId, q, exp)}`;
}

/** True when sig is a live signature for this film and quality. */
export function verifyFilmSignature(photoId: string, q: FilmQuality, exp: number, sig: string, nowMs = Date.now()): boolean {
  if (!sig || !Number.isFinite(exp)) return false;
  if (exp * 1000 < nowMs) return false;
  return safeEqual(signature(photoId, q, exp), sig);
}

/** The short edge of a film, or 0 when its size is unknown. */
export function shortEdge(width: number | null | undefined, height: number | null | undefined): number {
  if (!width || !height) return 0;
  return Math.min(width, height);
}

/** The long edge of a film, or 0 when its size is unknown. */
export function longEdge(width: number | null | undefined, height: number | null | undefined): number {
  return Math.max(width ?? 0, height ?? 0);
}

/**
 * Which smaller copies a film should get. A copy is only worth building when it
 * is clearly smaller than the original: never upscale, never duplicate.
 */
export function neededRenditions(width: number | null | undefined, height: number | null | undefined): RenditionHeight[] {
  const se = shortEdge(width, height);
  if (!se) return [720];
  return RENDITION_HEIGHTS.filter((h) => se > h);
}

/** Parse the Photo.renditions column ("1080,720") into heights. */
export function parseRenditions(csv: string | null | undefined): RenditionHeight[] {
  const set = new Set((csv ?? "").split(",").map((s) => Number(s.trim())));
  return RENDITION_HEIGHTS.filter((h) => set.has(h));
}

export function formatRenditions(list: number[]): string {
  return RENDITION_HEIGHTS.filter((h) => list.includes(h)).join(",");
}

/**
 * A film over 1080p on a plan without 4K is shown and delivered at 1080p
 * (the 4K original is kept, so moving up a plan unlocks it).
 */
export function originalAllowed(width: number | null | undefined, height: number | null | undefined, plan4k: boolean): boolean {
  return plan4k || longEdge(width, height) <= 1920;
}

export type QualityOption = { q: FilmQuality; label: string };

/**
 * The qualities a viewer can pick for one film, best first. "orig" is offered
 * only when the plan allows the original size; the 1080 copy then stands in.
 */
export function qualityOptions(
  film: { width: number | null; height: number | null; renditions: string },
  plan4k: boolean
): QualityOption[] {
  const ready = parseRenditions(film.renditions);
  const se = shortEdge(film.width, film.height);
  const out: QualityOption[] = [];
  if (originalAllowed(film.width, film.height, plan4k)) {
    out.push({ q: "orig", label: originalLabel(se) });
  }
  if (ready.includes(1080)) out.push({ q: "1080", label: "1080p HD" });
  if (ready.includes(720)) out.push({ q: "720", label: "720p Data saver" });
  // A 4K film on a plan without 4K, before its 1080 copy exists: keep it playable.
  if (out.length === 0) out.push({ q: "orig", label: originalLabel(Math.min(se, 1080)) });
  return out;
}

function originalLabel(se: number): string {
  if (se >= 2000) return "4K";
  if (se >= 1400) return "1440p";
  if (se >= 1000) return "1080p HD";
  if (se >= 700) return "720p";
  return "Original";
}

/** Which file actually serves a requested quality. */
export function resolveQuality(
  requested: FilmQuality,
  film: { width: number | null; height: number | null; renditions: string },
  plan4k: boolean
): { kind: "original" } | { kind: "rendition"; height: RenditionHeight } {
  const ready = parseRenditions(film.renditions);
  if (requested === "720" && ready.includes(720)) return { kind: "rendition", height: 720 };
  if (requested === "1080" && ready.includes(1080)) return { kind: "rendition", height: 1080 };
  if (!originalAllowed(film.width, film.height, plan4k) && ready.includes(1080)) return { kind: "rendition", height: 1080 };
  return { kind: "original" };
}

/** Parse an HTTP Range header against a file size. Null means "send it all". */
export function parseRange(header: string | null, size: number): { start: number; end: number } | "invalid" | null {
  if (!header) return null;
  const m = /^bytes=(\d*)-(\d*)$/.exec(header.trim());
  if (!m) return null;
  let start: number;
  let end: number;
  if (m[1] === "" && m[2] === "") return "invalid";
  if (m[1] === "") {
    const suffix = Number(m[2]);
    start = Math.max(0, size - suffix);
    end = size - 1;
  } else {
    start = Number(m[1]);
    end = m[2] === "" ? size - 1 : Math.min(Number(m[2]), size - 1);
  }
  if (start > end || start >= size) return "invalid";
  return { start, end };
}
