import sharp from "sharp";
import path from "path";
import { readFile } from "fs/promises";
import { db } from "./db";
import { readStoredBytes, saveStoredBuffer } from "./storage";
import { cleanDesignData, findLayout, sizeRatio, type DesignData, type DesignLayout } from "./store-layouts";

// Store build 2026-12-11 (S17, S18): turns a client's card or multi-photo
// design into one print-ready JPEG at 300 dots per inch, so it can be sent to
// a lab or printed by the photographer exactly as the client saw it.

async function photoBytes(url: string): Promise<Buffer | null> {
  if (url.startsWith("/uploads/")) {
    try {
      return await readFile(path.join(process.cwd(), "public", url));
    } catch {
      return null;
    }
  }
  return readStoredBytes(url).catch(() => null);
}

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

const FONT: Record<string, string> = {
  serif: "Georgia, 'Times New Roman', 'DejaVu Serif', serif",
  sans: "Helvetica, Arial, 'DejaVu Sans', sans-serif",
  script: "'Snell Roundhand', 'Brush Script MT', 'URW Chancery L', 'DejaVu Serif', cursive",
};

/** Pixel size of the print file for a size name ("5×7" at 300 dpi = 1500 x 2100), capped for memory. */
export function printPixels(variantName: string, layout: DesignLayout): { width: number; height: number } {
  const m = /(\d+(?:\.\d+)?)\s*[x×]\s*(\d+(?:\.\d+)?)/i.exec(variantName || "");
  let wIn = layout.portrait ? 5 : 7;
  let hIn = layout.portrait ? 7 : 5;
  if (m) {
    const a = Number(m[1]);
    const b = Number(m[2]);
    const long = Math.max(a, b);
    const short = Math.min(a, b);
    wIn = layout.portrait ? short : long;
    hIn = layout.portrait ? long : short;
  }
  let dpi = 300;
  while (Math.max(wIn, hIn) * dpi > 7200 && dpi > 100) dpi -= 50; // large wall sizes print fine below 300
  return { width: Math.round(wIn * dpi), height: Math.round(hIn * dpi) };
}

export async function renderDesign(layout: DesignLayout, data: DesignData, photoUrls: Record<string, string>, size: { width: number; height: number }): Promise<Buffer> {
  const { width: W, height: H } = size;
  const layers: sharp.OverlayOptions[] = [];
  for (let i = 0; i < layout.slots.length; i++) {
    const s = layout.slots[i];
    const url = photoUrls[data.slots[i]];
    if (!url) continue;
    const bytes = await photoBytes(url);
    if (!bytes) continue;
    const w = Math.max(1, Math.round(s.w * W));
    const h = Math.max(1, Math.round(s.h * H));
    let img = sharp(bytes).rotate().resize(w, h, { fit: "cover", position: "attention" });
    if (s.round) {
      const r = Math.round(w / 2);
      const mask = Buffer.from(`<svg width="${w}" height="${h}"><path d="M0 ${h} V${r} A${r} ${r} 0 0 1 ${w} ${r} V${h} Z" fill="#fff"/></svg>`);
      img = sharp(await img.png().toBuffer()).composite([{ input: mask, blend: "dest-in" }]);
      layers.push({ input: await img.png().toBuffer(), left: Math.round(s.x * W), top: Math.round(s.y * H) });
    } else {
      layers.push({ input: await img.jpeg({ quality: 95 }).toBuffer(), left: Math.round(s.x * W), top: Math.round(s.y * H) });
    }
  }
  const texts = layout.texts
    .map((t) => {
      const value = data.texts[t.id];
      if (!value) return "";
      const shown = t.upper ? value.toUpperCase() : value;
      const px = Math.round(t.size * H);
      return `<text x="${Math.round(t.x * W)}" y="${Math.round(t.y * H)}" font-size="${px}" text-anchor="middle" fill="${data.ink}" font-family="${FONT[t.style ?? "serif"]}"${t.upper ? ` letter-spacing="${Math.round(px * 0.18)}"` : ""}>${esc(shown)}</text>`;
    })
    .join("");
  if (texts) layers.push({ input: Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}">${texts}</svg>`), left: 0, top: 0 });
  return sharp({ create: { width: W, height: H, channels: 3, background: data.bg } })
    .composite(layers)
    .jpeg({ quality: 94, chromaSubsampling: "4:4:4" })
    .withMetadata({ density: 300 })
    .toBuffer();
}

/** Make (once) and store the print file for a saved design. Returns its URL, or "" when it could not be made. */
export async function ensurePrintFile(designId: string, variantName: string): Promise<string> {
  const design = await db.storeDesign.findUnique({ where: { id: designId } });
  if (!design) return "";
  if (design.printFileUrl) return design.printFileUrl;
  const layout = findLayout(design.layoutId);
  if (!layout) return "";
  let parsed: unknown = {};
  try {
    parsed = JSON.parse(design.dataJson);
  } catch {
    /* empty */
  }
  const data = cleanDesignData(parsed, layout);
  const photos = await db.photo.findMany({ where: { id: { in: data.slots.filter(Boolean) }, collectionId: design.collectionId }, select: { id: true, url: true } });
  const urls = Object.fromEntries(photos.map((p) => [p.id, p.url]));
  try {
    const ratio = sizeRatio(variantName, layout.portrait);
    const size = printPixels(variantName, layout);
    void ratio;
    const jpeg = await renderDesign(layout, data, urls, size);
    const url = await saveStoredBuffer(`store-designs/${design.userId}/${design.id}.jpg`, jpeg, "image/jpeg");
    await db.storeDesign.update({ where: { id: design.id }, data: { printFileUrl: url } });
    return url;
  } catch {
    return "";
  }
}
