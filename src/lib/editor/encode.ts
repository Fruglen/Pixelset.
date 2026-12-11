// Pixora Photo Editor: export encoders and colour-space helpers.
//
// Pure TypeScript, no DOM, no Node-only APIs and no dependencies, so the
// same code runs in the browser (local export) and in Node (server export
// and unit tests). Everything works on Uint8Array / DataView.
//
// What lives here:
//   - ICC v2 display profiles for sRGB, Display P3 and Adobe RGB (1998),
//     built in code from each space's published primaries.
//   - convertFromSrgb: re-encode sRGB pixels into one of those spaces.
//   - jpegWithIcc: embed an ICC profile into an existing JPEG file.
//   - encodeTiff: baseline uncompressed 8-bit RGB TIFF.
//   - encodePsd: flattened Photoshop PSD with PackBits compression.
//   - exportFilename / uniqueNames: file naming for batch export.

import type { RGBAImage } from "./types";

// ---------------------------------------------------------------------------
// Colour spaces
// ---------------------------------------------------------------------------

export type ColorSpace = "srgb" | "display-p3" | "adobe-rgb";

export const COLOR_SPACES: { id: ColorSpace; label: string }[] = [
  { id: "srgb", label: "sRGB (web and most screens)" },
  { id: "display-p3", label: "Display P3 (wide colour screens)" },
  { id: "adobe-rgb", label: "Adobe RGB (1998) (print)" },
];

type Vec3 = [number, number, number];
type Mat3 = [Vec3, Vec3, Vec3]; // row-major

/** Chromaticity (xy) of the red, green and blue primaries of each space. */
const PRIMARIES: Record<ColorSpace, { r: [number, number]; g: [number, number]; b: [number, number] }> = {
  srgb: { r: [0.64, 0.33], g: [0.3, 0.6], b: [0.15, 0.06] },
  "display-p3": { r: [0.68, 0.32], g: [0.265, 0.69], b: [0.15, 0.06] },
  "adobe-rgb": { r: [0.64, 0.33], g: [0.21, 0.71], b: [0.15, 0.06] },
};

/** All three spaces use the D65 white point (xy). */
const D65_XY: [number, number] = [0.3127, 0.329];

/** The ICC profile connection space white (D50), as the ICC spec rounds it. */
const PCS_D50: Vec3 = [0.9642, 1.0, 0.8249];

/** Adobe RGB (1998) transfer curve: a pure power law, 563/256 ≈ 2.19921875. */
const ADOBE_GAMMA_U8F8 = 563;
const ADOBE_GAMMA = ADOBE_GAMMA_U8F8 / 256;

const PROFILE_NAMES: Record<ColorSpace, string> = {
  srgb: "Pixora sRGB",
  "display-p3": "Pixora Display P3",
  "adobe-rgb": "Pixora Adobe RGB (1998) compatible",
};

// Small 3x3 matrix helpers ---------------------------------------------------

function mul(a: Mat3, b: Mat3): Mat3 {
  const out = [
    [0, 0, 0],
    [0, 0, 0],
    [0, 0, 0],
  ] as Mat3;
  for (let i = 0; i < 3; i++)
    for (let j = 0; j < 3; j++) out[i][j] = a[i][0] * b[0][j] + a[i][1] * b[1][j] + a[i][2] * b[2][j];
  return out;
}

function mulVec(m: Mat3, v: Vec3): Vec3 {
  return [
    m[0][0] * v[0] + m[0][1] * v[1] + m[0][2] * v[2],
    m[1][0] * v[0] + m[1][1] * v[1] + m[1][2] * v[2],
    m[2][0] * v[0] + m[2][1] * v[1] + m[2][2] * v[2],
  ];
}

function inverse(m: Mat3): Mat3 {
  const [a, b, c] = m[0];
  const [d, e, f] = m[1];
  const [g, h, i] = m[2];
  const A = e * i - f * h;
  const B = -(d * i - f * g);
  const C = d * h - e * g;
  const det = a * A + b * B + c * C;
  if (Math.abs(det) < 1e-12) throw new Error("Matrix is not invertible");
  const k = 1 / det;
  return [
    [A * k, -(b * i - c * h) * k, (b * f - c * e) * k],
    [B * k, (a * i - c * g) * k, -(a * f - c * d) * k],
    [C * k, -(a * h - b * g) * k, (a * e - b * d) * k],
  ];
}

function diag(v: Vec3): Mat3 {
  return [
    [v[0], 0, 0],
    [0, v[1], 0],
    [0, 0, v[2]],
  ];
}

/** xy chromaticity to XYZ with Y = 1. */
function xyToXYZ([x, y]: [number, number]): Vec3 {
  return [x / y, 1, (1 - x - y) / y];
}

/**
 * The matrix that turns linear RGB of a space into XYZ under its own white
 * (D65). Columns are the primaries scaled so that RGB (1,1,1) lands on white.
 */
function rgbToXyzD65(space: ColorSpace): Mat3 {
  const p = PRIMARIES[space];
  const R = xyToXYZ(p.r);
  const G = xyToXYZ(p.g);
  const B = xyToXYZ(p.b);
  const P: Mat3 = [
    [R[0], G[0], B[0]],
    [R[1], G[1], B[1]],
    [R[2], G[2], B[2]],
  ];
  const S = mulVec(inverse(P), xyToXYZ(D65_XY));
  return mul(P, diag(S));
}

/** Bradford cone response matrix (Lam 1985), used for white point adaptation. */
const BRADFORD: Mat3 = [
  [0.8951, 0.2664, -0.1614],
  [-0.7502, 1.7135, 0.0367],
  [0.0389, -0.0685, 1.0296],
];

/** Bradford chromatic adaptation from one white (XYZ) to another. */
function bradfordAdapt(fromWhite: Vec3, toWhite: Vec3): Mat3 {
  const src = mulVec(BRADFORD, fromWhite);
  const dst = mulVec(BRADFORD, toWhite);
  const scale = diag([dst[0] / src[0], dst[1] / src[1], dst[2] / src[2]]);
  return mul(inverse(BRADFORD), mul(scale, BRADFORD));
}

/**
 * The matrix from linear RGB to the D50 profile connection space. Its three
 * columns are the rXYZ, gXYZ and bXYZ tags of the ICC profile, and because we
 * adapt to the exact PCS white the columns add up to that white.
 */
function rgbToXyzD50(space: ColorSpace): Mat3 {
  return mul(bradfordAdapt(xyToXYZ(D65_XY), PCS_D50), rgbToXyzD65(space));
}

// Transfer curves ------------------------------------------------------------

/** sRGB (and Display P3) encoded 0..1 to linear 0..1. */
function srgbToLinear(v: number): number {
  return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
}

/** Linear 0..1 to sRGB (and Display P3) encoded 0..1. */
function linearToSrgb(v: number): number {
  return v <= 0.0031308 ? v * 12.92 : 1.055 * Math.pow(v, 1 / 2.4) - 0.055;
}

function encodeCurve(space: ColorSpace): (v: number) => number {
  return space === "adobe-rgb" ? (v) => Math.pow(v, 1 / ADOBE_GAMMA) : linearToSrgb;
}

// ---------------------------------------------------------------------------
// Big-endian / little-endian byte writer
// ---------------------------------------------------------------------------

/** A growable byte buffer with typed writes in a fixed byte order. */
class ByteWriter {
  private buf: Uint8Array;
  private view: DataView;
  length = 0;

  constructor(
    private littleEndian: boolean,
    initial = 1024,
  ) {
    this.buf = new Uint8Array(initial);
    this.view = new DataView(this.buf.buffer);
  }

  private ensure(extra: number) {
    const need = this.length + extra;
    if (need <= this.buf.length) return;
    let size = this.buf.length * 2;
    while (size < need) size *= 2;
    const next = new Uint8Array(size);
    next.set(this.buf.subarray(0, this.length));
    this.buf = next;
    this.view = new DataView(next.buffer);
  }

  u8(v: number) {
    this.ensure(1);
    this.buf[this.length++] = v & 0xff;
  }
  u16(v: number) {
    this.ensure(2);
    this.view.setUint16(this.length, v, this.littleEndian);
    this.length += 2;
  }
  u32(v: number) {
    this.ensure(4);
    this.view.setUint32(this.length, v >>> 0, this.littleEndian);
    this.length += 4;
  }
  i32(v: number) {
    this.ensure(4);
    this.view.setInt32(this.length, v, this.littleEndian);
    this.length += 4;
  }
  ascii(s: string) {
    for (let i = 0; i < s.length; i++) this.u8(s.charCodeAt(i) & 0x7f);
  }
  bytes(b: Uint8Array) {
    this.ensure(b.length);
    this.buf.set(b, this.length);
    this.length += b.length;
  }
  zeros(n: number) {
    this.ensure(n);
    this.buf.fill(0, this.length, this.length + n);
    this.length += n;
  }
  /** Pad with zeros until the length is a multiple of `n`. */
  align(n: number) {
    while (this.length % n) this.u8(0);
  }
  /** Overwrite a u32 at an earlier position. */
  setU32(pos: number, v: number) {
    this.view.setUint32(pos, v >>> 0, this.littleEndian);
  }
  toBytes(): Uint8Array {
    return this.buf.slice(0, this.length);
  }
}

// ---------------------------------------------------------------------------
// ICC v2 display profile
// ---------------------------------------------------------------------------

/** s15Fixed16Number: signed 16.16 fixed point. */
const s15f16 = (v: number) => Math.round(v * 65536);

function iccXYZ(xyz: Vec3): Uint8Array {
  const w = new ByteWriter(false, 20);
  w.ascii("XYZ ");
  w.u32(0);
  for (const v of xyz) w.i32(s15f16(v));
  return w.toBytes();
}

/** textDescriptionType (ICC v2 'desc'): ASCII, empty Unicode, empty ScriptCode. */
function iccDesc(text: string): Uint8Array {
  const w = new ByteWriter(false, 128);
  w.ascii("desc");
  w.u32(0);
  w.u32(text.length + 1); // ASCII count includes the terminating zero
  w.ascii(text);
  w.u8(0);
  w.u32(0); // Unicode language code
  w.u32(0); // Unicode character count
  w.u16(0); // ScriptCode code
  w.u8(0); // ScriptCode count
  w.zeros(67); // Macintosh description, unused
  return w.toBytes();
}

/** textType ('text'): a null-terminated ASCII string. */
function iccText(text: string): Uint8Array {
  const w = new ByteWriter(false, 64);
  w.ascii("text");
  w.u32(0);
  w.ascii(text);
  w.u8(0);
  return w.toBytes();
}

/** curveType ('curv'): either one u8Fixed8 gamma value or a sampled table. */
function iccCurve(space: ColorSpace): Uint8Array {
  const w = new ByteWriter(false, 2100);
  w.ascii("curv");
  w.u32(0);
  if (space === "adobe-rgb") {
    w.u32(1);
    w.u16(ADOBE_GAMMA_U8F8);
  } else {
    // sRGB and Display P3 share the sRGB piecewise curve, sampled 1024 times.
    const n = 1024;
    w.u32(n);
    for (let i = 0; i < n; i++) w.u16(Math.round(srgbToLinear(i / (n - 1)) * 65535));
  }
  return w.toBytes();
}

/**
 * Build a valid ICC v2.1 RGB display profile (matrix + TRC) for a space.
 * The result can be embedded in JPEG, TIFF, PSD and PNG files.
 */
export function iccProfile(space: ColorSpace): Uint8Array {
  const m = rgbToXyzD50(space);
  const column = (j: number): Vec3 => [m[0][j], m[1][j], m[2][j]];
  const curve = iccCurve(space);

  // Tag data blocks, each written once. The three TRC tags share one block.
  const blocks: { sigs: string[]; data: Uint8Array }[] = [
    { sigs: ["desc"], data: iccDesc(PROFILE_NAMES[space]) },
    { sigs: ["cprt"], data: iccText("No copyright, use freely") },
    { sigs: ["wtpt"], data: iccXYZ(PCS_D50) },
    { sigs: ["rXYZ"], data: iccXYZ(column(0)) },
    { sigs: ["gXYZ"], data: iccXYZ(column(1)) },
    { sigs: ["bXYZ"], data: iccXYZ(column(2)) },
    { sigs: ["rTRC", "gTRC", "bTRC"], data: curve },
  ];
  const tagCount = blocks.reduce((n, b) => n + b.sigs.length, 0);

  // Work out where each block's data goes: after the header and tag table,
  // each one starting on a 4-byte boundary.
  let offset = 128 + 4 + tagCount * 12;
  const placed = blocks.map((b) => {
    const at = offset;
    offset += b.data.length;
    offset += (4 - (offset % 4)) % 4;
    return { ...b, at };
  });
  const totalSize = offset;

  const w = new ByteWriter(false, totalSize);

  // 128-byte header.
  const now = new Date();
  w.u32(totalSize); // 0: profile size
  w.ascii("lcms"); // 4: preferred CMM
  w.u32(0x02100000); // 8: version 2.1.0
  w.ascii("mntr"); // 12: device class: display
  w.ascii("RGB "); // 16: colour space
  w.ascii("XYZ "); // 20: profile connection space
  w.u16(now.getUTCFullYear()); // 24: creation date and time (UTC)
  w.u16(now.getUTCMonth() + 1);
  w.u16(now.getUTCDate());
  w.u16(now.getUTCHours());
  w.u16(now.getUTCMinutes());
  w.u16(now.getUTCSeconds());
  w.ascii("acsp"); // 36: file signature
  w.u32(0); // 40: primary platform (none)
  w.u32(0); // 44: flags
  w.u32(0); // 48: device manufacturer
  w.u32(0); // 52: device model
  w.zeros(8); // 56: device attributes
  w.u32(0); // 64: rendering intent: perceptual
  for (const v of PCS_D50) w.i32(s15f16(v)); // 68: PCS illuminant (D50)
  w.ascii("lcms"); // 80: profile creator
  w.zeros(16); // 84: profile ID (unused in v2)
  w.zeros(28); // 100: reserved

  // Tag table.
  w.u32(tagCount);
  for (const b of placed)
    for (const sig of b.sigs) {
      w.ascii(sig);
      w.u32(b.at);
      w.u32(b.data.length);
    }

  // Tag data, 4-byte aligned.
  for (const b of placed) {
    w.bytes(b.data);
    w.align(4);
  }
  return w.toBytes();
}

// ---------------------------------------------------------------------------
// Pixel conversion between colour spaces
// ---------------------------------------------------------------------------

/** 256-entry table: sRGB byte to linear light 0..1. */
let decodeLut: Float32Array | null = null;
function srgbDecodeLut(): Float32Array {
  if (!decodeLut) {
    decodeLut = new Float32Array(256);
    for (let i = 0; i < 256; i++) decodeLut[i] = srgbToLinear(i / 255);
  }
  return decodeLut;
}

/** 4096-entry (+1 guard) tables: linear light to encoded 0..255, per target curve. */
const ENCODE_SIZE = 4096;
const encodeLuts = new Map<ColorSpace, Float32Array>();
function targetEncodeLut(space: ColorSpace): Float32Array {
  let lut = encodeLuts.get(space);
  if (!lut) {
    const f = encodeCurve(space);
    lut = new Float32Array(ENCODE_SIZE + 1);
    for (let i = 0; i < ENCODE_SIZE; i++) lut[i] = f(i / (ENCODE_SIZE - 1)) * 255;
    lut[ENCODE_SIZE] = lut[ENCODE_SIZE - 1]; // guard so interpolation can read i + 1
    encodeLuts.set(space, lut);
  }
  return lut;
}

/**
 * Return a new image whose pixels show the same colours as the sRGB input,
 * encoded in the target space. sRGB is a straight copy. Colours outside the
 * target gamut are clipped. Alpha is copied unchanged.
 */
export function convertFromSrgb(img: RGBAImage, to: ColorSpace): RGBAImage {
  const out: RGBAImage = { width: img.width, height: img.height, data: new Uint8ClampedArray(img.data) };
  if (to === "srgb") return out;

  // sRGB linear -> XYZ (D65) -> target linear. Both spaces share the D65
  // white, so no chromatic adaptation is needed here.
  const m = mul(inverse(rgbToXyzD65(to)), rgbToXyzD65("srgb"));
  const [m00, m01, m02] = m[0];
  const [m10, m11, m12] = m[1];
  const [m20, m21, m22] = m[2];
  const dec = srgbDecodeLut();
  const enc = targetEncodeLut(to);
  const scale = ENCODE_SIZE - 1;

  // Linear value to encoded byte: clip, then interpolate between LUT entries
  // so dark tones keep their precision.
  const encode = (v: number) => {
    if (v <= 0) return 0;
    if (v >= 1) return 255;
    const f = v * scale;
    const i = f | 0;
    return enc[i] + (enc[i + 1] - enc[i]) * (f - i); // Uint8ClampedArray rounds
  };

  const src = img.data;
  const dst = out.data;
  for (let p = 0; p < src.length; p += 4) {
    const r = dec[src[p]];
    const g = dec[src[p + 1]];
    const b = dec[src[p + 2]];
    dst[p] = encode(m00 * r + m01 * g + m02 * b);
    dst[p + 1] = encode(m10 * r + m11 * g + m12 * b);
    dst[p + 2] = encode(m20 * r + m21 * g + m22 * b);
  }
  return out;
}

// ---------------------------------------------------------------------------
// JPEG: embed an ICC profile as APP2 segments
// ---------------------------------------------------------------------------

const ICC_MARKER_ID = "ICC_PROFILE\0";
/** Bytes of profile per APP2 segment: 65535 - 2 (length) - 12 (id) - 2 (seq/count). */
const ICC_CHUNK = 65519;

function isIccApp2(jpeg: Uint8Array, segStart: number, segEnd: number): boolean {
  if (jpeg[segStart + 1] !== 0xe2) return false;
  if (segEnd - segStart < 4 + ICC_MARKER_ID.length) return false;
  for (let i = 0; i < ICC_MARKER_ID.length; i++)
    if (jpeg[segStart + 4 + i] !== ICC_MARKER_ID.charCodeAt(i)) return false;
  return true;
}

/**
 * Return a copy of a JPEG file with the given ICC profile embedded. Any ICC
 * profile already in the file is removed first. The new APP2 segments go
 * after the leading APP0 (JFIF) / APP1 (Exif) segments, or straight after SOI.
 */
export function jpegWithIcc(jpeg: Uint8Array, icc: Uint8Array): Uint8Array {
  if (jpeg.length < 4 || jpeg[0] !== 0xff || jpeg[1] !== 0xd8) throw new Error("Not a JPEG file (missing SOI marker)");
  const chunks = Math.ceil(icc.length / ICC_CHUNK) || 1;
  if (chunks > 255) throw new Error("ICC profile is too large to embed in a JPEG");

  // Walk the marker segments up to the start of scan (SOS) and note where each is.
  const segments: { start: number; end: number; marker: number }[] = [];
  let pos = 2;
  let scanStart = jpeg.length;
  while (pos < jpeg.length) {
    if (jpeg[pos] !== 0xff) throw new Error("Corrupt JPEG: expected a marker");
    // Skip fill bytes (a run of 0xFF before the marker code).
    let p = pos;
    while (p + 1 < jpeg.length && jpeg[p + 1] === 0xff) p++;
    const marker = jpeg[p + 1];
    if (marker === 0xda || marker === 0xd9) {
      scanStart = p; // start of scan (or end of image): copy the rest unchanged
      break;
    }
    // Standalone markers (RSTn, TEM) carry no length.
    if ((marker >= 0xd0 && marker <= 0xd7) || marker === 0x01) {
      segments.push({ start: p, end: p + 2, marker });
      pos = p + 2;
      continue;
    }
    if (p + 3 >= jpeg.length) throw new Error("Corrupt JPEG: truncated segment");
    const len = (jpeg[p + 2] << 8) | jpeg[p + 3];
    const end = p + 2 + len;
    if (len < 2 || end > jpeg.length) throw new Error("Corrupt JPEG: bad segment length");
    segments.push({ start: p, end, marker });
    pos = end;
  }

  // Keep every segment except existing ICC APP2 ones.
  const kept = segments.filter((s) => !isIccApp2(jpeg, s.start, s.end));
  // The new ICC segments go after the run of APP0/APP1 at the front.
  let insertAt = 0;
  while (insertAt < kept.length && (kept[insertAt].marker === 0xe0 || kept[insertAt].marker === 0xe1)) insertAt++;

  const w = new ByteWriter(false, jpeg.length + icc.length + chunks * 18 + 16);
  w.u8(0xff);
  w.u8(0xd8);
  const writeSeg = (s: { start: number; end: number }) => w.bytes(jpeg.subarray(s.start, s.end));
  kept.slice(0, insertAt).forEach(writeSeg);
  for (let i = 0; i < chunks; i++) {
    const part = icc.subarray(i * ICC_CHUNK, Math.min(icc.length, (i + 1) * ICC_CHUNK));
    w.u8(0xff);
    w.u8(0xe2);
    w.u16(2 + ICC_MARKER_ID.length + 2 + part.length);
    w.ascii(ICC_MARKER_ID);
    w.u8(i + 1); // sequence number, 1-based
    w.u8(chunks); // total number of chunks
    w.bytes(part);
  }
  kept.slice(insertAt).forEach(writeSeg);
  w.bytes(jpeg.subarray(scanStart));
  return w.toBytes();
}

// ---------------------------------------------------------------------------
// TIFF
// ---------------------------------------------------------------------------

// TIFF field types.
const T_ASCII = 2;
const T_SHORT = 3;
const T_LONG = 4;
const T_RATIONAL = 5;
const T_UNDEFINED = 7;

interface TiffEntry {
  tag: number;
  type: number;
  count: number;
  /** The value bytes, little-endian, before placement. */
  data: Uint8Array;
}

function leShorts(values: number[]): Uint8Array {
  const b = new Uint8Array(values.length * 2);
  const v = new DataView(b.buffer);
  values.forEach((x, i) => v.setUint16(i * 2, x, true));
  return b;
}

function leLongs(values: number[]): Uint8Array {
  const b = new Uint8Array(values.length * 4);
  const v = new DataView(b.buffer);
  values.forEach((x, i) => v.setUint32(i * 4, x >>> 0, true));
  return b;
}

/** A resolution as a TIFF RATIONAL (numerator, denominator). */
function rational(value: number): number[] {
  if (Number.isInteger(value)) return [value, 1];
  return [Math.round(value * 1000), 1000];
}

/**
 * Encode a baseline TIFF: little-endian, 8-bit RGB (alpha dropped),
 * uncompressed, in strips of about 64 KB. Optional ICC profile, resolution
 * (default 300 dpi) and Software name.
 */
export function encodeTiff(img: RGBAImage, opts: { icc?: Uint8Array; dpi?: number; software?: string } = {}): Uint8Array {
  const { width, height } = img;
  if (width < 1 || height < 1) throw new Error("Image is empty");
  const dpi = opts.dpi && opts.dpi > 0 ? opts.dpi : 300;
  const software = opts.software ?? "Pixora Photo Editor";

  const rowBytes = width * 3;
  const rowsPerStrip = Math.max(1, Math.min(height, Math.floor(65536 / rowBytes)));
  const stripCount = Math.ceil(height / rowsPerStrip);
  const stripSizes: number[] = [];
  for (let s = 0; s < stripCount; s++) stripSizes.push(Math.min(rowsPerStrip, height - s * rowsPerStrip) * rowBytes);

  // Strip offsets are not known yet; fill with zeros and patch after layout.
  const entries: TiffEntry[] = [
    { tag: 256, type: T_LONG, count: 1, data: leLongs([width]) }, // ImageWidth
    { tag: 257, type: T_LONG, count: 1, data: leLongs([height]) }, // ImageLength
    { tag: 258, type: T_SHORT, count: 3, data: leShorts([8, 8, 8]) }, // BitsPerSample
    { tag: 259, type: T_SHORT, count: 1, data: leShorts([1]) }, // Compression: none
    { tag: 262, type: T_SHORT, count: 1, data: leShorts([2]) }, // Photometric: RGB
    { tag: 273, type: T_LONG, count: stripCount, data: leLongs(new Array(stripCount).fill(0)) }, // StripOffsets
    { tag: 277, type: T_SHORT, count: 1, data: leShorts([3]) }, // SamplesPerPixel
    { tag: 278, type: T_LONG, count: 1, data: leLongs([rowsPerStrip]) }, // RowsPerStrip
    { tag: 279, type: T_LONG, count: stripCount, data: leLongs(stripSizes) }, // StripByteCounts
    { tag: 282, type: T_RATIONAL, count: 1, data: leLongs(rational(dpi)) }, // XResolution
    { tag: 283, type: T_RATIONAL, count: 1, data: leLongs(rational(dpi)) }, // YResolution
    { tag: 284, type: T_SHORT, count: 1, data: leShorts([1]) }, // PlanarConfiguration: chunky
    { tag: 296, type: T_SHORT, count: 1, data: leShorts([2]) }, // ResolutionUnit: inch
  ];
  if (software) {
    const s = new Uint8Array(software.length + 1);
    for (let i = 0; i < software.length; i++) s[i] = software.charCodeAt(i) & 0x7f;
    entries.push({ tag: 305, type: T_ASCII, count: s.length, data: s }); // Software
  }
  if (opts.icc && opts.icc.length) {
    entries.push({ tag: 34675, type: T_UNDEFINED, count: opts.icc.length, data: opts.icc }); // ICC profile
  }
  entries.sort((a, b) => a.tag - b.tag);

  // Layout: 8-byte header, IFD, out-of-line values, then pixel strips.
  const ifdOffset = 8;
  const ifdSize = 2 + entries.length * 12 + 4;
  let extraOffset = ifdOffset + ifdSize;
  const valueOffsets = entries.map((e) => {
    if (e.data.length <= 4) return -1; // fits inside the entry
    extraOffset += extraOffset % 2; // values start on a word boundary
    const at = extraOffset;
    extraOffset += e.data.length;
    return at;
  });
  let dataOffset = extraOffset + (extraOffset % 2);

  // Now the strip offsets are known: patch them in.
  const offsetsEntry = entries.find((e) => e.tag === 273)!;
  const offsets: number[] = [];
  for (let s = 0; s < stripCount; s++) {
    offsets.push(dataOffset);
    dataOffset += stripSizes[s];
  }
  offsetsEntry.data = leLongs(offsets);
  const totalSize = dataOffset;

  const w = new ByteWriter(true, totalSize);
  w.ascii("II");
  w.u16(42);
  w.u32(ifdOffset);
  w.u16(entries.length);
  entries.forEach((e, i) => {
    w.u16(e.tag);
    w.u16(e.type);
    w.u32(e.count);
    if (valueOffsets[i] < 0) {
      w.bytes(e.data);
      w.zeros(4 - e.data.length);
    } else w.u32(valueOffsets[i]);
  });
  w.u32(0); // no next IFD
  entries.forEach((e, i) => {
    if (valueOffsets[i] < 0) return;
    w.align(2);
    w.bytes(e.data);
  });
  w.align(2);

  // Pixel data: RGB triplets, row after row (strips are contiguous).
  const rgb = new Uint8Array(width * height * 3);
  const src = img.data;
  for (let p = 0, q = 0; p < src.length; p += 4, q += 3) {
    rgb[q] = src[p];
    rgb[q + 1] = src[p + 1];
    rgb[q + 2] = src[p + 2];
  }
  w.bytes(rgb);
  return w.toBytes();
}

// ---------------------------------------------------------------------------
// PackBits (Apple / TIFF / PSD run-length encoding)
// ---------------------------------------------------------------------------

/**
 * Compress bytes with PackBits. A header byte n in 0..127 is followed by
 * n + 1 literal bytes; a header byte n in 129..255 (-127..-1) means the next
 * byte repeats 257 - n times (2..128). 128 is never written.
 */
export function packBits(src: Uint8Array): Uint8Array {
  const n = src.length;
  const out = new Uint8Array(n + Math.ceil(n / 128) + 1);
  let o = 0;
  let i = 0;
  // Length of the run of equal bytes starting at `at`, capped at 128.
  const runAt = (at: number) => {
    let r = 1;
    while (at + r < n && r < 128 && src[at + r] === src[at]) r++;
    return r;
  };
  while (i < n) {
    const run = runAt(i);
    if (run >= 2) {
      out[o++] = (257 - run) & 0xff;
      out[o++] = src[i];
      i += run;
      continue;
    }
    // Literal: gather bytes until a run of 3 or more starts (a run of two
    // inside literals costs the same either way), or 128 bytes.
    const start = i;
    i++;
    while (i < n && i - start < 128) {
      if (i + 2 < n && src[i] === src[i + 1] && src[i] === src[i + 2]) break;
      i++;
    }
    out[o++] = i - start - 1;
    out.set(src.subarray(start, i), o);
    o += i - start;
  }
  return out.slice(0, o);
}

// ---------------------------------------------------------------------------
// PSD
// ---------------------------------------------------------------------------

/**
 * Encode a flattened Photoshop PSD (version 1): RGB mode, three 8-bit
 * channels (alpha dropped), no layers, PackBits-compressed image data and an
 * optional embedded ICC profile (image resource 1039).
 */
export function encodePsd(img: RGBAImage, opts: { icc?: Uint8Array } = {}): Uint8Array {
  const { width, height } = img;
  if (width < 1 || height < 1) throw new Error("Image is empty");
  if (width > 30000 || height > 30000) throw new Error("PSD files are limited to 30,000 pixels a side");

  // Compress every row of every channel first so we know the byte counts.
  const rows: Uint8Array[] = [];
  const row = new Uint8Array(width);
  const src = img.data;
  for (let c = 0; c < 3; c++)
    for (let y = 0; y < height; y++) {
      let p = y * width * 4 + c;
      for (let x = 0; x < width; x++, p += 4) row[x] = src[p];
      rows.push(packBits(row));
    }
  const packedSize = rows.reduce((s, r) => s + r.length, 0);

  const w = new ByteWriter(false, 64 + (opts.icc?.length ?? 0) + rows.length * 2 + packedSize);

  // File header.
  w.ascii("8BPS");
  w.u16(1); // version
  w.zeros(6); // reserved
  w.u16(3); // channels
  w.u32(height);
  w.u32(width);
  w.u16(8); // bits per channel
  w.u16(3); // colour mode: RGB

  // Colour mode data: none for RGB.
  w.u32(0);

  // Image resources.
  const resLenPos = w.length;
  w.u32(0); // patched below
  if (opts.icc && opts.icc.length) {
    w.ascii("8BIM");
    w.u16(1039); // ICC profile
    w.u8(0); // empty Pascal name...
    w.u8(0); // ...padded to an even length
    w.u32(opts.icc.length);
    w.bytes(opts.icc);
    w.align(2);
  }
  w.setU32(resLenPos, w.length - resLenPos - 4);

  // Layer and mask information: none (flattened file).
  w.u32(0);

  // Image data: compression 1 (PackBits), the per-row byte counts, then rows.
  w.u16(1);
  for (const r of rows) w.u16(r.length);
  for (const r of rows) w.bytes(r);
  return w.toBytes();
}

// ---------------------------------------------------------------------------
// File naming for exports
// ---------------------------------------------------------------------------

export const EXPORT_NAME_PRESETS: { id: string; label: string; template: string }[] = [
  { id: "original", label: "Original name", template: "{original}" },
  { id: "project-seq", label: "Project and number", template: "{project}-{seq}" },
  { id: "date-seq", label: "Date and number", template: "{date}-{seq}" },
  { id: "original-seq", label: "Original name and number", template: "{original}-{seq}" },
];

const MAX_BASE_LENGTH = 120;

/** Split "name.ext" into ["name", ".ext"]. A leading dot is not an extension. */
function splitExt(name: string): [string, string] {
  const dot = name.lastIndexOf(".");
  return dot > 0 ? [name.slice(0, dot), name.slice(dot)] : [name, ""];
}

/** Keep letters, digits, dot, underscore, space and hyphen; tidy the result. */
function sanitiseBase(s: string): string {
  return s
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "") // drop accents: "José" -> "Jose"
    .replace(/[^A-Za-z0-9._ -]/g, "")
    .replace(/\s+/g, "-")
    .replace(/-{2,}/g, "-")
    .replace(/^[-. ]+|[-. ]+$/g, ""); // no leading dot (hidden file) or loose dashes
}

const pad = (n: number, width: number) => String(Math.max(0, Math.floor(n))).padStart(width, "0");

function isoDate(d: Date): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1, 2)}-${pad(d.getDate(), 2)}`;
}

/**
 * Build an export file name from a template. Tokens: {original} (the original
 * name without its extension), {seq} (001), {seq4} (0001), {date}
 * (YYYY-MM-DD), {project}. Unknown tokens are dropped. The result is
 * sanitised and limited to 120 characters before the extension.
 */
export function exportFilename(
  template: string,
  ctx: { original: string; seq: number; date?: Date; project?: string; ext: string },
): string {
  const originalFile = ctx.original.split(/[\\/]/).pop() ?? "";
  const tokens: Record<string, string> = {
    original: splitExt(originalFile)[0],
    seq: pad(ctx.seq, 3),
    seq4: pad(ctx.seq, 4),
    date: isoDate(ctx.date ?? new Date()),
    project: ctx.project ?? "",
  };
  const filled = template.replace(/\{([a-z0-9]+)\}/gi, (_, key: string) => tokens[key.toLowerCase()] ?? "");
  let base = sanitiseBase(filled);
  if (!base) base = `photo-${pad(ctx.seq, 3)}`;
  if (base.length > MAX_BASE_LENGTH) base = base.slice(0, MAX_BASE_LENGTH).replace(/[-. ]+$/, "");
  const ext = ctx.ext.replace(/^\.+/, "").replace(/[^A-Za-z0-9]/g, "").toLowerCase();
  return ext ? `${base}.${ext}` : base;
}

/**
 * Make names unique (case-insensitive) by adding -2, -3 ... before the
 * extension of repeats. A generated name never clashes with any name in the
 * list, so ["a.jpg", "a.jpg", "a-2.jpg"] becomes ["a.jpg", "a-3.jpg", "a-2.jpg"].
 */
export function uniqueNames(names: string[]): string[] {
  const originals = new Set(names.map((n) => n.toLowerCase()));
  const used = new Set<string>();
  return names.map((name) => {
    const key = name.toLowerCase();
    if (!used.has(key)) {
      used.add(key);
      return name;
    }
    const [base, ext] = splitExt(name);
    for (let k = 2; ; k++) {
      const candidate = `${base}-${k}${ext}`;
      const ck = candidate.toLowerCase();
      if (!used.has(ck) && !originals.has(ck)) {
        used.add(ck);
        return candidate;
      }
    }
  });
}
