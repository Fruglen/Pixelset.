// Pixora Photo Editor: photos opened straight from the photographer's device.
//
// Nothing here uploads anything. A file picked on the device (or handed to the
// installed app by the operating system) becomes an EditorItem whose src is a
// blob: URL the browser can decode:
//  - JPEG, PNG, WebP, AVIF, GIF: the file itself.
//  - HEIC / HEIF and TIFF: the file itself when this browser decodes it
//    (Safari does), otherwise a plain message.
//  - RAW (.arw .cr2 .cr3 .crw .dng .nef .orf .pef .raf .raw .rw2): the largest
//    JPEG preview the camera embedded in the file, found by scanning for
//    FF D8 FF ... FF D9 spans (same idea as src/lib/raw-preview.ts, in the browser).
// Edits of local photos are kept in IndexedDB keyed by filename + size +
// lastModified, so opening the same file again brings its edit back.
//
// The top half of this file is pure (no DOM) and unit tested in
// tests/unit-editor-local.test.ts. The bottom half needs a browser.

import { addLocalItems, blankState, getStore, subscribe, type EditorItem, type EditorState } from "./editor-store";

// ------------------------------------------------------------------ formats

export const RAW_EXTENSIONS = ["arw", "cr2", "cr3", "crw", "dng", "nef", "orf", "pef", "raf", "raw", "rw2"] as const;
export const HEIC_EXTENSIONS = ["heic", "heif"] as const;
export const TIFF_EXTENSIONS = ["tif", "tiff"] as const;
export const WEB_IMAGE_EXTENSIONS = ["jpg", "jpeg", "png", "webp", "avif", "gif"] as const;

export type LocalKind = "jpeg" | "png" | "webp" | "avif" | "gif" | "heic" | "tiff" | "raw";

const MIME_KIND: Record<string, LocalKind> = {
  "image/jpeg": "jpeg",
  "image/jpg": "jpeg",
  "image/pjpeg": "jpeg",
  "image/png": "png",
  "image/webp": "webp",
  "image/avif": "avif",
  "image/gif": "gif",
  "image/heic": "heic",
  "image/heif": "heic",
  "image/heic-sequence": "heic",
  "image/heif-sequence": "heic",
  "image/tiff": "tiff",
};

/** File input / picker filter for everything the editor can open locally. */
export const LOCAL_ACCEPT = [
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/avif",
  "image/heic",
  "image/heif",
  "image/tiff",
  ...WEB_IMAGE_EXTENSIONS.map((e) => `.${e}`),
  ...HEIC_EXTENSIONS.map((e) => `.${e}`),
  ...TIFF_EXTENSIONS.map((e) => `.${e}`),
  ...RAW_EXTENSIONS.map((e) => `.${e}`),
].join(",");

/** `types` for showOpenFilePicker (Chromium needs one MIME key per group). */
export const PICKER_TYPES = [
  {
    description: "Photos",
    accept: {
      "image/jpeg": [".jpg", ".jpeg"],
      "image/png": [".png"],
      "image/webp": [".webp"],
      "image/avif": [".avif"],
      "image/heic": [".heic", ".heif"],
      "image/tiff": [".tif", ".tiff"],
    } as Record<string, string[]>,
  },
  {
    description: "Camera RAW",
    accept: { "application/octet-stream": RAW_EXTENSIONS.map((e) => `.${e}`) } as Record<string, string[]>,
  },
];

export function extOf(name: string): string {
  const m = /\.([^./\\]+)$/.exec(name || "");
  return m ? m[1].toLowerCase() : "";
}

/** What kind of photo a file is, from its name and MIME type. Null when the editor cannot open it. */
export function fileKind(name: string, mime = ""): LocalKind | null {
  const ext = extOf(name);
  if ((RAW_EXTENSIONS as readonly string[]).includes(ext)) return "raw";
  if ((HEIC_EXTENSIONS as readonly string[]).includes(ext)) return "heic";
  if ((TIFF_EXTENSIONS as readonly string[]).includes(ext)) return "tiff";
  if (ext === "jpg" || ext === "jpeg" || ext === "jpe") return "jpeg";
  if (ext === "png" || ext === "webp" || ext === "avif" || ext === "gif") return ext;
  const byMime = MIME_KIND[(mime || "").toLowerCase()];
  return byMime ?? null;
}

// ------------------------------------------------- embedded JPEG previews

export interface JpegSpan {
  start: number;
  /** Exclusive, just past the FF D9. -1 when no EOI came before the next SOI or the end. */
  end: number;
}

/**
 * Streaming SOI/EOI scanner. Feed the file in chunks (in order) and read
 * `spans` at the end. Each span starts at an SOI (FF D8 FF) and ends at the
 * last EOI (FF D9) seen before the next SOI or the end of the file. Markers
 * split across chunk boundaries are handled.
 */
export class JpegSpanScanner {
  spans: JpegSpan[] = [];
  private curStart = -1;
  private curEnd = -1;
  private base = 0; // file offset of the next chunk's first byte
  private tail: number[] = []; // up to 2 trailing bytes of the previous chunk
  private done = false;

  push(chunk: Uint8Array, last = false): void {
    if (this.done) return;
    // Join the kept tail bytes with this chunk.
    const t = this.tail.length;
    let buf: Uint8Array = chunk;
    if (t) {
      buf = new Uint8Array(t + chunk.length);
      for (let k = 0; k < t; k++) buf[k] = this.tail[k];
      buf.set(chunk, t);
    }
    const off = this.base - t; // file offset of buf[0]
    const len = buf.length;
    // Markers are up to 3 bytes: keep the last 2 bytes for the next chunk.
    const limit = last ? len : Math.max(0, len - 2);
    for (let i = buf.indexOf(0xff); i >= 0 && i < limit; i = buf.indexOf(0xff, i + 1)) {
      const b1 = buf[i + 1];
      if (b1 === 0xd8 && i + 2 < len && buf[i + 2] === 0xff) {
        this.flush();
        this.curStart = off + i;
        this.curEnd = -1;
      } else if (b1 === 0xd9 && i + 1 < len && this.curStart >= 0) {
        this.curEnd = off + i + 2;
      }
    }
    this.tail = [];
    for (let k = limit; k < len; k++) this.tail.push(buf[k]);
    this.base += chunk.length;
    if (last) {
      this.flush();
      this.curStart = -1;
      this.done = true;
    }
  }

  private flush() {
    if (this.curStart >= 0) this.spans.push({ start: this.curStart, end: this.curEnd });
  }
}

/** All JPEG spans in a whole buffer. */
export function findJpegSpans(bytes: Uint8Array): JpegSpan[] {
  const s = new JpegSpanScanner();
  s.push(bytes, true);
  return s.spans;
}

/**
 * Candidate previews, largest first: complete spans plus each span merged with
 * the next one (an EXIF thumbnail inside a preview ends with its own EOI and
 * splits the preview in two). Tiny spans (< minBytes) are dropped.
 */
export function jpegCandidates(spans: JpegSpan[], minBytes = 1024): JpegSpan[] {
  const out: JpegSpan[] = spans.filter((s) => s.end > 0);
  for (let i = 0; i + 1 < spans.length; i++) {
    if (spans[i + 1].end > 0) out.push({ start: spans[i].start, end: spans[i + 1].end });
  }
  const seen: Record<string, true> = {};
  return out
    .filter((s) => s.end - s.start >= minBytes)
    .filter((s) => {
      const k = `${s.start}-${s.end}`;
      if (seen[k]) return false;
      seen[k] = true;
      return true;
    })
    .sort((a, b) => b.end - b.start - (a.end - a.start));
}

export interface JpegFrameInfo {
  /** true: baseline/extended/progressive (browsers decode it). false: lossless or broken. null: header ran past `head`. */
  decodable: boolean | null;
  width: number;
  height: number;
}

/**
 * Walk the marker segments of a JPEG head (bytes from its SOI) to the frame
 * header. SOF0/1/2 are decodable; lossless SOF3 tiles (CR2 sensor data) and
 * anything unreadable are rejected before a decode is tried.
 */
export function jpegFrameInfo(head: Uint8Array): JpegFrameInfo {
  const no = { decodable: false, width: 0, height: 0 };
  if (head.length < 4 || head[0] !== 0xff || head[1] !== 0xd8) return no;
  let i = 2;
  while (i + 4 <= head.length) {
    if (head[i] !== 0xff) return no;
    let m = head[i + 1];
    while (m === 0xff && i + 2 < head.length) {
      i++;
      m = head[i + 1];
    }
    if (m === 0xc0 || m === 0xc1 || m === 0xc2) {
      if (i + 9 > head.length) return { decodable: true, width: 0, height: 0 };
      const height = (head[i + 5] << 8) | head[i + 6];
      const width = (head[i + 7] << 8) | head[i + 8];
      return { decodable: true, width, height };
    }
    if (m >= 0xc3 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) return no;
    if (m === 0xda || m === 0xd9) return no;
    if (m === 0x01 || (m >= 0xd0 && m <= 0xd7)) {
      i += 2;
      continue;
    }
    if (i + 4 > head.length) break;
    const segLen = (head[i + 2] << 8) | head[i + 3];
    if (segLen < 2) return no;
    i += 2 + segLen;
  }
  return { decodable: null, width: 0, height: 0 };
}

// ------------------------------------------------------- TIFF / EXIF info

export interface TiffInfo {
  /** EXIF orientation 1..8, 0 when absent. */
  orientation: number;
  /** DateTimeOriginal as "YYYY-MM-DDTHH:MM:SS" (camera local time), or null. */
  capturedAt: string | null;
}

/**
 * Read orientation and capture time from a TIFF structure starting at `at`.
 * `rootIsExif`: the first IFD is itself the Exif IFD (CR3's CMT2 box). Never throws.
 */
export function readTiffInfo(b: Uint8Array, at = 0, rootIsExif = false): TiffInfo {
  const info: TiffInfo = { orientation: 0, capturedAt: null };
  try {
    if (at + 8 > b.length) return info;
    const le = b[at] === 0x49 && b[at + 1] === 0x49;
    const be = b[at] === 0x4d && b[at + 1] === 0x4d;
    if (!le && !be) return info;
    const u16 = (p: number) => (le ? b[at + p] | (b[at + p + 1] << 8) : (b[at + p] << 8) | b[at + p + 1]);
    const u32 = (p: number) =>
      le
        ? (b[at + p] | (b[at + p + 1] << 8) | (b[at + p + 2] << 16)) + b[at + p + 3] * 0x1000000
        : b[at + p] * 0x1000000 + ((b[at + p + 1] << 16) | (b[at + p + 2] << 8) | b[at + p + 3]);
    const inRange = (p: number, n: number) => p >= 0 && at + p + n <= b.length;
    const readIfd = (p: number, onTag: (tag: number, type: number, count: number, valueAt: number) => void) => {
      if (!inRange(p, 2)) return;
      const n = u16(p);
      if (n > 1000) return;
      for (let k = 0; k < n; k++) {
        const e = p + 2 + k * 12;
        if (!inRange(e, 12)) return;
        onTag(u16(e), u16(e + 2), u32(e + 4), e + 8);
      }
    };
    let exifPtr = rootIsExif ? u32(4) : 0;
    if (!rootIsExif) {
      readIfd(u32(4), (tag, type, count, v) => {
        if (tag === 0x0112 && type === 3) {
          const o = u16(v);
          if (o >= 1 && o <= 8) info.orientation = o;
        } else if (tag === 0x8769) exifPtr = u32(v);
      });
    }
    if (exifPtr > 0) {
      readIfd(exifPtr, (tag, type, count, v) => {
        if (tag !== 0x9003 || type !== 2 || count < 19) return;
        const p = count > 4 ? u32(v) : v;
        if (!inRange(p, 19)) return;
        let s = "";
        for (let k = 0; k < 19; k++) s += String.fromCharCode(b[at + p + k]);
        const m = /^(\d{4}):(\d{2}):(\d{2})[ T](\d{2}):(\d{2}):(\d{2})$/.exec(s);
        if (m && m[1] !== "0000") info.capturedAt = `${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:${m[6]}`;
      });
    }
  } catch {
    /* unreadable: keep what we have */
  }
  return info;
}

/** Orientation and capture time from a JPEG head (its APP1 Exif segment). */
export function jpegExifInfo(head: Uint8Array): TiffInfo {
  const none: TiffInfo = { orientation: 0, capturedAt: null };
  if (head.length < 4 || head[0] !== 0xff || head[1] !== 0xd8) return none;
  let i = 2;
  while (i + 4 <= head.length && head[i] === 0xff) {
    const m = head[i + 1];
    if (m === 0xda || m === 0xd9) break;
    const segLen = (head[i + 2] << 8) | head[i + 3];
    if (segLen < 2) break;
    if (m === 0xe1 && i + 10 <= head.length) {
      const sig = String.fromCharCode(head[i + 4], head[i + 5], head[i + 6], head[i + 7]);
      if (sig === "Exif" && head[i + 8] === 0 && head[i + 9] === 0) return readTiffInfo(head, i + 10);
    }
    i += 2 + segLen;
  }
  return none;
}

/**
 * Orientation and capture time from the start of a RAW file. TIFF based RAWs
 * (ARW, CR2, NEF, DNG, PEF, ORF "IIRO", RW2 "IIU") carry them in IFD0; CR3
 * carries a TIFF in its CMT1 box. Other containers return zeros.
 */
export function rawHeaderInfo(head: Uint8Array): TiffInfo {
  if (head.length >= 8) {
    const a = head[0], b = head[1];
    if ((a === 0x49 && b === 0x49) || (a === 0x4d && b === 0x4d)) return readTiffInfo(head, 0);
  }
  // CR3: ISO media file; the CMT1 box holds IFD0, CMT2 the Exif IFD.
  const find = (tag: string) => {
    const c0 = tag.charCodeAt(0);
    for (let i = head.indexOf(c0); i >= 0 && i + 4 <= head.length; i = head.indexOf(c0, i + 1)) {
      if (head[i + 1] === tag.charCodeAt(1) && head[i + 2] === tag.charCodeAt(2) && head[i + 3] === tag.charCodeAt(3)) return i + 4;
    }
    return -1;
  };
  const cmt1 = find("CMT1");
  if (cmt1 < 0) return { orientation: 0, capturedAt: null };
  const info = readTiffInfo(head, cmt1);
  if (!info.capturedAt) {
    const cmt2 = find("CMT2");
    if (cmt2 >= 0) {
      // CMT2 is a TIFF whose IFD0 is the Exif IFD.
      info.capturedAt = readTiffInfo(head, cmt2, true).capturedAt;
    }
  }
  return info;
}

// ----------------------------------------------------------- identities

/** IndexedDB key for a local file's saved edit. */
export function localKey(f: { name: string; size: number; lastModified: number }): string {
  return `${f.name}|${f.size}|${f.lastModified}`;
}

/** Next free n for "local:<n>" ids. */
export function nextLocalIndex(ids: string[]): number {
  let max = 0;
  for (let i = 0; i < ids.length; i++) {
    const m = /^local:(\d+)$/.exec(ids[i]);
    if (m) max = Math.max(max, parseInt(m[1], 10));
  }
  return max + 1;
}

/** The parts of an EditorState kept for a local file (no analysis, no id). */
export type SavedLocalState = Omit<EditorState, "photoId" | "analysis">;

export function savedFromState(st: EditorState): SavedLocalState {
  return {
    flag: st.flag,
    rating: st.rating,
    label: st.label,
    inEdit: st.inEdit,
    recipe: st.recipe,
    styleId: st.styleId,
    reference: st.reference,
    editedAt: st.editedAt,
  };
}

export function stateFromSaved(photoId: string, saved: Partial<SavedLocalState> | null | undefined): EditorState {
  const st = blankState(photoId);
  if (!saved || typeof saved !== "object") return st;
  if (saved.flag === "PICK" || saved.flag === "REJECT" || saved.flag === "NONE") st.flag = saved.flag;
  if (typeof saved.rating === "number" && saved.rating >= 0 && saved.rating <= 5) st.rating = Math.round(saved.rating);
  if (typeof saved.label === "string" && ["", "red", "yellow", "green", "blue", "purple"].includes(saved.label)) st.label = saved.label;
  if (typeof saved.inEdit === "boolean") st.inEdit = saved.inEdit;
  if (saved.recipe && typeof saved.recipe === "object") st.recipe = saved.recipe;
  if (typeof saved.styleId === "string") st.styleId = saved.styleId;
  if (typeof saved.reference === "boolean") st.reference = saved.reference;
  if (typeof saved.editedAt === "string") st.editedAt = saved.editedAt;
  return st;
}

// =================================================================== browser

const CHUNK = 4 * 1024 * 1024;
const HEAD_BYTES = 256 * 1024;
const MAX_TRIES = 6;
const THUMB_EDGE = 480;

async function bytesOf(blob: Blob): Promise<Uint8Array> {
  return new Uint8Array(await blob.arrayBuffer());
}

/** Scan a RAW file in 4 MB slices (never the whole file in memory at once). */
export async function scanFileForJpegs(file: Blob): Promise<JpegSpan[]> {
  const sc = new JpegSpanScanner();
  for (let pos = 0; pos < file.size; pos += CHUNK) {
    const end = Math.min(file.size, pos + CHUNK);
    sc.push(await bytesOf(file.slice(pos, end)), end >= file.size);
  }
  if (file.size === 0) sc.push(new Uint8Array(0), true);
  return sc.spans;
}

async function decode(blob: Blob): Promise<ImageBitmap | null> {
  try {
    return await createImageBitmap(blob, { imageOrientation: "from-image" } as ImageBitmapOptions);
  } catch {
    try {
      return await createImageBitmap(blob);
    } catch {
      return null;
    }
  }
}

function canvasOf(w: number, h: number): HTMLCanvasElement {
  const c = document.createElement("canvas");
  c.width = Math.max(1, Math.round(w));
  c.height = Math.max(1, Math.round(h));
  return c;
}

function canvasBlob(c: HTMLCanvasElement, type: string, q: number): Promise<Blob | null> {
  return new Promise((res) => c.toBlob((b) => res(b), type, q));
}

/** Draw a bitmap turned by an EXIF orientation (only rotations and flips). */
function drawOriented(bmp: ImageBitmap, orientation: number, scale = 1): HTMLCanvasElement {
  const w = bmp.width * scale, h = bmp.height * scale;
  const swap = orientation >= 5 && orientation <= 8;
  const c = canvasOf(swap ? h : w, swap ? w : h);
  const ctx = c.getContext("2d")!;
  const W = c.width, H = c.height;
  switch (orientation) {
    case 2: ctx.setTransform(-1, 0, 0, 1, W, 0); break;
    case 3: ctx.setTransform(-1, 0, 0, -1, W, H); break;
    case 4: ctx.setTransform(1, 0, 0, -1, 0, H); break;
    case 5: ctx.setTransform(0, 1, 1, 0, 0, 0); break;
    case 6: ctx.setTransform(0, 1, -1, 0, W, 0); break;
    case 7: ctx.setTransform(0, -1, -1, 0, W, H); break;
    case 8: ctx.setTransform(0, -1, 1, 0, 0, H); break;
    default: break;
  }
  ctx.drawImage(bmp, 0, 0, w, h);
  return c;
}

export interface RawPreview {
  blob: Blob;
  bitmap: ImageBitmap;
  capturedAt: string | null;
}

/**
 * Find the largest embedded JPEG preview in a RAW file that this browser
 * decodes. Turns it upright when the RAW says so and the JPEG does not.
 */
export async function extractRawPreview(file: Blob): Promise<RawPreview | null> {
  const head = await bytesOf(file.slice(0, Math.min(file.size, HEAD_BYTES)));
  const raw = rawHeaderInfo(head);
  const spans = await scanFileForJpegs(file);
  let tried = 0;
  let best: { blob: Blob; bmp: ImageBitmap; long: number; exif: TiffInfo } | null = null;
  for (const s of jpegCandidates(spans)) {
    if (tried >= MAX_TRIES) break;
    const jhead = await bytesOf(file.slice(s.start, Math.min(s.end, s.start + HEAD_BYTES)));
    const frame = jpegFrameInfo(jhead);
    if (frame.decodable === false) continue;
    if (frame.width > 100_000 || frame.height > 100_000) continue;
    tried++;
    const blob = file.slice(s.start, s.end, "image/jpeg");
    const bmp = await decode(blob);
    if (!bmp) continue;
    const long = Math.max(bmp.width, bmp.height);
    const exif = jpegExifInfo(jhead);
    if (!best || long > best.long) {
      best?.bmp.close();
      best = { blob, bmp, long, exif };
    } else bmp.close();
    if (long >= 1024) break; // candidates are largest first
  }
  if (!best) return null;
  const capturedAt = best.exif.capturedAt ?? raw.capturedAt;
  // The browser already applied the JPEG's own orientation. When only the RAW
  // header knows it, bake it in so every view shows the photo upright.
  if (!best.exif.orientation && raw.orientation > 1) {
    const c = drawOriented(best.bmp, raw.orientation);
    best.bmp.close();
    const upright = await canvasBlob(c, "image/jpeg", 0.95);
    const bmp2 = upright ? await decode(upright) : null;
    if (!upright || !bmp2) return null;
    return { blob: upright, bitmap: bmp2, capturedAt };
  }
  // Copy the span into its own Blob so the File slice does not pin the RAW.
  const own = new Blob([await best.blob.arrayBuffer()], { type: "image/jpeg" });
  return { blob: own, bitmap: best.bmp, capturedAt };
}

let heicGuess: boolean | null = null;
/** Best guess without a sample file: WebKit (Safari) decodes HEIC, Chromium and Firefox do not. */
export function heicLikelySupported(): boolean {
  if (heicGuess !== null) return heicGuess;
  if (typeof navigator === "undefined") return false;
  const ua = navigator.userAgent;
  const webkitOnly = /AppleWebKit/.test(ua) && !/Chrome|Chromium|CriOS|Edg|OPR|Firefox|FxiOS|Android/.test(ua);
  const iosAny = /iPhone|iPad|iPod/.test(ua); // every iOS browser is WebKit
  heicGuess = webkitOnly || iosAny;
  return heicGuess;
}

// --------------------------------------------------------------- IndexedDB

const DB_NAME = "pixora-editor-local";
const STORE = "edits";

function openDb(): Promise<IDBDatabase | null> {
  return new Promise((resolve) => {
    if (typeof indexedDB === "undefined") return resolve(null);
    try {
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => {
        if (!req.result.objectStoreNames.contains(STORE)) req.result.createObjectStore(STORE);
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
      req.onblocked = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

let dbPromise: Promise<IDBDatabase | null> | null = null;
function db(): Promise<IDBDatabase | null> {
  if (!dbPromise) dbPromise = openDb();
  return dbPromise;
}

export async function loadLocalEdit(key: string): Promise<Partial<SavedLocalState> | null> {
  const d = await db();
  if (!d) return null;
  return new Promise((resolve) => {
    try {
      const req = d.transaction(STORE, "readonly").objectStore(STORE).get(key);
      req.onsuccess = () => resolve((req.result as { state?: Partial<SavedLocalState> } | undefined)?.state ?? null);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export async function saveLocalEdit(key: string, state: SavedLocalState): Promise<boolean> {
  const d = await db();
  if (!d) return false;
  return new Promise((resolve) => {
    try {
      const tx = d.transaction(STORE, "readwrite");
      tx.objectStore(STORE).put({ state, savedAt: new Date().toISOString() }, key);
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => resolve(false);
      tx.onabort = () => resolve(false);
    } catch {
      resolve(false);
    }
  });
}

// Keep edits of local photos in IndexedDB as they change (the server save in
// editor-store skips "local:" ids).
let watching = false;
const lastSaved: Record<string, EditorState> = {};
let saveTimer: ReturnType<typeof setTimeout> | null = null;

function flushLocalEdits() {
  saveTimer = null;
  const items = getStore().items;
  for (let i = 0; i < items.length; i++) {
    const it = items[i];
    if (!it.photo.local || !it.photo.file) continue;
    if (lastSaved[it.photo.id] === it.state) continue;
    lastSaved[it.photo.id] = it.state;
    void saveLocalEdit(localKey(it.photo.file), savedFromState(it.state));
  }
}

export function watchLocalEdits() {
  if (watching || typeof window === "undefined") return;
  watching = true;
  subscribe(() => {
    if (saveTimer) return;
    saveTimer = setTimeout(flushLocalEdits, 600);
  });
  window.addEventListener("pagehide", () => {
    if (saveTimer) {
      clearTimeout(saveTimer);
      flushLocalEdits();
    }
  });
}

// ------------------------------------------------------------ open files

export interface LocalOpenResult {
  items: EditorItem[];
  errors: string[];
}

async function thumbOf(bmp: ImageBitmap): Promise<string | null> {
  const scale = Math.min(1, THUMB_EDGE / Math.max(bmp.width, bmp.height));
  const c = drawOriented(bmp, 1, scale);
  const b = await canvasBlob(c, "image/jpeg", 0.82);
  return b ? URL.createObjectURL(b) : null;
}

/** Turn one File into an EditorItem (or a plain error message). */
export async function prepareLocalFile(file: File, id: string): Promise<EditorItem | string> {
  const kind = fileKind(file.name, file.type);
  if (!kind) return `${file.name}: this isn't a photo the editor can open.`;
  let srcBlob: Blob = file;
  let bmp: ImageBitmap | null = null;
  let capturedAt: string | null = null;
  if (kind === "raw") {
    const prev = await extractRawPreview(file).catch(() => null);
    if (!prev) return `${file.name}: no preview could be read from this RAW file.`;
    srcBlob = prev.blob;
    bmp = prev.bitmap;
    capturedAt = prev.capturedAt;
  } else {
    bmp = await decode(file);
    if (!bmp) {
      if (kind === "heic") return `${file.name}: this browser can't open HEIC photos. Open it in Safari, or save it as JPEG first.`;
      if (kind === "tiff") return `${file.name}: this browser can't open TIFF files. Open it in Safari, or save it as JPEG first.`;
      return `${file.name}: this photo could not be read.`;
    }
    if (kind === "jpeg") {
      const head = await bytesOf(file.slice(0, Math.min(file.size, HEAD_BYTES))).catch(() => new Uint8Array(0));
      capturedAt = jpegExifInfo(head).capturedAt;
    } else if (kind === "tiff") {
      const head = await bytesOf(file.slice(0, Math.min(file.size, HEAD_BYTES))).catch(() => new Uint8Array(0));
      capturedAt = readTiffInfo(head, 0).capturedAt;
    }
  }
  const width = bmp.width, height = bmp.height;
  const thumb = await thumbOf(bmp).catch(() => null);
  bmp.close();
  const src = URL.createObjectURL(srcBlob);
  const saved = await loadLocalEdit(localKey(file)).catch(() => null);
  const state = stateFromSaved(id, saved);
  lastSaved[id] = state;
  return {
    photo: {
      id,
      filename: file.name,
      src,
      thumb: thumb ?? src,
      width,
      height,
      capturedAt: capturedAt ?? (file.lastModified ? new Date(file.lastModified).toISOString() : null),
      setId: null,
      local: true,
      file,
    },
    state,
  };
}

/**
 * Open files from the device as local items (no upload). Files are read one
 * at a time so a folder of 45 MP RAWs does not fill the memory. Calls
 * addLocalItems once at the end and starts keeping their edits in IndexedDB.
 */
export async function openLocalFiles(
  files: File[],
  opts: { onProgress?: (done: number, total: number) => void } = {}
): Promise<LocalOpenResult> {
  watchLocalEdits();
  const list = files.filter((f) => f && f.size > 0);
  const store = getStore();
  // Skip files that are already open (same name, size and date).
  const open: Record<string, true> = {};
  for (let i = 0; i < store.items.length; i++) {
    const f = store.items[i].photo.file;
    if (store.items[i].photo.local && f) open[localKey(f)] = true;
  }
  let n = nextLocalIndex(store.items.map((i) => i.photo.id));
  const items: EditorItem[] = [];
  const errors: string[] = [];
  for (let i = 0; i < list.length; i++) {
    opts.onProgress?.(i, list.length);
    const f = list[i];
    if (open[localKey(f)]) continue;
    open[localKey(f)] = true;
    const r = await prepareLocalFile(f, `local:${n}`).catch(() => `${f.name}: this photo could not be read.`);
    if (typeof r === "string") errors.push(r);
    else {
      items.push(r);
      n++;
    }
  }
  opts.onProgress?.(list.length, list.length);
  if (files.length && !list.length) errors.push("Those files are empty.");
  // Sort by capture time, then name, like a camera card.
  items.sort((a, b) => (a.photo.capturedAt ?? "").localeCompare(b.photo.capturedAt ?? "") || a.photo.filename.localeCompare(b.photo.filename));
  if (items.length) addLocalItems(items);
  return { items, errors };
}

// ------------------------------------------------------------ pickers

type PickerWindow = Window & {
  showOpenFilePicker?: (o?: unknown) => Promise<Array<{ getFile(): Promise<File> }>>;
  showDirectoryPicker?: (o?: unknown) => Promise<unknown>;
};

export function canPickFiles(): boolean {
  return typeof window !== "undefined" && typeof (window as PickerWindow).showOpenFilePicker === "function";
}

export function canPickFolder(): boolean {
  return typeof window !== "undefined" && typeof (window as PickerWindow).showDirectoryPicker === "function";
}

/** File System Access open picker. Returns [] when cancelled. */
export async function pickFilesWithPicker(): Promise<File[]> {
  const w = window as PickerWindow;
  if (!w.showOpenFilePicker) return [];
  try {
    const handles = await w.showOpenFilePicker({ multiple: true, types: PICKER_TYPES, excludeAcceptAllOption: false, id: "pixora-editor-open" });
    return filesFromHandles(handles);
  } catch {
    return []; // cancelled
  }
}

/** Every photo in a folder (and its sub folders, 3 levels deep). Returns [] when cancelled. */
export async function pickFolderWithPicker(): Promise<File[]> {
  const w = window as PickerWindow;
  if (!w.showDirectoryPicker) return [];
  let dir: unknown;
  try {
    dir = await w.showDirectoryPicker({ id: "pixora-editor-folder", mode: "read" });
  } catch {
    return [];
  }
  const out: File[] = [];
  await walkDir(dir, out, 0);
  return out;
}

type DirLike = { values(): { next(): Promise<{ done?: boolean; value?: { kind: string; name: string; getFile?: () => Promise<File> } }> } };

async function walkDir(dir: unknown, out: File[], depth: number) {
  const it = (dir as DirLike).values();
  for (;;) {
    const r = await it.next();
    if (r.done || !r.value) break;
    const h = r.value;
    if (h.kind === "file" && fileKind(h.name) && h.getFile) {
      try {
        out.push(await h.getFile());
      } catch {}
    } else if (h.kind === "directory" && depth < 3 && !h.name.startsWith(".")) {
      await walkDir(h, out, depth + 1);
    }
    if (out.length >= 2000) break;
  }
}

/** Files from FileSystemFileHandles (pickers and the installed app's file launches). */
export async function filesFromHandles(handles: ReadonlyArray<unknown>): Promise<File[]> {
  const out: File[] = [];
  for (let i = 0; i < handles.length; i++) {
    const h = handles[i] as { kind?: string; getFile?: () => Promise<File> };
    if (h && h.kind !== "directory" && typeof h.getFile === "function") {
      try {
        out.push(await h.getFile());
      } catch {}
    }
  }
  return out;
}
