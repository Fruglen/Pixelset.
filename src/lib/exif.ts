// Gallery build 2026-12-11 (G69): read the capture time from a JPEG's EXIF
// block (sharp hands us the raw block as metadata.exif). Small on purpose:
// we only need DateTimeOriginal (0x9003), falling back to DateTime (0x0132).

export function exifCaptureDate(exif: Buffer | undefined | null): Date | null {
  try {
    if (!exif || exif.length < 14) return null;
    let off = 0;
    if (exif.subarray(0, 6).toString("latin1") === "Exif\0\0") off = 6;
    const le = exif.subarray(off, off + 2).toString("latin1") === "II";
    const u16 = (p: number) => (le ? exif.readUInt16LE(off + p) : exif.readUInt16BE(off + p));
    const u32 = (p: number) => (le ? exif.readUInt32LE(off + p) : exif.readUInt32BE(off + p));
    if (u16(2) !== 42) return null;
    const readIfd = (start: number): Map<number, { type: number; count: number; valueAt: number }> => {
      const out = new Map<number, { type: number; count: number; valueAt: number }>();
      if (start <= 0 || off + start + 2 > exif.length) return out;
      const n = u16(start);
      for (let i = 0; i < n; i++) {
        const e = start + 2 + i * 12;
        if (off + e + 12 > exif.length) break;
        out.set(u16(e), { type: u16(e + 2), count: u32(e + 4), valueAt: e + 8 });
      }
      return out;
    };
    const ascii = (entry: { count: number; valueAt: number } | undefined): string => {
      if (!entry) return "";
      const at = entry.count > 4 ? u32(entry.valueAt) : entry.valueAt;
      if (off + at + entry.count > exif.length) return "";
      return exif.subarray(off + at, off + at + entry.count).toString("latin1").replace(/\0+$/, "");
    };
    const ifd0 = readIfd(u32(4));
    let text = "";
    const sub = ifd0.get(0x8769);
    if (sub) text = ascii(readIfd(u32(sub.valueAt)).get(0x9003));
    if (!text) text = ascii(ifd0.get(0x0132));
    const m = text.match(/^(\d{4}):(\d{2}):(\d{2}) (\d{2}):(\d{2}):(\d{2})/);
    if (!m) return null;
    const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]));
    return Number.isNaN(d.getTime()) || d.getUTCFullYear() < 1990 ? null : d;
  } catch {
    return null;
  }
}
