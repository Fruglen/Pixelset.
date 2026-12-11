// Pixora Photo Editor: the pure logic behind the Deliver view.
//
// No React, no DOM, no fetch: which photos to deliver, output size math,
// file names, formats and the schedule time (the photographer's local time
// turned into an ISO instant). Unit tested in tests/unit-editor-deliver.test.ts.

import { exportFilename, uniqueNames, type ColorSpace } from "../../../lib/editor/encode";
import type { EditorItem } from "./editor-store";

// ---------------------------------------------------------------- source

export type DeliverSource = "picks" | "inEdit" | "selection" | "all";

export const SOURCE_LABEL: Record<DeliverSource, string> = {
  picks: "Picks",
  inEdit: "In Edit",
  selection: "Selected",
  all: "All photos",
};

export function sourceItems(items: EditorItem[], source: DeliverSource, selected: string[]): EditorItem[] {
  switch (source) {
    case "picks":
      return items.filter((it) => it.state.flag === "PICK");
    case "inEdit":
      return items.filter((it) => it.state.inEdit);
    case "selection":
      return items.filter((it) => selected.includes(it.photo.id));
    default:
      return items.slice();
  }
}

/** The most useful default source: picks if any, else In Edit, else the selection, else all. */
export function defaultSource(items: EditorItem[], selected: string[]): DeliverSource {
  if (items.some((it) => it.state.flag === "PICK")) return "picks";
  if (items.some((it) => it.state.inEdit)) return "inEdit";
  if (selected.length > 1) return "selection";
  return "all";
}

// ---------------------------------------------------------------- size

export type SizeSpec = { mode: "original" } | { mode: "long"; px: number } | { mode: "percent"; pct: number };

/**
 * Long edge to render at (for renderFull's maxEdge), or null for the original
 * size. Never upscales. `long` is the photo's long edge when known.
 */
export function maxEdgeFor(size: SizeSpec, long: number | null): number | null {
  if (size.mode === "original") return null;
  if (size.mode === "long") {
    const px = Math.max(16, Math.round(size.px) || 0);
    return long && long > 0 ? Math.min(long, px) : px;
  }
  const pct = Math.max(1, Math.min(100, Math.round(size.pct) || 100));
  if (pct >= 100) return null;
  if (!long || long <= 0) return null; // unknown size: render the original, then nothing to scale from
  return Math.max(16, Math.round((long * pct) / 100));
}

/** Output pixel size for a photo of width x height at the given size. */
export function outputDims(width: number, height: number, size: SizeSpec): { width: number; height: number } {
  const long = Math.max(width, height);
  const edge = maxEdgeFor(size, long);
  if (!edge || edge >= long) return { width, height };
  const s = edge / long;
  return { width: Math.max(1, Math.round(width * s)), height: Math.max(1, Math.round(height * s)) };
}

export const PUBLISH_SIZES: { id: string; label: string; px: number | null }[] = [
  { id: "original", label: "Original", px: null },
  { id: "4096", label: "4096 px", px: 4096 },
  { id: "2560", label: "2560 px", px: 2560 },
  { id: "2048", label: "2048 px", px: 2048 },
  { id: "1600", label: "1600 px", px: 1600 },
];

// ---------------------------------------------------------------- formats

export type ExportFormat = "jpeg" | "tiff" | "psd" | "png";

export const FORMATS: { id: ExportFormat; label: string; ext: string; mime: string; note: string }[] = [
  { id: "jpeg", label: "JPEG", ext: "jpg", mime: "image/jpeg", note: "Small files for sharing and the web" },
  { id: "tiff", label: "TIFF", ext: "tif", mime: "image/tiff", note: "Uncompressed, for print labs and archives" },
  { id: "psd", label: "PSD", ext: "psd", mime: "image/vnd.adobe.photoshop", note: "Opens in Photoshop as one layer" },
  { id: "png", label: "PNG", ext: "png", mime: "image/png", note: "Lossless, sRGB only" },
];

export function formatInfo(f: ExportFormat) {
  return FORMATS.find((x) => x.id === f) ?? FORMATS[0];
}

/** PNG files carry no colour profile here, so they are always sRGB. */
export function effectiveSpace(format: ExportFormat, space: ColorSpace): ColorSpace {
  return format === "png" ? "srgb" : space;
}

// ---------------------------------------------------------------- names

/** Export names for the photos, unique within the batch. */
export function buildNames(
  photos: { filename: string }[],
  template: string,
  ctx: { project: string; ext: string; date?: Date },
): string[] {
  const names = photos.map((p, i) =>
    exportFilename(template || "{original}", { original: p.filename, seq: i + 1, project: ctx.project, ext: ctx.ext, date: ctx.date }),
  );
  return uniqueNames(names);
}

/** Zip file name for a batch: "<project>-<date>.zip". */
export function zipName(project: string, date: Date = new Date()): string {
  const base = exportFilename("{project}-{date}", { original: "", seq: 1, project: project || "photos", ext: "zip", date });
  return base;
}

// ---------------------------------------------------------------- schedule

const two = (n: number) => String(n).padStart(2, "0");

/** "YYYY-MM-DD" and "HH:MM" in the device's local time for a Date. */
export function localParts(d: Date): { date: string; time: string } {
  return { date: `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`, time: `${two(d.getHours())}:${two(d.getMinutes())}` };
}

/**
 * The local date and time the photographer picked, as an ISO instant (UTC).
 * Returns null when either part is missing or not a real date.
 */
export function localToIso(date: string, time: string): string | null {
  const dm = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date.trim());
  const tm = /^(\d{1,2}):(\d{2})$/.exec(time.trim());
  if (!dm || !tm) return null;
  const y = Number(dm[1]), mo = Number(dm[2]), d = Number(dm[3]), h = Number(tm[1]), mi = Number(tm[2]);
  if (mo < 1 || mo > 12 || d < 1 || d > 31 || h > 23 || mi > 59) return null;
  const dt = new Date(y, mo - 1, d, h, mi, 0, 0);
  if (isNaN(dt.getTime())) return null;
  // Reject rolled-over dates such as 31 February.
  if (dt.getFullYear() !== y || dt.getMonth() !== mo - 1 || dt.getDate() !== d) return null;
  return dt.toISOString();
}

/** Tomorrow at 9:00 in local time: a sensible first schedule. */
export function defaultSchedule(now: Date = new Date()): { date: string; time: string } {
  const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 9, 0, 0, 0);
  return localParts(d);
}

const YEAR_MS = 366 * 24 * 3600 * 1000;

/** Problem with a schedule in plain words, or "" when it is fine. */
export function scheduleProblem(iso: string | null, now: Date = new Date()): string {
  if (!iso) return "Pick a date and a time";
  const t = new Date(iso).getTime();
  if (t <= now.getTime() + 60 * 1000) return "Pick a time in the future";
  if (t - now.getTime() > YEAR_MS) return "Schedule at most a year ahead";
  return "";
}

/** Friendly local date and time, e.g. "Fri 12 Dec, 09:00". */
export function formatWhen(iso: string, locale?: string): string {
  const d = new Date(iso);
  if (isNaN(d.getTime())) return "";
  return d.toLocaleString(locale, { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
}

export function isEmailish(v: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v.trim());
}

// ---------------------------------------------------------------- publish plan

export interface PublishDest {
  kind: "new" | "existing";
  newName: string;
  collectionId: string;
  setMode: "default" | "existing" | "new";
  setId: string;
  newSetName: string;
}

/**
 * The destination fields for POST /api/editor/save. The first save creates a
 * new gallery or set; later saves reuse what the first one created
 * (`created` holds the ids it returned).
 */
export function saveDestination(dest: PublishDest, created: { collectionId: string; setId: string } | null): Record<string, string> {
  if (created) return { destCollectionId: created.collectionId, destSetId: created.setId };
  if (dest.kind === "new") return { newCollectionName: dest.newName.trim() };
  const out: Record<string, string> = { destCollectionId: dest.collectionId };
  if (dest.setMode === "existing" && dest.setId) out.destSetId = dest.setId;
  if (dest.setMode === "new" && dest.newSetName.trim()) out.newSetName = dest.newSetName.trim();
  return out;
}

/** What is missing before publishing, in plain words, or "". */
export function destProblem(dest: PublishDest): string {
  if (dest.kind === "new" && !dest.newName.trim()) return "Name the new gallery";
  if (dest.kind === "existing" && !dest.collectionId) return "Choose a gallery";
  if (dest.kind === "existing" && dest.setMode === "new" && !dest.newSetName.trim()) return "Name the new set";
  return "";
}

/** Rough time left for a batch, from the average time per photo so far. */
export function etaText(done: number, total: number, elapsedMs: number): string {
  if (done <= 0 || done >= total) return "";
  const left = ((elapsedMs / done) * (total - done)) / 1000;
  if (left < 60) return `about ${Math.max(1, Math.round(left))} s left`;
  return `about ${Math.round(left / 60)} min left`;
}
