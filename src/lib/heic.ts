// E05: HEIC/HEIF photos (iPhone). The server's image library cannot read
// HEIC, so the browser turns them into full-size JPEGs before upload where it
// can decode them (Safari on Mac, iPhone and iPad). Elsewhere the upload is
// refused with a plain message instead of failing later.

export const HEIC_EXTS = ["heic", "heif"];

export function isHeic(file: { name: string; type?: string }): boolean {
  const ext = (file.name.split(".").pop() || "").toLowerCase();
  return HEIC_EXTS.includes(ext) || /^image\/hei[cf]/i.test(file.type || "");
}

export const HEIC_UNSUPPORTED =
  "This browser can't open HEIC photos. Upload them from Safari, or export them as JPEG first.";

/** Turn a HEIC file into a full-size JPEG in the browser. Null when the browser can't read it. */
export async function heicToJpeg(file: File, quality = 0.95): Promise<File | null> {
  try {
    const bitmap = await createImageBitmap(file);
    const canvas = document.createElement("canvas");
    canvas.width = bitmap.width;
    canvas.height = bitmap.height;
    const ctx = canvas.getContext("2d");
    if (!ctx) return null;
    ctx.drawImage(bitmap, 0, 0);
    bitmap.close?.();
    const blob: Blob | null = await new Promise((r) => canvas.toBlob(r, "image/jpeg", quality));
    if (!blob) return null;
    const name = file.name.replace(/\.(heic|heif)$/i, "") + ".jpg";
    return new File([blob], name, { type: "image/jpeg", lastModified: file.lastModified });
  } catch {
    return null;
  }
}
