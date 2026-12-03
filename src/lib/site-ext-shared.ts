// Client-safe half of site-ext: pure types, defaults, and parsers with NO
// server imports. Client components must import from here — importing
// site-ext (which pulls in the Prisma client via ./db) crashes the browser
// bundle with "PrismaClient is unable to run in this browser environment".

export interface CustomFont {
  id: string;
  name: string; // family name visitors' browsers will use
  url: string;
  format: string; // woff2 | woff | truetype | opentype
  mediaId: string;
}

export interface SiteExt {
  gaId: string;
  fbPixelId: string;
  cookieBannerEnabled: boolean;
  cookieBannerText: string;
  animationStyle: string; // none | fade | rise | zoom
  animationSpeed: string; // slow | normal | fast
  sitePassword: string;
  customFonts: CustomFont[];
  fontDisplay: string;
  fontBody: string;
}

export const SITE_EXT_DEFAULTS: SiteExt = {
  gaId: "",
  fbPixelId: "",
  cookieBannerEnabled: false,
  cookieBannerText: "",
  animationStyle: "none",
  animationSpeed: "normal",
  sitePassword: "",
  customFonts: [],
  fontDisplay: "",
  fontBody: "",
};

export const ANIMATION_STYLES = [
  { id: "none", name: "None", desc: "No entrance animation" },
  { id: "fade", name: "Fade", desc: "Sections gently fade in" },
  { id: "rise", name: "Rise", desc: "Sections rise as they appear" },
  { id: "zoom", name: "Zoom", desc: "A subtle scale in" },
] as const;
export const ANIMATION_SPEEDS = [
  { id: "slow", name: "Slow", seconds: 1.1 },
  { id: "normal", name: "Normal", seconds: 0.7 },
  { id: "fast", name: "Fast", seconds: 0.4 },
] as const;

export function parseCustomFonts(raw: unknown): CustomFont[] {
  let v: unknown = raw;
  if (typeof raw === "string") {
    try {
      v = JSON.parse(raw);
    } catch {
      return [];
    }
  }
  if (!Array.isArray(v)) return [];
  return v
    .filter((f): f is Record<string, unknown> => !!f && typeof f === "object")
    .map((f) => ({
      id: String(f.id ?? ""),
      name: String(f.name ?? ""),
      url: String(f.url ?? ""),
      format: String(f.format ?? "woff2"),
      mediaId: String(f.mediaId ?? ""),
    }))
    .filter((f) => f.id && f.name && f.url);
}

/** Read the extended settings off any website shaped object. */
export function siteExt(w: unknown): SiteExt {
  if (!w || typeof w !== "object") return { ...SITE_EXT_DEFAULTS };
  const r = w as Record<string, unknown>;
  return {
    gaId: typeof r.gaId === "string" ? r.gaId : "",
    fbPixelId: typeof r.fbPixelId === "string" ? r.fbPixelId : "",
    cookieBannerEnabled: typeof r.cookieBannerEnabled === "boolean" ? r.cookieBannerEnabled : false,
    cookieBannerText: typeof r.cookieBannerText === "string" ? r.cookieBannerText : "",
    animationStyle: typeof r.animationStyle === "string" ? r.animationStyle : "none",
    animationSpeed: typeof r.animationSpeed === "string" ? r.animationSpeed : "normal",
    sitePassword: typeof r.sitePassword === "string" ? r.sitePassword : "",
    customFonts: parseCustomFonts(r.customFonts),
    fontDisplay: typeof r.fontDisplay === "string" ? r.fontDisplay : "",
    fontBody: typeof r.fontBody === "string" ? r.fontBody : "",
  };
}

export function extDiffers(a: SiteExt, b: SiteExt): boolean {
  return JSON.stringify(a) !== JSON.stringify(b);
}
