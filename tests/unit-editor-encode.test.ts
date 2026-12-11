// Photo editor export checks: ICC profiles, colour conversion, JPEG ICC
// embedding, TIFF, PSD, PackBits and export file naming. No database needed.
// Run: node --import tsx --test tests/unit-editor-encode.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  COLOR_SPACES,
  EXPORT_NAME_PRESETS,
  convertFromSrgb,
  encodePsd,
  encodeTiff,
  exportFilename,
  iccProfile,
  jpegWithIcc,
  packBits,
  uniqueNames,
  type ColorSpace,
} from "../src/lib/editor/encode";
import { makeImage, type RGBAImage } from "../src/lib/editor/types";

const SPACES: ColorSpace[] = ["srgb", "display-p3", "adobe-rgb"];

const ascii = (b: Uint8Array, at: number, n: number) => String.fromCharCode(...Array.from(b.subarray(at, at + n)));
const be32 = (b: Uint8Array, at: number) => new DataView(b.buffer, b.byteOffset).getUint32(at, false);
const be16 = (b: Uint8Array, at: number) => new DataView(b.buffer, b.byteOffset).getUint16(at, false);
const s15 = (b: Uint8Array, at: number) => new DataView(b.buffer, b.byteOffset).getInt32(at, false) / 65536;

/** Read the tag table of an ICC profile. */
function iccTags(p: Uint8Array) {
  const count = be32(p, 128);
  const tags = new Map<string, { offset: number; size: number }>();
  for (let i = 0; i < count; i++) {
    const at = 132 + i * 12;
    tags.set(ascii(p, at, 4), { offset: be32(p, at + 4), size: be32(p, at + 8) });
  }
  return { count, tags };
}

/** A small image with varied colours so encoders see real data. */
function testImage(w = 7, h = 5): RGBAImage {
  const img = makeImage(w, h);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const p = (y * w + x) * 4;
      img.data[p] = (x * 37 + y * 11) & 255;
      img.data[p + 1] = (x * 5 + y * 53) & 255;
      img.data[p + 2] = (x * y * 29 + 7) & 255;
      img.data[p + 3] = 255;
    }
  return img;
}

function rgbOf(img: RGBAImage): Buffer {
  const out = Buffer.alloc(img.width * img.height * 3);
  for (let p = 0, q = 0; p < img.data.length; p += 4, q += 3) {
    out[q] = img.data[p];
    out[q + 1] = img.data[p + 1];
    out[q + 2] = img.data[p + 2];
  }
  return out;
}

function solid(r: number, g: number, b: number): RGBAImage {
  const img = makeImage(1, 1);
  img.data.set([r, g, b, 255]);
  return img;
}

/** Reference PackBits decoder (used to check the encoder and PSD data). */
function unpackBits(src: Uint8Array, expected: number): Uint8Array {
  const out = new Uint8Array(expected);
  let i = 0;
  let o = 0;
  while (i < src.length) {
    const n = src[i++];
    if (n < 128) {
      for (let k = 0; k <= n; k++) out[o++] = src[i++];
    } else if (n > 128) {
      const v = src[i++];
      for (let k = 0; k < 257 - n; k++) out[o++] = v;
    } else assert.fail("PackBits header 128 must not be written");
  }
  assert.equal(o, expected, "decoded length");
  assert.equal(i, src.length, "consumed all input");
  return out;
}

// ---------------------------------------------------------------------------
// ICC profiles
// ---------------------------------------------------------------------------

test("icc: colour space list has the three spaces with labels", () => {
  assert.deepEqual(
    COLOR_SPACES.map((c) => c.id),
    SPACES,
  );
  assert.equal(COLOR_SPACES[2].label, "Adobe RGB (1998) (print)");
});

for (const space of SPACES) {
  test(`icc: ${space} header and tag table are valid`, () => {
    const p = iccProfile(space);
    assert.equal(be32(p, 0), p.length, "size field matches length");
    assert.equal(p.length % 4, 0);
    assert.equal(ascii(p, 4, 4), "lcms");
    assert.equal(p[8], 0x02, "major version 2");
    assert.equal(p[9], 0x10, "minor version 1.0");
    assert.equal(ascii(p, 12, 4), "mntr");
    assert.equal(ascii(p, 16, 4), "RGB ");
    assert.equal(ascii(p, 20, 4), "XYZ ");
    assert.equal(ascii(p, 36, 4), "acsp");
    assert.equal(be32(p, 64), 0, "rendering intent perceptual");
    assert.ok(Math.abs(s15(p, 68) - 0.9642) < 1e-4);
    assert.ok(Math.abs(s15(p, 72) - 1.0) < 1e-4);
    assert.ok(Math.abs(s15(p, 76) - 0.8249) < 1e-4);

    const { count, tags } = iccTags(p);
    assert.equal(count, 9);
    for (const sig of ["desc", "cprt", "wtpt", "rXYZ", "gXYZ", "bXYZ", "rTRC", "gTRC", "bTRC"])
      assert.ok(tags.has(sig), `has ${sig}`);
    for (const [sig, t] of Array.from(tags)) {
      assert.equal(t.offset % 4, 0, `${sig} is 4-byte aligned`);
      assert.ok(t.offset >= 132 + count * 12 && t.offset + t.size <= p.length, `${sig} lies inside the profile`);
    }
    assert.equal(ascii(p, tags.get("desc")!.offset, 4), "desc");
    assert.equal(ascii(p, tags.get("cprt")!.offset, 4), "text");
    assert.equal(ascii(p, tags.get("rTRC")!.offset, 4), "curv");
    assert.equal(tags.get("rTRC")!.offset, tags.get("bTRC")!.offset, "TRCs share data");

    // The three primaries add up to the D50 white.
    const sum = [0, 0, 0];
    for (const sig of ["rXYZ", "gXYZ", "bXYZ"]) {
      const at = tags.get(sig)!.offset;
      assert.equal(ascii(p, at, 4), "XYZ ");
      for (let k = 0; k < 3; k++) sum[k] += s15(p, at + 8 + k * 4);
    }
    const white = [0.9642, 1.0, 0.8249];
    for (let k = 0; k < 3; k++) assert.ok(Math.abs(sum[k] - white[k]) < 0.002, `white ${k}: ${sum[k]}`);

    // The description names the profile.
    const desc = tags.get("desc")!.offset;
    const n = be32(p, desc + 8);
    const name = ascii(p, desc + 12, n - 1);
    assert.match(name, /^Pixora /);
  });
}

test("icc: the sRGB red primary matches the published D50 value", () => {
  const p = iccProfile("srgb");
  const at = iccTags(p).tags.get("rXYZ")!.offset;
  // Bradford-adapted sRGB red, as in common ICC profiles: 0.4361, 0.2225, 0.0139.
  assert.ok(Math.abs(s15(p, at + 8) - 0.4361) < 0.001);
  assert.ok(Math.abs(s15(p, at + 12) - 0.2225) < 0.001);
  assert.ok(Math.abs(s15(p, at + 16) - 0.0139) < 0.001);
});

test("icc: TRC shapes (sRGB table, Adobe RGB gamma 563/256)", () => {
  const srgb = iccProfile("display-p3");
  const t = iccTags(srgb).tags.get("gTRC")!;
  assert.equal(be32(srgb, t.offset + 8), 1024);
  assert.equal(be16(srgb, t.offset + 12), 0);
  assert.equal(be16(srgb, t.offset + 12 + 1023 * 2), 65535);
  const adobe = iccProfile("adobe-rgb");
  const a = iccTags(adobe).tags.get("rTRC")!;
  assert.equal(be32(adobe, a.offset + 8), 1);
  assert.equal(be16(adobe, a.offset + 12), 563);
});

// ---------------------------------------------------------------------------
// Colour conversion
// ---------------------------------------------------------------------------

test("convert: sRGB is an identity copy (new buffer)", () => {
  const img = testImage();
  const out = convertFromSrgb(img, "srgb");
  assert.notEqual(out.data, img.data);
  assert.deepEqual(Array.from(out.data), Array.from(img.data));
});

for (const space of ["display-p3", "adobe-rgb"] as ColorSpace[]) {
  test(`convert: ${space} keeps white, black and greys neutral`, () => {
    assert.deepEqual(Array.from(convertFromSrgb(solid(255, 255, 255), space).data), [255, 255, 255, 255]);
    assert.deepEqual(Array.from(convertFromSrgb(solid(0, 0, 0), space).data), [0, 0, 0, 255]);
    for (const v of [16, 64, 128, 200]) {
      const [r, g, b] = Array.from(convertFromSrgb(solid(v, v, v), space).data);
      assert.ok(Math.abs(r - g) <= 1 && Math.abs(g - b) <= 1, `grey ${v} -> ${r},${g},${b}`);
    }
    // Alpha is kept.
    const a = makeImage(1, 1);
    a.data.set([10, 20, 30, 77]);
    assert.equal(convertFromSrgb(a, space).data[3], 77);
  });
}

test("convert: pure sRGB red is a less saturated code value in P3", () => {
  const [r, g, b] = Array.from(convertFromSrgb(solid(255, 0, 0), "display-p3").data);
  assert.ok(r < 255 && r > 220, `red ${r}`);
  assert.ok(g > 0 && g < 80, `green ${g}`);
  assert.ok(b > 0 && b < 60, `blue ${b}`);
  // Known value: sRGB red in Display P3 is about (234, 51, 35).
  assert.ok(Math.abs(r - 234) <= 1 && Math.abs(g - 51) <= 1 && Math.abs(b - 35) <= 1, `${r},${g},${b}`);
});

test("convert: sRGB green fits inside Adobe RGB; sRGB red stays almost pure", () => {
  // sRGB green in Adobe RGB is about (144, 255, 60).
  const [r, g, b] = Array.from(convertFromSrgb(solid(0, 255, 0), "adobe-rgb").data);
  assert.ok(Math.abs(r - 144) <= 2 && g >= 254 && Math.abs(b - 60) <= 2, `${r},${g},${b}`);
  // sRGB red and Adobe RGB red share a primary.
  const red = convertFromSrgb(solid(255, 0, 0), "adobe-rgb").data;
  assert.ok(red[0] > 215 && red[1] === 0 && red[2] < 60, `${red[0]},${red[1]},${red[2]}`);
});

for (const space of ["display-p3", "adobe-rgb"] as ColorSpace[]) {
  test(`convert: ${space} pixels with our ${space} profile convert back to sRGB through lcms`, async () => {
    const sharp = (await import("sharp")).default;
    // Row 0: grey ramp. Row 1: red ramp. Row 2: mixed colours.
    const img = makeImage(256, 3);
    for (let x = 0; x < 256; x++) {
      img.data.set([x, x, x, 255], x * 4);
      img.data.set([x, 0, 0, 255], (256 + x) * 4);
      img.data.set([(x * 7) & 255, (x * 13) & 255, (x * 29) & 255, 255], (512 + x) * 4);
    }
    const tiff = encodeTiff(convertFromSrgb(img, space), { icc: iccProfile(space) });
    // Ask libvips/lcms to convert from the embedded profile back to sRGB.
    const back = await sharp(Buffer.from(tiff)).withIccProfile("srgb").raw().toBuffer();
    const rowMax = [0, 0, 0];
    let total = 0;
    for (let i = 0; i < 256 * 3; i++)
      for (let c = 0; c < 3; c++) {
        const d = Math.abs(back[i * 3 + c] - img.data[i * 4 + c]);
        rowMax[i >> 8] = Math.max(rowMax[i >> 8], d);
        total += d;
      }
    assert.ok(rowMax[0] <= 2 && rowMax[1] <= 2, `ramps max diff ${rowMax}`);
    // Mixed saturated colours lose a little in 8-bit quantisation, never much.
    assert.ok(rowMax[2] <= 12, `mixed max diff ${rowMax[2]}`);
    assert.ok(total / (256 * 9) < 0.5, `mean diff ${total / (256 * 9)}`);
  });
}

// ---------------------------------------------------------------------------
// JPEG
// ---------------------------------------------------------------------------

/** List APP segments of a JPEG up to SOS. */
function jpegSegments(j: Uint8Array) {
  const segs: { marker: number; start: number; len: number }[] = [];
  let pos = 2;
  while (pos < j.length) {
    const marker = j[pos + 1];
    if (marker === 0xda || marker === 0xd9) break;
    const len = be16(j, pos + 2);
    segs.push({ marker, start: pos, len });
    pos += 2 + len;
  }
  return segs;
}

function iccChunks(j: Uint8Array) {
  return jpegSegments(j)
    .filter((s) => s.marker === 0xe2 && ascii(j, s.start + 4, 12) === "ICC_PROFILE\0")
    .map((s) => ({ seq: j[s.start + 16], count: j[s.start + 17], data: j.subarray(s.start + 18, s.start + 2 + s.len) }));
}

test("jpeg: rejects a file without SOI", () => {
  assert.throws(() => jpegWithIcc(new Uint8Array([0x89, 0x50, 0x4e, 0x47]), new Uint8Array(10)));
});

test("jpeg: embeds an ICC profile right after SOI and sharp reads it", async () => {
  const sharp = (await import("sharp")).default;
  const img = testImage(32, 24);
  const jpeg = new Uint8Array(await sharp(Buffer.from(rgbOf(img)), { raw: { width: 32, height: 24, channels: 3 } }).jpeg().toBuffer());
  const icc = iccProfile("adobe-rgb");
  const out = jpegWithIcc(jpeg, icc);
  assert.equal(out[0], 0xff);
  assert.equal(out[1], 0xd8);
  const segs = jpegSegments(out);
  // After any leading APP0/APP1 comes our APP2.
  const firstNonApp01 = segs.find((s) => s.marker !== 0xe0 && s.marker !== 0xe1)!;
  assert.equal(firstNonApp01.marker, 0xe2);
  assert.equal(ascii(out, firstNonApp01.start + 4, 11), "ICC_PROFILE");
  const meta = await sharp(Buffer.from(out)).metadata();
  assert.ok(meta.icc, "sharp sees the ICC profile");
  assert.deepEqual(new Uint8Array(meta.icc!), icc);
  // The image still decodes.
  const { info } = await sharp(Buffer.from(out)).raw().toBuffer({ resolveWithObject: true });
  assert.equal(info.width, 32);
});

test("jpeg: with no APP0/APP1 the ICC segment goes straight after SOI", async () => {
  const sharp = (await import("sharp")).default;
  const jpeg = new Uint8Array(await sharp({ create: { width: 4, height: 4, channels: 3, background: "#808080" } }).jpeg().toBuffer());
  // Strip any APP0/APP1 by hand.
  const segs = jpegSegments(jpeg);
  const parts: Uint8Array[] = [jpeg.subarray(0, 2)];
  let sosAt = 2;
  for (const s of segs) {
    sosAt = s.start + 2 + s.len;
    if (s.marker !== 0xe0 && s.marker !== 0xe1) parts.push(jpeg.subarray(s.start, s.start + 2 + s.len));
  }
  parts.push(jpeg.subarray(sosAt));
  const bare = new Uint8Array(Buffer.concat(parts));
  const out = jpegWithIcc(bare, iccProfile("srgb"));
  assert.deepEqual([out[0], out[1], out[2], out[3]], [0xff, 0xd8, 0xff, 0xe2]);
  assert.equal(ascii(out, 6, 11), "ICC_PROFILE");
});

test("jpeg: large profiles are chunked and old ICC segments are replaced", async () => {
  const sharp = (await import("sharp")).default;
  // A JPEG that already carries sharp's own sRGB profile.
  const jpeg = new Uint8Array(
    await sharp({ create: { width: 8, height: 8, channels: 3, background: "#336699" } }).withIccProfile("srgb").jpeg().toBuffer(),
  );
  assert.ok(iccChunks(jpeg).length >= 1, "input has an ICC profile");

  const fake = new Uint8Array(150000);
  for (let i = 0; i < fake.length; i++) fake[i] = (i * 7 + (i >> 8)) & 255;
  const out = jpegWithIcc(jpeg, fake);
  const chunks = iccChunks(out);
  assert.equal(chunks.length, 3);
  chunks.forEach((c, i) => {
    assert.equal(c.seq, i + 1);
    assert.equal(c.count, 3);
  });
  assert.equal(chunks[0].data.length, 65519);
  const joined = new Uint8Array(Buffer.concat(chunks.map((c) => c.data)));
  assert.deepEqual(joined, fake);

  // Embedding again replaces rather than adds.
  const twice = jpegWithIcc(out, iccProfile("srgb"));
  assert.equal(iccChunks(twice).length, 1);
  assert.deepEqual(iccChunks(twice)[0].data, iccProfile("srgb").subarray(0, iccChunks(twice)[0].data.length));
  // The image data after SOS is untouched.
  const tailIn = jpeg.subarray(jpeg.indexOf(0xda, jpegSegments(jpeg).at(-1)!.start) - 1);
  const tailOut = twice.subarray(twice.length - tailIn.length);
  assert.deepEqual(tailOut, tailIn);
});

// ---------------------------------------------------------------------------
// TIFF
// ---------------------------------------------------------------------------

test("tiff: header, sorted tags and pixels decode with sharp", async () => {
  const sharp = (await import("sharp")).default;
  const img = testImage(7, 5);
  const tiff = encodeTiff(img, { dpi: 240, software: "Pixora test" });
  assert.equal(ascii(tiff, 0, 4), "II*\0");
  const dv = new DataView(tiff.buffer, tiff.byteOffset);
  const ifd = dv.getUint32(4, true);
  const n = dv.getUint16(ifd, true);
  const tags: number[] = [];
  for (let i = 0; i < n; i++) tags.push(dv.getUint16(ifd + 2 + i * 12, true));
  assert.deepEqual(tags, [...tags].sort((a, b) => a - b), "tags ascending");
  assert.ok(!tags.includes(34675), "no ICC tag when none given");

  const { data, info } = await sharp(Buffer.from(tiff)).raw().toBuffer({ resolveWithObject: true });
  assert.equal(info.width, 7);
  assert.equal(info.height, 5);
  assert.equal(info.channels, 3);
  assert.ok(data.equals(rgbOf(img)), "pixels match");
  const meta = await sharp(Buffer.from(tiff)).metadata();
  assert.equal(meta.density, 240);
  assert.equal(meta.icc, undefined);
});

test("tiff: many strips decode exactly", async () => {
  const sharp = (await import("sharp")).default;
  const img = testImage(300, 250); // 900 bytes a row -> four 64 KB strips
  const tiff = encodeTiff(img);
  const data = await sharp(Buffer.from(tiff)).raw().toBuffer();
  // Compare with equals() so a mismatch does not build a giant diff.
  assert.ok(data.equals(rgbOf(img)), "pixels match");
  assert.equal((await sharp(Buffer.from(tiff)).metadata()).density, 300);
});

test("tiff: ICC profile is embedded byte for byte", async () => {
  const sharp = (await import("sharp")).default;
  const icc = iccProfile("display-p3");
  const tiff = encodeTiff(testImage(7, 5), { icc });
  const meta = await sharp(Buffer.from(tiff)).metadata();
  assert.ok(meta.icc, "sharp sees the ICC profile");
  assert.ok(Buffer.from(icc).equals(meta.icc!), "same profile bytes");
});

// ---------------------------------------------------------------------------
// PackBits and PSD
// ---------------------------------------------------------------------------

test("packbits: round-trips random and run-heavy rows", () => {
  let seed = 12345;
  const rnd = () => ((seed = (seed * 1103515245 + 12345) >>> 0) >>> 16) & 0xffff;
  for (let t = 0; t < 300; t++) {
    const len = rnd() % 700;
    const row = new Uint8Array(len);
    const mode = t % 3;
    for (let i = 0; i < len; i++) {
      if (mode === 0) row[i] = rnd() & 255; // noise
      else if (mode === 1) row[i] = (rnd() % 4) * 60; // few values, short runs
      else row[i] = i > 0 && rnd() % 10 ? row[i - 1] : rnd() & 255; // long runs
    }
    const packed = packBits(row);
    assert.ok(packed.length <= len + Math.ceil(len / 128), "worst-case size");
    assert.deepEqual(unpackBits(packed, len), row);
  }
  // Edge cases: empty, one byte, 128 and 129 equal bytes, 300 literals.
  assert.equal(packBits(new Uint8Array(0)).length, 0);
  assert.deepEqual(Array.from(packBits(new Uint8Array([9]))), [0, 9]);
  assert.deepEqual(Array.from(packBits(new Uint8Array(128).fill(5))), [129, 5]);
  assert.deepEqual(Array.from(packBits(new Uint8Array(129).fill(5))), [129, 5, 0, 5]);
  const lit = Uint8Array.from({ length: 300 }, (_, i) => i & 255);
  assert.deepEqual(unpackBits(packBits(lit), 300), lit);
});

test("psd: header, ICC resource and PackBits pixels", async () => {
  const sharp = (await import("sharp")).default;
  const img = testImage(7, 5);
  const icc = iccProfile("adobe-rgb");
  const psd = encodePsd(img, { icc });
  assert.equal(ascii(psd, 0, 4), "8BPS");
  assert.equal(be16(psd, 4), 1, "version");
  assert.equal(be16(psd, 12), 3, "channels");
  assert.equal(be32(psd, 14), 5, "height");
  assert.equal(be32(psd, 18), 7, "width");
  assert.equal(be16(psd, 22), 8, "depth");
  assert.equal(be16(psd, 24), 3, "RGB mode");
  assert.equal(be32(psd, 26), 0, "no colour mode data");

  // Image resources: one 8BIM block with ID 1039 holding the profile.
  let pos = 30;
  const resLen = be32(psd, pos);
  pos += 4;
  assert.equal(ascii(psd, pos, 4), "8BIM");
  assert.equal(be16(psd, pos + 4), 1039);
  assert.equal(psd[pos + 6], 0, "empty name");
  const size = be32(psd, pos + 8);
  assert.equal(size, icc.length);
  assert.deepEqual(psd.subarray(pos + 12, pos + 12 + size), icc);
  pos += resLen;
  assert.equal(resLen % 2, 0);

  // Empty layer and mask section, then the image data.
  assert.equal(be32(psd, pos), 0);
  pos += 4;
  assert.equal(be16(psd, pos), 1, "PackBits compression");
  pos += 2;
  const counts: number[] = [];
  for (let i = 0; i < 3 * 5; i++) counts.push(be16(psd, pos + i * 2));
  pos += 3 * 5 * 2;
  const planes: Uint8Array[] = [];
  for (let c = 0; c < 3; c++) {
    const plane = new Uint8Array(7 * 5);
    for (let y = 0; y < 5; y++) {
      const n = counts[c * 5 + y];
      plane.set(unpackBits(psd.subarray(pos, pos + n), 7), y * 7);
      pos += n;
    }
    planes.push(plane);
  }
  assert.equal(pos, psd.length, "no trailing bytes");
  for (let i = 0; i < 35; i++)
    for (let c = 0; c < 3; c++) assert.equal(planes[c][i], img.data[i * 4 + c]);

  // If this build of sharp reads PSD, check it too.
  const fmt = (sharp.format as unknown as Record<string, { input?: { buffer?: boolean } }>).psd;
  if (fmt?.input?.buffer) {
    const data = await sharp(Buffer.from(psd)).removeAlpha().raw().toBuffer();
    assert.deepEqual(data, rgbOf(img));
  }
});

test("psd: without ICC the resources section is empty", () => {
  const psd = encodePsd(testImage(3, 2));
  assert.equal(be32(psd, 30), 0);
  assert.equal(be32(psd, 34), 0, "layer and mask section length 0");
});

// ---------------------------------------------------------------------------
// File naming
// ---------------------------------------------------------------------------

test("names: tokens are filled in", () => {
  const date = new Date(2026, 2, 7, 12);
  const ctx = { original: "IMG_0042.CR3", seq: 7, date, project: "Smith Wedding", ext: "jpg" };
  assert.equal(exportFilename("{original}", ctx), "IMG_0042.jpg");
  assert.equal(exportFilename("{project}-{seq}", ctx), "Smith-Wedding-007.jpg");
  assert.equal(exportFilename("{date}-{seq4}", ctx), "2026-03-07-0007.jpg");
  assert.equal(exportFilename("{original}-{seq}", { ...ctx, ext: ".TIFF" }), "IMG_0042-007.tiff");
  assert.equal(exportFilename("{original}", { ...ctx, original: "folder/sub\\beach.day.png" }), "beach.day.jpg");
  assert.equal(EXPORT_NAME_PRESETS.length, 4);
  for (const p of EXPORT_NAME_PRESETS) assert.ok(exportFilename(p.template, ctx).endsWith(".jpg"));
});

test("names: today's date is used when none is given", () => {
  const d = new Date();
  const want = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  assert.equal(exportFilename("{date}", { original: "a.jpg", seq: 1, ext: "jpg" }), `${want}.jpg`);
});

test("names: sanitising, fallback and length limit", () => {
  const ctx = { original: "a.jpg", seq: 3, ext: "jpg" };
  assert.equal(exportFilename("José & María: <final>?", ctx), "Jose-Maria-final.jpg");
  assert.equal(exportFilename("  lots   of   space  ", ctx), "lots-of-space.jpg");
  assert.equal(exportFilename("../../etc/passwd", ctx), "etcpasswd.jpg");
  assert.equal(exportFilename("{project}", ctx), "photo-003.jpg");
  assert.equal(exportFilename("???", ctx), "photo-003.jpg");
  assert.equal(exportFilename("{project}-{seq}", ctx), "003.jpg");
  assert.equal(exportFilename("{unknown}{seq}", ctx), "003.jpg");
  const long = exportFilename("x".repeat(500), ctx);
  assert.equal(long, "x".repeat(120) + ".jpg");
});

test("names: uniqueNames adds -2, -3 case-insensitively", () => {
  assert.deepEqual(uniqueNames(["a.jpg", "b.jpg", "A.JPG", "a.jpg"]), ["a.jpg", "b.jpg", "A-2.JPG", "a-3.jpg"]);
  assert.deepEqual(uniqueNames(["a.jpg", "a.jpg", "a-2.jpg"]), ["a.jpg", "a-3.jpg", "a-2.jpg"]);
  assert.deepEqual(uniqueNames(["noext", "noext"]), ["noext", "noext-2"]);
  assert.deepEqual(uniqueNames([]), []);
  const many = uniqueNames(new Array(5).fill("x.png"));
  assert.equal(new Set(many.map((n) => n.toLowerCase())).size, 5);
});
