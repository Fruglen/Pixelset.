// Pixora Photo Editor: server-side helpers shared by the /api/editor/* routes.
//
// Two kinds of code live here:
//   * Pure helpers (input validation, credit maths, mask compositing, the
//     delivery due-check). They touch no database and no network, so the
//     unit tests (tests/unit-editor-server.test.ts) run them directly.
//   * Server helpers (owner checks, decoding a photo with sharp, GenAI
//     credits, releasing scheduled deliveries). They use Prisma and sharp.
//
// Memory rule (docs/editor-architecture.md): never decode full-size photos
// on the server except one at a time with sharp, and keep buffers small.

import { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { loadPhotoBytes, type PhotoLike } from "@/lib/photo-analysis";
import { absoluteUrl, sendMail } from "@/lib/mailer";
import { saveStoredBuffer } from "@/lib/storage";
import { sanitizeRecipe, SYNC_GROUPS, DEFAULT_SYNC_GROUPS, type Recipe, type SyncGroup } from "./recipe";
import type { ImageStats } from "./analysis";
import type { RGBAImage } from "./types";
import type { EditorStyleData } from "./style";

// ===========================================================================
// Pure helpers
// ===========================================================================

export const EDITOR_FLAGS = ["NONE", "PICK", "REJECT"] as const;
export type EditorFlag = (typeof EDITOR_FLAGS)[number];
export const EDITOR_LABELS = ["", "red", "yellow", "green", "blue", "purple"] as const;
export type EditorLabel = (typeof EDITOR_LABELS)[number];

export const MAX_STATE_UPDATES = 500;
/** JSON size limit for one photo's analysis blob (stats, cull result, ai). */
export const MAX_ANALYSIS_BYTES = 64 * 1024;

export interface EditorState {
  photoId: string;
  flag: EditorFlag;
  rating: number;
  label: EditorLabel;
  inEdit: boolean;
  recipe: Recipe | null;
  analysis: Record<string, unknown> | null;
  styleId: string | null;
  reference: boolean;
  editedAt: string | null;
}

/** A validated partial update for one photo (only the keys that were sent). */
export interface StateUpdate {
  photoId: string;
  flag?: EditorFlag;
  rating?: number;
  label?: EditorLabel;
  inEdit?: boolean;
  recipe?: Recipe | null;
  analysis?: Record<string, unknown> | null;
  styleId?: string | null;
  reference?: boolean;
  editedAt?: Date | null;
}

export class InputError extends Error {
  status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.name = "InputError";
    this.status = status;
  }
}

const ID_RE = /^[A-Za-z0-9_-]{1,64}$/;

/** True for a plausible database id (cuid or similar). */
export function isId(v: unknown): v is string {
  return typeof v === "string" && ID_RE.test(v);
}

/** A list of ids, deduplicated, at most `max` long. Throws InputError on bad input. */
export function parseIdList(v: unknown, max: number, what = "photoIds"): string[] {
  if (!Array.isArray(v)) throw new InputError(`${what} must be a list`);
  if (v.length > max) throw new InputError(`Send at most ${max} ${what} at a time`);
  const out: string[] = [];
  const seen: Record<string, true> = {};
  for (let i = 0; i < v.length; i++) {
    const id = v[i];
    if (!isId(id)) throw new InputError(`${what} contains an invalid id`);
    if (seen[id]) continue;
    seen[id] = true;
    out.push(id);
  }
  return out;
}

export function parseFlag(v: unknown): EditorFlag | undefined {
  return typeof v === "string" && (EDITOR_FLAGS as readonly string[]).includes(v) ? (v as EditorFlag) : undefined;
}

export function parseRating(v: unknown): number | undefined {
  const n = typeof v === "number" ? v : typeof v === "string" && v.trim() !== "" ? Number(v) : NaN;
  if (!Number.isFinite(n)) return undefined;
  const r = Math.round(n);
  return r >= 0 && r <= 5 ? r : undefined;
}

export function parseLabel(v: unknown): EditorLabel | undefined {
  return typeof v === "string" && (EDITOR_LABELS as readonly string[]).includes(v) ? (v as EditorLabel) : undefined;
}

function plainObject(v: unknown): v is Record<string, unknown> {
  return !!v && typeof v === "object" && !Array.isArray(v);
}

/**
 * Validate one PATCH /api/editor/state update. Unknown keys are ignored; a key
 * that is present with an invalid value is an error, so the client hears
 * about it instead of the value silently not saving.
 */
export function sanitizeStateUpdate(raw: unknown): StateUpdate {
  if (!plainObject(raw)) throw new InputError("Each update must be an object");
  if (!isId(raw.photoId)) throw new InputError("Each update needs a valid photoId");
  const u: StateUpdate = { photoId: raw.photoId };
  if ("flag" in raw) {
    const f = parseFlag(raw.flag);
    if (!f) throw new InputError(`flag must be one of ${EDITOR_FLAGS.join(", ")}`);
    u.flag = f;
  }
  if ("rating" in raw) {
    const r = parseRating(raw.rating);
    if (r === undefined) throw new InputError("rating must be a whole number from 0 to 5");
    u.rating = r;
  }
  if ("label" in raw) {
    const l = parseLabel(raw.label);
    if (l === undefined) throw new InputError("label must be empty or one of red, yellow, green, blue, purple");
    u.label = l;
  }
  if ("inEdit" in raw) {
    if (typeof raw.inEdit !== "boolean") throw new InputError("inEdit must be true or false");
    u.inEdit = raw.inEdit;
  }
  if ("reference" in raw) {
    if (typeof raw.reference !== "boolean") throw new InputError("reference must be true or false");
    u.reference = raw.reference;
  }
  if ("recipe" in raw) {
    if (raw.recipe === null) u.recipe = null;
    else if (plainObject(raw.recipe)) u.recipe = sanitizeRecipe(raw.recipe);
    else throw new InputError("recipe must be an object or null");
  }
  if ("analysis" in raw) {
    if (raw.analysis === null) u.analysis = null;
    else if (plainObject(raw.analysis)) {
      let size = 0;
      try {
        size = JSON.stringify(raw.analysis).length;
      } catch {
        throw new InputError("analysis must be plain JSON");
      }
      if (size > MAX_ANALYSIS_BYTES) throw new InputError("analysis is too large");
      u.analysis = raw.analysis;
    } else throw new InputError("analysis must be an object or null");
  }
  if ("styleId" in raw) {
    if (raw.styleId === null || raw.styleId === "") u.styleId = null;
    else if (typeof raw.styleId === "string" && /^[A-Za-z0-9_:.-]{1,64}$/.test(raw.styleId)) u.styleId = raw.styleId;
    else throw new InputError("styleId must be a style id or null");
  }
  if ("editedAt" in raw) {
    if (raw.editedAt === null) u.editedAt = null;
    else {
      const d = typeof raw.editedAt === "string" || typeof raw.editedAt === "number" ? new Date(raw.editedAt) : null;
      if (!d || isNaN(d.getTime())) throw new InputError("editedAt must be an ISO date or null");
      u.editedAt = d;
    }
  }
  return u;
}

/** Shallow merge of analysis blobs: new keys win, other keys (e.g. ai) are kept. */
export function mergeAnalysis(prev: unknown, next: Record<string, unknown> | null | undefined): Record<string, unknown> | null {
  if (next === undefined) return plainObject(prev) ? prev : null;
  if (next === null) return null;
  return { ...(plainObject(prev) ? prev : {}), ...next };
}

const STAT_KEYS = [
  "width",
  "height",
  "brightness",
  "contrast",
  "saturation",
  "warmth",
  "tint",
  "p01",
  "p50",
  "p99",
  "clipHigh",
  "clipLow",
  "sharpness",
  "centerSharpness",
  "subjectSharpness",
  "noise",
] as const;

/**
 * Validate ImageStats sent by the browser (style training from references or
 * edits). Returns null when the object is not usable stats.
 */
export function sanitizeStats(v: unknown): ImageStats | null {
  if (!plainObject(v)) return null;
  const out: Record<string, unknown> = {};
  for (let i = 0; i < STAT_KEYS.length; i++) {
    const k = STAT_KEYS[i];
    const n = Number(v[k]);
    if (!Number.isFinite(n)) {
      // The four numbers styles are built on must be there; others default to 0.
      if (k === "brightness" || k === "contrast" || k === "saturation" || k === "warmth") return null;
      out[k] = 0;
      continue;
    }
    const lim = k === "width" || k === "height" ? 100000 : k.endsWith("harpness") || k === "noise" ? 1000 : 1;
    const lo = k === "warmth" || k === "tint" ? -1 : 0;
    out[k] = Math.min(lim, Math.max(lo, n));
  }
  out.hash = typeof v.hash === "string" && /^[0-9a-f]{16}$/i.test(v.hash) ? v.hash.toLowerCase() : "0000000000000000";
  const hist: number[] = [];
  if (Array.isArray(v.hist) && v.hist.length === 64) {
    for (let i = 0; i < 64; i++) {
      const n = Number(v.hist[i]);
      hist.push(Number.isFinite(n) && n >= 0 ? Math.min(1, n) : 0);
    }
  } else for (let i = 0; i < 64; i++) hist.push(1 / 64);
  out.hist = hist;
  const m = Array.isArray(v.meanRGB) ? v.meanRGB : [];
  const mc = (i: number) => {
    const n = Number(m[i]);
    return Number.isFinite(n) ? Math.min(1, Math.max(0, n)) : Number(out.brightness);
  };
  out.meanRGB = [mc(0), mc(1), mc(2)];
  return out as unknown as ImageStats;
}

export interface StyleSample {
  stats: ImageStats;
  recipe?: Recipe;
  weight?: number;
}

/** Validate style training samples from the browser. */
export function parseStyleSamples(v: unknown, max = 500): StyleSample[] {
  if (!Array.isArray(v)) throw new InputError("samples must be a list");
  if (v.length === 0) throw new InputError("Add at least one photo to learn from");
  if (v.length > max) throw new InputError(`Send at most ${max} samples`);
  const out: StyleSample[] = [];
  for (let i = 0; i < v.length; i++) {
    const s = v[i];
    if (!plainObject(s)) throw new InputError("Each sample must be an object");
    const stats = sanitizeStats(s.stats);
    if (!stats) throw new InputError("A sample is missing its stats");
    const sample: StyleSample = { stats };
    if (plainObject(s.recipe)) sample.recipe = sanitizeRecipe(s.recipe);
    if (s.weight !== undefined) {
      const w = Number(s.weight);
      if (Number.isFinite(w)) sample.weight = Math.min(10, Math.max(0, w));
    }
    out.push(sample);
  }
  return out;
}

/** Sync groups for a preset: known ids only, defaults when nothing usable was sent. */
export function parseGroups(v: unknown): SyncGroup[] {
  const known = SYNC_GROUPS.map((g) => g.id as string);
  if (!Array.isArray(v)) return [...DEFAULT_SYNC_GROUPS];
  const out: SyncGroup[] = [];
  for (let i = 0; i < v.length; i++) {
    const g = v[i];
    if (typeof g === "string" && known.includes(g) && !out.includes(g as SyncGroup)) out.push(g as SyncGroup);
  }
  return out.length ? out : [...DEFAULT_SYNC_GROUPS];
}

/** A short, trimmed display name. */
export function cleanName(v: unknown, max = 60): string {
  if (typeof v !== "string") return "";
  // eslint-disable-next-line no-control-regex
  return v.replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim().slice(0, max);
}

export function isEmail(v: unknown): v is string {
  return typeof v === "string" && v.length <= 200 && /^[^\s@<>,;"]+@[^\s@<>,;"]+\.[^\s@<>,;"]+$/.test(v);
}

/** Parse a base64 data URL of one of the allowed types. Throws InputError when bad or too big. */
export function parseDataUrl(v: unknown, types: readonly string[], maxBytes: number, what = "image"): { mime: string; buffer: Buffer } {
  if (typeof v !== "string") throw new InputError(`${what} is missing`);
  // Base64 is 4/3 of the bytes; refuse early before decoding a huge string.
  if (v.length > Math.ceil((maxBytes * 4) / 3) + 100) throw new InputError(`${what} is too large`, 413);
  const m = /^data:(image\/[a-z+.-]+);base64,([A-Za-z0-9+/=\s]+)$/.exec(v);
  if (!m || !types.includes(m[1])) throw new InputError(`${what} must be a ${types.join(" or ")} data URL`);
  const buffer = Buffer.from(m[2], "base64");
  if (buffer.length === 0) throw new InputError(`${what} is empty`);
  if (buffer.length > maxBytes) throw new InputError(`${what} is too large`, 413);
  return { mime: m[1], buffer };
}

// ---------------------------------------------------------------- credits

/** "YYYY-MM" of a date in UTC: the month credits are counted in. */
export function creditMonth(d: Date = new Date()): string {
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
}

/** Monthly generative credit limit: env EDITOR_AI_CREDITS, default 500. */
export function creditLimit(env: string | undefined = process.env.EDITOR_AI_CREDITS): number {
  if (env === undefined || env.trim() === "") return 500;
  const n = Math.floor(Number(env));
  return Number.isFinite(n) && n >= 0 ? n : 500;
}

export function creditsLeft(used: number, limit: number): number {
  return Math.max(0, limit - Math.max(0, used));
}

export function canSpendCredit(used: number, limit: number): boolean {
  return creditsLeft(used, limit) > 0;
}

// ---------------------------------------------------------------- deliveries

export interface DeliveryLike {
  id: string;
  status: string;
  publishAt: Date;
}

/** The deliveries that should be published now: scheduled ones whose time has come. */
export function selectDueDeliveries<T extends DeliveryLike>(rows: T[], now: Date = new Date()): T[] {
  const t = now.getTime();
  return rows.filter((r) => r.status === "scheduled" && r.publishAt instanceof Date && !isNaN(r.publishAt.getTime()) && r.publishAt.getTime() <= t);
}

/** Photo ids stored in EditorDelivery.photoIds (a JSON array). */
export function deliveryPhotoIds(v: unknown): string[] {
  if (!Array.isArray(v)) return [];
  return v.filter((x): x is string => isId(x));
}

export function deliveryEmailText(galleryName: string, link: string, message: string): { subject: string; text: string } {
  const subject = `New photos are ready in your gallery ${galleryName}`.slice(0, 180);
  const lines = [`New photos are ready in your gallery ${galleryName}.`, "", `See them here: ${link}`];
  if (message.trim()) lines.push("", message.trim());
  return { subject, text: lines.join("\n") };
}

// ---------------------------------------------------------------- masks

/**
 * Turn a Gemini box_2d ([y0, x0, y1, x1] on 0..1000) into a pixel rectangle
 * of a width x height picture. Returns null for a missing or empty box.
 */
export function boxToRect(box: unknown, width: number, height: number): { x: number; y: number; w: number; h: number } | null {
  if (!Array.isArray(box) || box.length !== 4) return null;
  const v = box.map((n) => Number(n));
  if (v.some((n) => !Number.isFinite(n))) return null;
  const c = (n: number) => Math.min(1000, Math.max(0, n));
  const y0 = c(Math.min(v[0], v[2])), y1 = c(Math.max(v[0], v[2]));
  const x0 = c(Math.min(v[1], v[3])), x1 = c(Math.max(v[1], v[3]));
  const x = Math.floor((x0 / 1000) * width);
  const y = Math.floor((y0 / 1000) * height);
  const xe = Math.min(width, Math.ceil((x1 / 1000) * width));
  const ye = Math.min(height, Math.ceil((y1 / 1000) * height));
  if (xe - x < 1 || ye - y < 1) return null;
  return { x, y, w: xe - x, h: ye - y };
}

/**
 * Place one box mask (grayscale, already resized to rect.w x rect.h) into a
 * width x height canvas, keeping the brighter value where masks overlap.
 * Mask values above `threshold` become fully selected (255), others 0, the
 * way Gemini's probability masks are meant to be read.
 */
export function placeMask(
  canvas: Uint8Array,
  width: number,
  height: number,
  rect: { x: number; y: number; w: number; h: number },
  mask: Uint8Array,
  threshold = 127
): void {
  for (let yy = 0; yy < rect.h; yy++) {
    const cy = rect.y + yy;
    if (cy < 0 || cy >= height) continue;
    for (let xx = 0; xx < rect.w; xx++) {
      const cx = rect.x + xx;
      if (cx < 0 || cx >= width) continue;
      const v = mask[yy * rect.w + xx] > threshold ? 255 : 0;
      const o = cy * width + cx;
      if (v > canvas[o]) canvas[o] = v;
    }
  }
}

export function invertMask(canvas: Uint8Array): Uint8Array {
  const out = new Uint8Array(canvas.length);
  for (let i = 0; i < canvas.length; i++) out[i] = 255 - canvas[i];
  return out;
}

/** Fraction of selected pixels (value >= 128). */
export function maskCoverage(canvas: Uint8Array): number {
  if (!canvas.length) return 0;
  let n = 0;
  for (let i = 0; i < canvas.length; i++) if (canvas[i] >= 128) n++;
  return n / canvas.length;
}

/**
 * After a blur, push the soft edge outward so the painted area is fully
 * covered (value 128 and up becomes 255) and the falloff sits outside it.
 */
export function featherCurve(blurred: Uint8Array): Uint8Array {
  const out = new Uint8Array(blurred.length);
  for (let i = 0; i < blurred.length; i++) out[i] = Math.min(255, blurred[i] * 2);
  return out;
}

/**
 * Blend a generated picture into the original only where the mask says so.
 * Both pictures are `channels`-interleaved and the same size; the mask is one
 * byte per pixel. Where the mask is 0 the original bytes are copied exactly.
 */
export function blendMasked(orig: Uint8Array, gen: Uint8Array, mask: Uint8Array, channels: number): Uint8Array {
  const px = mask.length;
  if (orig.length !== px * channels || gen.length !== px * channels) throw new Error("blendMasked: size mismatch");
  const out = new Uint8Array(orig.length);
  for (let p = 0; p < px; p++) {
    const m = mask[p];
    const o = p * channels;
    if (m === 0) {
      for (let c = 0; c < channels; c++) out[o + c] = orig[o + c];
    } else if (m === 255) {
      for (let c = 0; c < channels; c++) out[o + c] = gen[o + c];
    } else {
      const a = m / 255;
      for (let c = 0; c < channels; c++) out[o + c] = Math.round(orig[o + c] * (1 - a) + gen[o + c] * a);
    }
  }
  return out;
}

/** Size that fits a width x height picture inside maxEdge (never enlarges). */
export function fitInside(width: number, height: number, maxEdge: number): { width: number; height: number } {
  const long = Math.max(width, height);
  if (long <= maxEdge || long <= 0) return { width, height };
  const s = maxEdge / long;
  return { width: Math.max(1, Math.round(width * s)), height: Math.max(1, Math.round(height * s)) };
}

/** Same-origin URL for a stored file: /media/<key> works with B2 and with local disk. */
export function mediaUrlFor(storedUrl: string): string {
  if (storedUrl.startsWith("/uploads/")) return `/media/${storedUrl.slice(1)}`;
  return storedUrl;
}

// ===========================================================================
// Server helpers (database, sharp)
// ===========================================================================

type DbPhoto = PhotoLike & { id: string; collectionId: string; setId: string; filename: string };

/** The collection, when it belongs to this user (and is not trashed). */
export async function ownedCollection(userId: string, collectionId: unknown) {
  if (!isId(collectionId)) return null;
  return db.collection.findFirst({ where: { id: collectionId, userId, deletedAt: null } });
}

/** The photo, when it lives in one of this user's collections. */
export async function ownedPhoto(userId: string, photoId: unknown): Promise<DbPhoto | null> {
  if (!isId(photoId)) return null;
  return db.photo.findFirst({
    where: { id: photoId, collection: { userId } },
    select: { id: true, collectionId: true, setId: true, filename: true, url: true, isExternal: true, mediaType: true, posterUrl: true },
  });
}

/** The photos among `ids` that belong to this user (optionally in one collection). */
export async function ownedPhotos(userId: string, ids: string[], collectionId?: string): Promise<DbPhoto[]> {
  if (!ids.length) return [];
  return db.photo.findMany({
    where: { id: { in: ids }, collection: { userId }, ...(collectionId ? { collectionId } : {}) },
    select: { id: true, collectionId: true, setId: true, filename: true, url: true, isExternal: true, mediaType: true, posterUrl: true },
  });
}

/** The bytes the editor works on: the original, or a RAW file's JPEG preview. */
export async function loadPreviewBytes(photo: PhotoLike): Promise<Buffer | null> {
  return loadPhotoBytes(photo);
}

async function sharpLib() {
  const sharp = (await import("sharp")).default;
  // Keep the server's memory low: no decoded-image cache between requests.
  sharp.cache(false);
  return sharp;
}

/**
 * Decode an image to RGBA at most maxEdge pixels on its long edge, with the
 * EXIF orientation applied (the same way the browser shows it).
 */
export async function decodeRgba(bytes: Buffer, maxEdge: number): Promise<RGBAImage> {
  const sharp = await sharpLib();
  const { data, info } = await sharp(bytes, { failOn: "none" })
    .rotate()
    .resize(maxEdge, maxEdge, { fit: "inside", withoutEnlargement: true })
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  return { width: info.width, height: info.height, data: new Uint8ClampedArray(data.buffer, data.byteOffset, data.length) };
}

/** A small JPEG of a photo (EXIF orientation applied) for sending to a vision model. */
export async function jpegThumb(bytes: Buffer, maxEdge: number, quality = 80): Promise<Buffer> {
  const sharp = await sharpLib();
  return sharp(bytes, { failOn: "none" }).rotate().resize(maxEdge, maxEdge, { fit: "inside", withoutEnlargement: true }).jpeg({ quality }).toBuffer();
}

/** Displayed size of a photo (EXIF orientation applied) without decoding pixels. */
export async function orientedSize(bytes: Buffer): Promise<{ width: number; height: number } | null> {
  const sharp = await sharpLib();
  const meta = await sharp(bytes, { failOn: "none" }).metadata();
  if (!meta.width || !meta.height) return null;
  const swap = (meta.orientation ?? 1) >= 5;
  return swap ? { width: meta.height, height: meta.width } : { width: meta.width, height: meta.height };
}

/** Save a generated editor file under the collection's folder and return a same-origin URL. */
export async function saveEditorFile(collectionId: string, folder: "editor-masks" | "editor-retouch", name: string, body: Buffer, contentType: string): Promise<string> {
  const safe = name.replace(/[^A-Za-z0-9._-]/g, "-").slice(0, 120);
  const stored = await saveStoredBuffer(`uploads/${collectionId}/${folder}/${safe}`, body, contentType);
  return mediaUrlFor(stored);
}

// ---------------------------------------------------------------- state rows

type EditorPhotoRow = {
  photoId: string;
  flag: string;
  rating: number;
  label: string;
  inEdit: boolean;
  recipe: Prisma.JsonValue | null;
  analysis: Prisma.JsonValue | null;
  styleId: string | null;
  reference: boolean;
  editedAt: Date | null;
};

export function toEditorState(row: EditorPhotoRow): EditorState {
  return {
    photoId: row.photoId,
    flag: parseFlag(row.flag) ?? "NONE",
    rating: parseRating(row.rating) ?? 0,
    label: parseLabel(row.label) ?? "",
    inEdit: row.inEdit,
    recipe: row.recipe && typeof row.recipe === "object" ? sanitizeRecipe(row.recipe) : null,
    analysis: plainObject(row.analysis) ? row.analysis : null,
    styleId: row.styleId,
    reference: row.reference,
    editedAt: row.editedAt ? row.editedAt.toISOString() : null,
  };
}

export function jsonOrNull(v: unknown): Prisma.InputJsonValue | typeof Prisma.DbNull {
  return v === null || v === undefined ? Prisma.DbNull : (v as Prisma.InputJsonValue);
}

/** Merge new keys into a photo's analysis blob (creating the EditorPhoto row when needed). */
export async function mergePhotoAnalysis(userId: string, photo: { id: string; collectionId: string }, patch: Record<string, unknown>): Promise<void> {
  const prev = await db.editorPhoto.findUnique({ where: { photoId: photo.id }, select: { analysis: true, userId: true } });
  if (prev && prev.userId !== userId) return;
  const analysis = mergeAnalysis(prev?.analysis ?? null, patch) as Prisma.InputJsonValue;
  await db.editorPhoto.upsert({
    where: { photoId: photo.id },
    create: { userId, collectionId: photo.collectionId, photoId: photo.id, analysis },
    update: { analysis },
  });
}

// ---------------------------------------------------------------- credits

export async function getCredits(userId: string): Promise<{ used: number; limit: number }> {
  const row = await db.editorAiUsage.findUnique({ where: { userId_month: { userId, month: creditMonth() } } });
  return { used: row?.count ?? 0, limit: creditLimit() };
}

/**
 * Spend one generative credit. Refuses (ok: false) when this month's limit is
 * used up. The increment is conditional in the database, so two requests at
 * the same time cannot both take the last credit.
 */
export async function useCredit(userId: string): Promise<{ ok: boolean; used: number; limit: number }> {
  const month = creditMonth();
  const limit = creditLimit();
  await db.editorAiUsage.upsert({ where: { userId_month: { userId, month } }, create: { userId, month, count: 0 }, update: {} });
  const r = await db.editorAiUsage.updateMany({ where: { userId, month, count: { lt: limit } }, data: { count: { increment: 1 } } });
  const row = await db.editorAiUsage.findUnique({ where: { userId_month: { userId, month } } });
  return { ok: r.count === 1, used: row?.count ?? 0, limit };
}

/** Give a credit back when the model call failed after it was spent. */
export async function refundCredit(userId: string): Promise<void> {
  const month = creditMonth();
  await db.editorAiUsage.updateMany({ where: { userId, month, count: { gt: 0 } }, data: { count: { decrement: 1 } } });
}

// ---------------------------------------------------------------- deliveries

/**
 * Publish every scheduled delivery whose time has come (optionally only one
 * user's): the photos become visible in the client gallery (isPrivate false),
 * the row is marked published, and the client gets a short email when a
 * notify address was given and email is configured (otherwise no email, no
 * error). Safe to run from the cron and from page loads at the same time:
 * each row is claimed with a conditional update before anything changes.
 */
export async function releaseDueDeliveries(userId?: string): Promise<{ released: number; photos: number; emailed: number }> {
  const now = new Date();
  const rows = await db.editorDelivery.findMany({
    where: { status: "scheduled", publishAt: { lte: now }, ...(userId ? { userId } : {}) },
    orderBy: { publishAt: "asc" },
    take: 200,
  });
  let released = 0;
  let photos = 0;
  let emailed = 0;
  const due = selectDueDeliveries(rows, now);
  for (let i = 0; i < due.length; i++) {
    const row = due[i];
    const claim = await db.editorDelivery.updateMany({ where: { id: row.id, status: "scheduled" }, data: { status: "published", publishedAt: now } });
    if (claim.count !== 1) continue;
    released++;
    const ids = deliveryPhotoIds(row.photoIds);
    if (ids.length) {
      const r = await db.photo.updateMany({
        where: { id: { in: ids }, collectionId: row.collectionId, collection: { userId: row.userId } },
        data: { isPrivate: false },
      });
      photos += r.count;
    }
    if (row.notifyEmail && isEmail(row.notifyEmail)) {
      try {
        const col = await db.collection.findFirst({ where: { id: row.collectionId, userId: row.userId }, select: { name: true, slug: true } });
        if (col) {
          const { subject, text } = deliveryEmailText(col.name, absoluteUrl(`/g/${col.slug}`), row.message);
          const sent = await sendMail({ userId: row.userId, to: row.notifyEmail, subject, text });
          if (sent.sent) emailed++;
        }
      } catch {
        // Email is best effort: the photos are already published.
      }
    }
  }
  return { released, photos, emailed };
}

// ---------------------------------------------------------------- AI masks

export const AI_MASK_KINDS = ["subject", "person", "sky", "background"] as const;
export type AiMaskKind = (typeof AI_MASK_KINDS)[number];

const MASK_PROMPTS: Record<AiMaskKind, string> = {
  subject: "the main subject or subjects of this photo (the people, animals or objects the photo is about)",
  person: "every person in this photo",
  sky: "the sky in this photo",
  background: "the main subject or subjects of this photo (the people, animals or objects the photo is about)",
};

/**
 * Ask Gemini for segmentation masks of `kind` on a JPEG and composite every
 * returned mask into one width x height grayscale canvas (white = selected).
 * "background" is the inverse of the subject. Returns null when the model
 * found nothing.
 */
export async function segmentationCanvas(
  modelJpeg: Buffer,
  kind: AiMaskKind,
  width: number,
  height: number,
  segment: (jpeg: Buffer, prompt: string) => Promise<{ box_2d: number[]; mask: string }[]>
): Promise<Uint8Array | null> {
  const sharp = await sharpLib();
  const segments = await segment(modelJpeg, MASK_PROMPTS[kind]);
  const canvas = new Uint8Array(width * height);
  let placed = 0;
  for (let i = 0; i < segments.length && i < 32; i++) {
    const s = segments[i];
    const rect = boxToRect(s.box_2d, width, height);
    if (!rect) continue;
    const m = /^data:image\/png;base64,([A-Za-z0-9+/=\s]+)$/.exec(s.mask.trim()) ?? /^([A-Za-z0-9+/=\s]+)$/.exec(s.mask.trim());
    if (!m) continue;
    let gray: Buffer;
    try {
      gray = await sharp(Buffer.from(m[1], "base64"))
        .removeAlpha()
        .grayscale()
        .resize(rect.w, rect.h, { fit: "fill" })
        .raw()
        .toBuffer();
    } catch {
      continue;
    }
    if (gray.length !== rect.w * rect.h) continue;
    placeMask(canvas, width, height, rect, new Uint8Array(gray.buffer, gray.byteOffset, gray.length));
    placed++;
  }
  if (!placed || maskCoverage(canvas) === 0) return null;
  return kind === "background" ? invertMask(canvas) : canvas;
}

/** Encode a grayscale canvas as a PNG, with a light blur so edges are soft. */
export async function maskPng(canvas: Uint8Array, width: number, height: number, blurSigma = 1.2): Promise<Buffer> {
  const sharp = await sharpLib();
  let img = sharp(Buffer.from(canvas.buffer, canvas.byteOffset, canvas.length), { raw: { width, height, channels: 1 } });
  if (blurSigma >= 0.3) img = img.blur(blurSigma);
  // One grey channel (blur would otherwise hand back RGB).
  return img.extractChannel(0).toColourspace("b-w").png({ compressionLevel: 9 }).toBuffer();
}

// ---------------------------------------------------------------- styles

type EditorStyleRow = { id: string; name: string; source: string; target: Prisma.JsonValue; look: Prisma.JsonValue; samples: number; description: string };

/** A stored personal style in the shape the engine (style.ts) uses. */
export function toStyleData(row: EditorStyleRow): EditorStyleData {
  const source = row.source === "references" || row.source === "edits" ? row.source : "gallery";
  return {
    id: row.id,
    name: row.name,
    source,
    target: (plainObject(row.target) ? row.target : {}) as unknown as EditorStyleData["target"],
    look: sanitizeRecipe(row.look),
    samples: row.samples,
    description: row.description || undefined,
  } as EditorStyleData;
}

/** Columns to store for a style the engine produced. */
export function styleColumns(style: EditorStyleData) {
  return {
    name: cleanName(style.name) || "My style",
    source: style.source === "references" || style.source === "edits" ? style.source : "gallery",
    target: style.target as unknown as Prisma.InputJsonValue,
    look: sanitizeRecipe(style.look) as unknown as Prisma.InputJsonValue,
    samples: Math.max(0, Math.round(Number(style.samples) || 0)),
    description: typeof style.description === "string" ? style.description.slice(0, 300) : "",
  };
}

// ---------------------------------------------------------------- AI faces

export interface AiFace {
  x: number;
  y: number;
  w: number;
  h: number;
  eyesClosed: boolean;
  looking: boolean;
  expression: string;
}

export interface AiInfo {
  faces: AiFace[];
  eyesClosed: boolean; // any face has closed eyes
  subject: string;
  scene: string;
  focusOnFace: boolean;
  score: number; // 0..100
  verdict: "keep" | "maybe" | "reject";
  reason: string;
  at: string; // when it was analysed
}

const unit01 = (v: unknown) => {
  const n = Number(v);
  return Number.isFinite(n) ? Math.min(1, Math.max(0, n)) : 0;
};
const shortText = (v: unknown, max: number) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, max) : "");

/** Clean one model answer into AiInfo (boxes in 0..1, clamped inside the frame). */
export function sanitizeAiInfo(v: unknown, now: Date = new Date()): AiInfo {
  const o = plainObject(v) ? v : {};
  const faces: AiFace[] = [];
  if (Array.isArray(o.faces)) {
    for (let i = 0; i < o.faces.length && faces.length < 30; i++) {
      const f = plainObject(o.faces[i]) ? (o.faces[i] as Record<string, unknown>) : null;
      if (!f) continue;
      // Accept 0..1 or 0..1000 coordinates.
      const scale = [f.x, f.y, f.w, f.h].some((n) => Number(n) > 1.5) ? 1000 : 1;
      const x = unit01(Number(f.x) / scale);
      const y = unit01(Number(f.y) / scale);
      const w = Math.min(1 - x, unit01(Number(f.w) / scale));
      const h = Math.min(1 - y, unit01(Number(f.h) / scale));
      if (w <= 0 || h <= 0) continue;
      faces.push({ x, y, w, h, eyesClosed: f.eyesClosed === true, looking: f.looking === true, expression: shortText(f.expression, 40) });
    }
  }
  const score = Math.round(Math.min(100, Math.max(0, Number(o.score) || 0)));
  const verdict = o.verdict === "keep" || o.verdict === "reject" ? o.verdict : "maybe";
  return {
    faces,
    eyesClosed: faces.some((f) => f.eyesClosed),
    subject: shortText(o.subject, 80),
    scene: shortText(o.scene, 80),
    focusOnFace: o.focusOnFace === true,
    score,
    verdict,
    reason: shortText(o.reason, 160),
    at: now.toISOString(),
  };
}
