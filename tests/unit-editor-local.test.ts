// Photo editor, photos opened from the device: format detection, embedded
// JPEG preview finding in RAW files, EXIF orientation / capture time, and the
// local edit keys. Small synthetic byte arrays, no browser or database needed.
// Run: node --import tsx --test tests/unit-editor-local.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  HEIC_EXTENSIONS,
  JpegSpanScanner,
  LOCAL_ACCEPT,
  RAW_EXTENSIONS,
  extOf,
  fileKind,
  findJpegSpans,
  jpegCandidates,
  jpegExifInfo,
  jpegFrameInfo,
  localKey,
  nextLocalIndex,
  rawHeaderInfo,
  readTiffInfo,
  savedFromState,
  stateFromSaved,
} from "../src/app/(dashboard)/editor/local-files";
import { RAW_EXTS, mediaTypeFor } from "../src/lib/media";

const bytes = (...parts: Array<number[] | Uint8Array>) => {
  const n = parts.reduce((a, p) => a + p.length, 0);
  const out = new Uint8Array(n);
  let o = 0;
  for (const p of parts) {
    out.set(p, o);
    o += p.length;
  }
  return out;
};
const fill = (n: number, v = 0x11) => new Array(n).fill(v);
const ascii = (s: string) => Array.from(s).map((c) => c.charCodeAt(0));

/** A fake JPEG: SOI, an APP0 segment, a frame header, some data, EOI. */
function fakeJpeg(opts: { sof?: number; w?: number; h?: number; body?: number; app1?: number[] } = {}) {
  const sof = opts.sof ?? 0xc0;
  const w = opts.w ?? 640, h = opts.h ?? 480;
  const app0 = [0xff, 0xe0, 0x00, 0x10, ...ascii("JFIF"), 0, 1, 1, 0, 0, 1, 0, 1, 0, 0];
  const frame = [0xff, sof, 0x00, 0x11, 8, h >> 8, h & 255, w >> 8, w & 255, 3, 1, 0x22, 0, 2, 0x11, 1, 3, 0x11, 1];
  return bytes([0xff, 0xd8], opts.app1 ?? [], app0, frame, fill(opts.body ?? 200, 0x42), [0xff, 0xd9]);
}

/** A TIFF with IFD0 (orientation + Exif pointer) and an Exif IFD with DateTimeOriginal. */
function fakeTiff(le: boolean, orientation: number, date: string | null) {
  const b: number[] = [];
  const u16 = (v: number) => (le ? [v & 255, v >> 8] : [v >> 8, v & 255]);
  const u32 = (v: number) => (le ? [v & 255, (v >> 8) & 255, (v >> 16) & 255, v >>> 24] : [v >>> 24, (v >> 16) & 255, (v >> 8) & 255, v & 255]);
  const entries0 = 2;
  const ifd0 = 8;
  const exifIfd = ifd0 + 2 + entries0 * 12 + 4;
  const dateAt = exifIfd + 2 + 12 + 4;
  b.push(...(le ? ascii("II") : ascii("MM")), ...u16(42), ...u32(ifd0));
  b.push(...u16(entries0));
  b.push(...u16(0x0112), ...u16(3), ...u32(1), ...u16(orientation), 0, 0);
  b.push(...u16(0x8769), ...u16(4), ...u32(1), ...u32(exifIfd));
  b.push(...u32(0));
  b.push(...u16(1));
  b.push(...u16(0x9003), ...u16(2), ...u32(20), ...u32(dateAt));
  b.push(...u32(0));
  b.push(...ascii(date ?? "0000:00:00 00:00:00"), 0);
  return b;
}

/** A TIFF whose first IFD is the Exif IFD (CR3's CMT2 box). */
function fakeExifRootTiff(date: string) {
  const b: number[] = [];
  b.push(...ascii("II"), 42, 0, 8, 0, 0, 0);
  b.push(1, 0); // one entry
  b.push(0x03, 0x90, 2, 0, 20, 0, 0, 0, 26, 0, 0, 0);
  b.push(0, 0, 0, 0);
  b.push(...ascii(date), 0);
  return b;
}

test("file kinds and extension lists", () => {
  assert.equal(extOf("IMG_0001.CR3"), "cr3");
  assert.equal(extOf("no-extension"), "");
  assert.equal(extOf("folder.v2/file"), "");
  for (const e of RAW_EXTENSIONS) assert.equal(fileKind(`a.${e.toUpperCase()}`), "raw", e);
  for (const e of HEIC_EXTENSIONS) assert.equal(fileKind(`a.${e}`), "heic");
  assert.equal(fileKind("a.jpg"), "jpeg");
  assert.equal(fileKind("a.JPEG"), "jpeg");
  assert.equal(fileKind("a.tif"), "tiff");
  assert.equal(fileKind("a.tiff"), "tiff");
  assert.equal(fileKind("a.png"), "png");
  assert.equal(fileKind("pasted", "image/heic"), "heic");
  assert.equal(fileKind("pasted", "image/jpeg"), "jpeg");
  assert.equal(fileKind("notes.txt", "text/plain"), null);
  assert.equal(fileKind("clip.mov", "video/quicktime"), null);
  for (const e of ["arw", "cr2", "cr3", "crw", "dng", "nef", "orf", "pef", "raf", "raw", "rw2", "heic", "heif", "tif", "tiff", "jpg", "png"]) {
    assert.ok(LOCAL_ACCEPT.split(",").includes(`.${e}`), `accept has .${e}`);
  }
});

test("server RAW list covers the editor's RAW list", () => {
  for (const e of ["pef", "crw", "raw"]) assert.ok(RAW_EXTS.includes(e), e);
  for (const e of RAW_EXTENSIONS) assert.equal(mediaTypeFor(`x.${e.toUpperCase()}`, "application/octet-stream"), "RAW", e);
  // E05: raw HEIC is refused by the server; the upload page converts it to JPEG first.
  assert.equal(mediaTypeFor("x.heic", "image/heic"), null);
});

test("finds JPEG spans between SOI and EOI", () => {
  const j1 = fakeJpeg({ body: 50 });
  const j2 = fakeJpeg({ body: 3000, w: 6000, h: 4000 });
  const file = bytes(fill(100, 0x00), j1, fill(37, 0x7f), j2, fill(10, 0x00));
  const spans = findJpegSpans(file);
  assert.deepEqual(spans, [
    { start: 100, end: 100 + j1.length },
    { start: 100 + j1.length + 37, end: 100 + j1.length + 37 + j2.length },
  ]);
  // FF D8 not followed by FF is not an SOI; FF D9 before any SOI is ignored.
  assert.deepEqual(findJpegSpans(bytes([0xff, 0xd9, 0xff, 0xd8, 0x00, 0xff, 0xd9])), []);
});

test("streaming scanner gives the same spans for any chunk size", () => {
  const j1 = fakeJpeg({ body: 70 });
  const j2 = fakeJpeg({ body: 500 });
  const file = bytes(fill(13, 0xff), j1, [0xff], j2, [0xff, 0xd8]);
  const whole = findJpegSpans(file);
  assert.equal(whole.length, 2, "a trailing FF D8 with no third byte is not an SOI");
  for (const size of [1, 2, 3, 5, 7, 64, 1000]) {
    const sc = new JpegSpanScanner();
    for (let p = 0; p < file.length; p += size) sc.push(file.subarray(p, Math.min(file.length, p + size)), p + size >= file.length);
    assert.deepEqual(sc.spans, whole, `chunk ${size}`);
  }
});

test("split previews are merged, small spans dropped, largest first", () => {
  // A preview whose EXIF thumbnail (with its own EOI) splits it: SOI ... [SOI thumb EOI] ... EOI
  const thumb = fakeJpeg({ body: 20 });
  const outer = bytes([0xff, 0xd8, 0xff, 0xe1, 0x00, 0x08], fill(6, 0), thumb, fill(4000, 0x33), [0xff, 0xd9]);
  const spans = findJpegSpans(outer);
  assert.equal(spans.length, 2);
  assert.equal(spans[0].end, -1, "outer SOI has no EOI before the thumbnail's SOI");
  const cands = jpegCandidates(spans);
  assert.equal(cands[0].start, 0);
  assert.equal(cands[0].end, outer.length, "merged span covers the whole preview");
  assert.ok(cands.every((c) => c.end - c.start >= 1024));
  assert.equal(jpegCandidates([{ start: 0, end: 10 }]).length, 0);
  assert.deepEqual(
    jpegCandidates([{ start: 0, end: 2000 }, { start: 3000, end: 9000 }], 1024).map((c) => c.end - c.start),
    [9000, 6000, 2000]
  );
});

test("frame header: decodable kinds and size", () => {
  const ok = jpegFrameInfo(fakeJpeg({ w: 6000, h: 4000 }));
  assert.deepEqual(ok, { decodable: true, width: 6000, height: 4000 });
  assert.equal(jpegFrameInfo(fakeJpeg({ sof: 0xc2 })).decodable, true, "progressive");
  assert.equal(jpegFrameInfo(fakeJpeg({ sof: 0xc3 })).decodable, false, "lossless CR2 sensor tile");
  assert.equal(jpegFrameInfo(bytes([0xff, 0xd8, 0xff, 0xda, 0, 4])).decodable, false, "scan before frame");
  assert.equal(jpegFrameInfo(bytes([0x00, 0x01, 0x02, 0x03])).decodable, false, "not a JPEG");
  const truncated = fakeJpeg().subarray(0, 12);
  assert.equal(jpegFrameInfo(truncated).decodable, null, "header ran out: undecided");
});

test("TIFF orientation and capture time, both byte orders", () => {
  for (const le of [true, false]) {
    const t = Uint8Array.from(fakeTiff(le, 6, "2026:12:11 09:41:07"));
    assert.deepEqual(readTiffInfo(t), { orientation: 6, capturedAt: "2026-12-11T09:41:07" }, le ? "II" : "MM");
  }
  assert.deepEqual(readTiffInfo(Uint8Array.from(fakeTiff(true, 1, null))), { orientation: 1, capturedAt: null });
  assert.deepEqual(readTiffInfo(Uint8Array.from([1, 2, 3])), { orientation: 0, capturedAt: null });
  // Corrupt pointers never throw.
  const broken = Uint8Array.from(fakeTiff(true, 8, "2026:01:02 03:04:05"));
  broken[4] = 0xff;
  broken[5] = 0xff;
  assert.deepEqual(readTiffInfo(broken), { orientation: 0, capturedAt: null });
});

test("EXIF in a JPEG's APP1 segment", () => {
  const tiff = fakeTiff(false, 8, "2025:06:30 18:00:59");
  const payload = [...ascii("Exif"), 0, 0, ...tiff];
  const app1 = [0xff, 0xe1, (payload.length + 2) >> 8, (payload.length + 2) & 255, ...payload];
  const jpg = fakeJpeg({ app1 });
  assert.deepEqual(jpegExifInfo(jpg), { orientation: 8, capturedAt: "2025-06-30T18:00:59" });
  assert.deepEqual(jpegExifInfo(fakeJpeg()), { orientation: 0, capturedAt: null });
  // The frame header is still found after the APP1 segment.
  assert.equal(jpegFrameInfo(jpg).decodable, true);
});

test("RAW headers: TIFF based and CR3", () => {
  // ARW / NEF / DNG / CR2 start with a TIFF header.
  const nef = bytes(Uint8Array.from(fakeTiff(false, 6, "2026:03:04 05:06:07")), fill(100));
  assert.deepEqual(rawHeaderInfo(nef), { orientation: 6, capturedAt: "2026-03-04T05:06:07" });
  // CR3: ISO media boxes; CMT1 holds IFD0, CMT2 holds the Exif IFD.
  const cmt1 = fakeTiff(true, 3, null);
  const cmt2 = fakeExifRootTiff("2024:02:29 23:59:58");
  const cr3 = bytes(
    [0, 0, 0, 24], ascii("ftypcrx "), fill(12, 0),
    [0, 0, (cmt1.length + 8) >> 8, (cmt1.length + 8) & 255], ascii("CMT1"), cmt1,
    [0, 0, 0, cmt2.length + 8], ascii("CMT2"), cmt2
  );
  assert.deepEqual(rawHeaderInfo(cr3), { orientation: 3, capturedAt: "2024-02-29T23:59:58" });
  // Fuji RAF and others: nothing known from the header (their JPEG carries EXIF).
  assert.deepEqual(rawHeaderInfo(bytes(ascii("FUJIFILMCCD-RAW "), fill(64))), { orientation: 0, capturedAt: null });
});

test("local keys, ids and saved edits", () => {
  assert.equal(localKey({ name: "A.CR3", size: 123, lastModified: 456 }), "A.CR3|123|456");
  assert.equal(nextLocalIndex([]), 1);
  assert.equal(nextLocalIndex(["p1", "local:3", "local:10", "local:x"]), 11);
  const st = stateFromSaved("local:4", {
    flag: "PICK",
    rating: 4,
    label: "green",
    inEdit: true,
    recipe: { exposure: 0.5 } as never,
    editedAt: "2026-12-11T10:00:00.000Z",
  });
  assert.equal(st.photoId, "local:4");
  assert.equal(st.flag, "PICK");
  assert.equal(st.rating, 4);
  assert.equal(st.label, "green");
  assert.equal(st.inEdit, true);
  assert.deepEqual(st.recipe, { exposure: 0.5 });
  assert.equal(st.analysis, null);
  const back = savedFromState(st);
  assert.ok(!("photoId" in back) && !("analysis" in back));
  // Bad saved values fall back to a blank state.
  const bad = stateFromSaved("local:5", { flag: "MAYBE" as never, rating: 9, label: "pink" as never });
  assert.equal(bad.flag, "NONE");
  assert.equal(bad.rating, 0);
  assert.equal(bad.label, "");
  assert.equal(stateFromSaved("local:6", null).recipe, null);
});

test("a fake 9 MB RAW: chunked scan finds the real full-size preview", async () => {
  const { default: sharp } = await import("sharp");
  const { scanFileForJpegs } = await import("../src/app/(dashboard)/editor/local-files");
  // Real JPEGs: a 160 px EXIF-style thumbnail and a 3000 x 2000 preview.
  const noisy = (w: number, h: number) => {
    const px = Buffer.alloc(w * h * 3);
    let x = 12345;
    for (let i = 0; i < px.length; i++) {
      x = (x * 1103515245 + 12345) >>> 0;
      px[i] = (i % 3 === 0 ? (i / 3) % w : x >>> 24) & 255;
    }
    return sharp(px, { raw: { width: w, height: h, channels: 3 } });
  };
  const thumb = new Uint8Array(await noisy(160, 120).jpeg({ quality: 70 }).toBuffer());
  const preview = new Uint8Array(await noisy(3000, 2000).jpeg({ quality: 90 }).toBuffer());
  const lossless = bytes([0xff, 0xd8], [0xff, 0xc3, 0, 11, 8, 0, 16, 0, 16, 1, 1, 0x11, 0], fill(5000, 0x55), [0xff, 0xd9]);
  // Pseudo random "sensor data" (it may contain stray FF D8 FF, like real files).
  const junk = (n: number, seed: number) => {
    const out = new Uint8Array(n);
    let x = seed;
    for (let i = 0; i < n; i++) {
      x = (x * 1664525 + 1013904223) >>> 0;
      out[i] = x >>> 24;
    }
    return out;
  };
  const header = Uint8Array.from(fakeTiff(true, 6, "2026:12:11 08:00:00"));
  // Place the preview across the 4 MB slice boundary the browser scanner uses.
  const lead = 4 * 1024 * 1024 - header.length - thumb.length - lossless.length - 1000;
  const file = bytes(header, thumb, lossless, junk(lead, 7), preview, junk(9 * 1024 * 1024 - lead - preview.length, 9));
  const spans = await scanFileForJpegs(new Blob([file]));
  assert.deepEqual(spans, findJpegSpans(file), "slices give the same spans as one pass");
  const previewStart = header.length + thumb.length + lossless.length + lead;
  let found: { width: number; height: number } | null = null;
  for (const c of jpegCandidates(spans).slice(0, 6)) {
    const info = jpegFrameInfo(file.subarray(c.start, Math.min(c.end, c.start + 256 * 1024)));
    if (info.decodable === false) continue;
    const meta = await sharp(Buffer.from(file.subarray(c.start, c.end))).metadata().catch(() => null);
    if (meta?.format === "jpeg" && meta.width && meta.height) {
      found = { width: meta.width, height: meta.height };
      assert.equal(c.start, previewStart);
      break;
    }
  }
  assert.deepEqual(found, { width: 3000, height: 2000 });
  assert.deepEqual(rawHeaderInfo(file.subarray(0, 256 * 1024)), { orientation: 6, capturedAt: "2026-12-11T08:00:00" });
  // The lossless sensor tile is recognised and skipped without decoding.
  const tile = spans.find((s) => s.start === header.length + thumb.length);
  assert.ok(tile);
  assert.equal(jpegFrameInfo(file.subarray(tile!.start, tile!.end)).decodable, false);
});
