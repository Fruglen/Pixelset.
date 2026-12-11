// Website batch 2 (W39): a standalone link page ("link in bio") with its own
// address, /links/<slug>, that works with or without a Pixora website.
// Client safe (no database access).

export const BIO_THEMES = [
  { id: "light", name: "Paper", bg: "#faf8f5", text: "#1d1c1a", sub: "#6b665e", btnBg: "#1d1c1a", btnText: "#faf8f5" },
  { id: "dark", name: "Darkroom", bg: "#141414", text: "#f3f1ec", sub: "#a7a39a", btnBg: "#f3f1ec", btnText: "#141414" },
  { id: "warm", name: "Clay", bg: "#efe3d6", text: "#3b2a1f", sub: "#7a5d49", btnBg: "#b0643c", btnText: "#fff8f2" },
  { id: "sage", name: "Sage", bg: "#e6ebe2", text: "#263022", sub: "#5c6a55", btnBg: "#4f6446", btnText: "#f4f7f1" },
  { id: "dusk", name: "Dusk", bg: "#2b2a3d", text: "#f1eef8", sub: "#b4afc8", btnBg: "#e2b8a6", btnText: "#2b2a3d" },
] as const;

export const BIO_BUTTON_STYLES = [
  { id: "pill", name: "Rounded" },
  { id: "square", name: "Square" },
  { id: "outline", name: "Outline" },
] as const;

export const SOCIAL_KEYS = ["instagram", "facebook", "tiktok", "pinterest", "youtube", "email"] as const;
export type SocialKey = (typeof SOCIAL_KEYS)[number];
export const SOCIAL_LABELS: Record<SocialKey, string> = {
  instagram: "Instagram",
  facebook: "Facebook",
  tiktok: "TikTok",
  pinterest: "Pinterest",
  youtube: "YouTube",
  email: "Email",
};

export interface BioLink {
  label: string;
  url: string;
}

export const MAX_BIO_LINKS = 20;
export const RESERVED_BIO_SLUGS = ["new", "edit", "admin", "api", "pixora", "help", "support", "login", "signup"];

export const bioTheme = (id: string) => BIO_THEMES.find((t) => t.id === id) ?? BIO_THEMES[0];

export function cleanBioSlug(raw: unknown): string {
  return String(raw ?? "")
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40);
}

export function bioSlugError(slug: string): string | null {
  if (slug.length < 3) return "The address needs at least 3 letters or numbers";
  if (RESERVED_BIO_SLUGS.includes(slug)) return "That address is reserved, try another";
  return null;
}

/** Links may go to https pages, an email (mailto:) or a phone number (tel:). */
export function safeLinkUrl(raw: unknown): string {
  let v = String(raw ?? "").trim();
  if (!v) return "";
  if (/^[\w.+-]+@[\w-]+\.[\w.-]+$/.test(v)) v = `mailto:${v}`;
  if (/^www\./i.test(v) || /^[a-z0-9-]+(\.[a-z0-9-]+)+(\/\S*)?$/i.test(v)) v = `https://${v}`;
  if (/^http:\/\//i.test(v)) v = v.replace(/^http:/i, "https:");
  if (/^https:\/\/[^\s"'<>\\]+$/i.test(v)) return v.slice(0, 500);
  if (/^mailto:[^\s"'<>\\]+$/i.test(v)) return v.slice(0, 200);
  if (/^tel:\+?[0-9 ()-]{5,}$/i.test(v)) return v.replace(/\s+/g, "").slice(0, 40);
  return "";
}

export function parseBioLinks(raw: unknown): BioLink[] {
  let v: unknown = raw;
  if (typeof raw === "string") {
    try {
      v = JSON.parse(raw || "[]");
    } catch {
      v = [];
    }
  }
  if (!Array.isArray(v)) return [];
  const out: BioLink[] = [];
  for (const r of v) {
    if (!r || typeof r !== "object") continue;
    const o = r as Record<string, unknown>;
    const label = String(o.label ?? "").trim().slice(0, 80);
    const url = safeLinkUrl(o.url);
    if (!label || !url) continue;
    out.push({ label, url });
    if (out.length >= MAX_BIO_LINKS) break;
  }
  return out;
}

export function parseSocials(raw: unknown): Partial<Record<SocialKey, string>> {
  let v: unknown = raw;
  if (typeof raw === "string") {
    try {
      v = JSON.parse(raw || "{}");
    } catch {
      v = {};
    }
  }
  const o = (v && typeof v === "object" ? v : {}) as Record<string, unknown>;
  const out: Partial<Record<SocialKey, string>> = {};
  for (const k of SOCIAL_KEYS) {
    const val = String(o[k] ?? "").trim();
    if (!val) continue;
    if (k === "email") {
      if (/^[\w.+-]+@[\w-]+\.[\w.-]+$/.test(val)) out.email = val.slice(0, 200);
      continue;
    }
    const url = safeLinkUrl(val.startsWith("@") ? socialHandleUrl(k, val.slice(1)) : val);
    if (url.startsWith("https://")) out[k] = url;
  }
  return out;
}

function socialHandleUrl(k: SocialKey, handle: string): string {
  const h = handle.replace(/[^\w.]/g, "");
  switch (k) {
    case "instagram":
      return `https://instagram.com/${h}`;
    case "tiktok":
      return `https://www.tiktok.com/@${h}`;
    case "pinterest":
      return `https://pinterest.com/${h}`;
    case "youtube":
      return `https://youtube.com/@${h}`;
    default:
      return `https://facebook.com/${h}`;
  }
}
