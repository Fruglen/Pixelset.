// Mobile Gallery App builder: the pure rules behind the photographer's app
// settings (chosen photos, look, cover, call to action, links, logo, domain).
// No database and no Node-only imports here: the client app and the dashboard
// editor import it too, and tests/unit-studio-app.test.ts checks every rule.

// Same rules as normalizeDomain / isValidDomain in site-domains.ts (websites),
// repeated here because that file imports Node's dns module.
export function normalizeDomain(input: string): string {
  return (input || "")
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, "")
    .replace(/\/.*$/, "")
    .replace(/:\d+$/, "")
    .replace(/\.$/, "");
}
export function isValidDomain(d: string): boolean {
  return /^(?=.{4,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(d);
}

export const MAX_APP_PHOTOS = 200;

// ------------------------------------------------------------------ options

export const APP_LAYOUTS = [
  { id: "GRID", label: "Grid", hint: "Even squares, two across" },
  { id: "MASONRY", label: "Collage", hint: "Photos keep their shape, staggered" },
  { id: "STORY", label: "Story", hint: "One photo at a time, full width" },
] as const;
export const APP_THEMES = [
  { id: "LIGHT", label: "Light", hint: "Clean white" },
  { id: "DARK", label: "Dark", hint: "Deep black, photos glow" },
  { id: "WARM", label: "Warm", hint: "Soft linen tone" },
] as const;
export const APP_FONT_STYLES = [
  { id: "CLASSIC", label: "Classic", hint: "Spaced serif capitals" },
  { id: "MODERN", label: "Modern", hint: "Clean sans serif" },
  { id: "SOFT", label: "Soft", hint: "Romantic italic serif" },
] as const;
export const APP_COVER_STYLES = [
  { id: "FULL", label: "Full", hint: "Photo fills the screen" },
  { id: "SPLIT", label: "Split", hint: "Photo on top, title below" },
  { id: "FRAMED", label: "Framed", hint: "Photo inside a border" },
  { id: "MINIMAL", label: "Minimal", hint: "Title only, no photo" },
] as const;

export type AppLayout = (typeof APP_LAYOUTS)[number]["id"];
export type AppTheme = (typeof APP_THEMES)[number]["id"];
export type AppFontStyle = (typeof APP_FONT_STYLES)[number]["id"];
export type AppCoverStyle = (typeof APP_COVER_STYLES)[number]["id"];

function pick<T extends string>(value: unknown, options: readonly { id: T }[], fallback: T): T {
  const v = typeof value === "string" ? value.trim().toUpperCase() : "";
  return (options.find((o) => o.id === v)?.id ?? fallback) as T;
}
export const parseLayout = (v: unknown): AppLayout => pick(v, APP_LAYOUTS, "GRID");
export const parseTheme = (v: unknown): AppTheme => pick(v, APP_THEMES, "LIGHT");
export const parseFontStyle = (v: unknown): AppFontStyle => pick(v, APP_FONT_STYLES, "CLASSIC");
// "TEXT" was the first name of the title-only cover; read it as MINIMAL.
export const parseCoverStyle = (v: unknown): AppCoverStyle =>
  typeof v === "string" && v.trim().toUpperCase() === "TEXT" ? "MINIMAL" : pick(v, APP_COVER_STYLES, "FULL");

export function isOption(kind: "layout" | "theme" | "fontStyle" | "coverStyle", v: unknown): boolean {
  if (typeof v !== "string") return false;
  const list = { layout: APP_LAYOUTS, theme: APP_THEMES, fontStyle: APP_FONT_STYLES, coverStyle: APP_COVER_STYLES }[kind];
  return list.some((o) => o.id === v);
}

// Colours and type for each choice; shared by the client app and the dashboard
// phone preview so the preview is exactly what the client sees.
export const THEME_TOKENS: Record<AppTheme, { bg: string; surface: string; text: string; muted: string; line: string; bar: string; manifestBg: string }> = {
  LIGHT: { bg: "#ffffff", surface: "#f5f5f4", text: "#1c1917", muted: "#78716c", line: "#e7e5e4", bar: "#ffffff", manifestBg: "#ffffff" },
  DARK: { bg: "#0c0a09", surface: "#1c1917", text: "#fafaf9", muted: "#a8a29e", line: "#292524", bar: "#0c0a09", manifestBg: "#0c0a09" },
  WARM: { bg: "#f6f0e8", surface: "#ede3d6", text: "#3b2f25", muted: "#8a7357", line: "#e2d6c6", bar: "#f6f0e8", manifestBg: "#f6f0e8" },
};
export const FONT_TOKENS: Record<AppFontStyle, { title: string; small: string }> = {
  CLASSIC: { title: "font-serif uppercase tracking-[0.14em]", small: "uppercase tracking-[0.25em]" },
  MODERN: { title: "font-sans font-semibold tracking-tight", small: "font-sans uppercase tracking-[0.12em]" },
  SOFT: { title: "font-serif italic normal-case", small: "font-serif italic normal-case tracking-normal" },
};

// ------------------------------------------------------------------ photos (A02)

/** null = whole collection (first 200); otherwise the chosen ids in order. */
export function parsePhotoIds(json: string | null | undefined): string[] | null {
  if (!json || !json.trim()) return null;
  try {
    const v = JSON.parse(json);
    if (!Array.isArray(v)) return null;
    const out: string[] = [];
    for (const x of v) if (typeof x === "string" && x && !out.includes(x)) out.push(x);
    return out;
  } catch {
    return null;
  }
}

/** The photos the client app shows, in the photographer's order, never more than 200. */
export function selectAppPhotos<P extends { id: string }>(collectionPhotos: P[], photoIdsJson: string | null | undefined): P[] {
  const ids = parsePhotoIds(photoIdsJson);
  if (ids === null) return collectionPhotos.slice(0, MAX_APP_PHOTOS);
  const byId = new Map(collectionPhotos.map((p) => [p.id, p]));
  const out: P[] = [];
  for (const id of ids) {
    const p = byId.get(id);
    if (p) out.push(p);
    if (out.length >= MAX_APP_PHOTOS) break;
  }
  return out;
}

/** Server check for a chosen selection: null = whole collection. */
export function validatePhotoSelection(
  input: unknown,
  allowedIds: Iterable<string>
): { ok: true; json: string } | { ok: false; error: string } {
  if (input === null || input === "" || input === undefined) return { ok: true, json: "" };
  if (!Array.isArray(input)) return { ok: false, error: "Photo selection must be a list" };
  const allowed = new Set(allowedIds);
  const ids: string[] = [];
  for (const x of input) {
    if (typeof x !== "string" || !x) return { ok: false, error: "Photo selection must be a list of photo ids" };
    if (!ids.includes(x)) ids.push(x);
  }
  if (ids.length > MAX_APP_PHOTOS) return { ok: false, error: `An app holds up to ${MAX_APP_PHOTOS} photos. You chose ${ids.length}.` };
  if (ids.length === 0) return { ok: false, error: "Choose at least one photo, or use the whole gallery" };
  const unknown = ids.filter((id) => !allowed.has(id));
  if (unknown.length) return { ok: false, error: `${unknown.length} chosen photo${unknown.length === 1 ? " is" : "s are"} not in this gallery` };
  return { ok: true, json: JSON.stringify(ids) };
}

// ------------------------------------------------------------------ call to action (A09)

export const CTA_LABEL_MAX = 40;

/** Accepts https links, email (mailto:) and phone (tel:) links. A bare
 *  address like studio.com or an email address is upgraded for the user. */
export function normalizeCtaUrl(input: string): { ok: true; url: string } | { ok: false; error: string } {
  const raw = (input || "").trim();
  if (!raw) return { ok: true, url: "" };
  if (/^mailto:/i.test(raw)) {
    const addr = raw.slice(7).split("?")[0];
    return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(addr) ? { ok: true, url: `mailto:${raw.slice(7)}` } : { ok: false, error: "That email link is not a valid address" };
  }
  if (/^tel:/i.test(raw)) {
    const num = raw.slice(4).replace(/[\s().-]/g, "");
    return /^\+?\d{4,16}$/.test(num) ? { ok: true, url: `tel:${num}` } : { ok: false, error: "That phone link is not a valid number" };
  }
  if (/^[^\s@/:]+@[^\s@/]+\.[^\s@/]+$/.test(raw)) return { ok: true, url: `mailto:${raw}` };
  if (/^\+?[\d\s().-]{6,}$/.test(raw)) return normalizeCtaUrl(`tel:${raw}`);
  if (/^http:\/\//i.test(raw)) return { ok: false, error: "Use a secure link that starts with https://" };
  if (/^[a-z][a-z0-9+.-]*:/i.test(raw) && !/^https:\/\//i.test(raw)) return { ok: false, error: "Links must start with https://, mailto: or tel:" };
  const withScheme = /^https:\/\//i.test(raw) ? raw : `https://${raw}`;
  try {
    const u = new URL(withScheme);
    if (u.protocol !== "https:" || !u.hostname.includes(".") || u.username || u.password) throw new Error("bad");
    if (!/^[a-z0-9.-]+$/i.test(u.hostname)) throw new Error("bad");
    return { ok: true, url: u.toString() };
  } catch {
    return { ok: false, error: "That link is not a valid web address" };
  }
}

export function validateCta(label: unknown, url: unknown): { ok: true; label: string; url: string } | { ok: false; error: string } {
  const l = typeof label === "string" ? label.trim().replace(/\s+/g, " ") : "";
  const u = typeof url === "string" ? url : "";
  if (!l && !u.trim()) return { ok: true, label: "", url: "" };
  if (!l) return { ok: false, error: "Add a button label, like “Book your next session”" };
  if (l.length > CTA_LABEL_MAX) return { ok: false, error: `Keep the button label under ${CTA_LABEL_MAX} characters` };
  if (!u.trim()) return { ok: false, error: "Add the link the button opens" };
  const n = normalizeCtaUrl(u);
  if (!n.ok) return n;
  return { ok: true, label: l, url: n.url };
}

// ------------------------------------------------------------------ social links (A10)

export const SOCIAL_KEYS = ["instagram", "facebook", "tiktok", "pinterest", "youtube", "website"] as const;
export type SocialKey = (typeof SOCIAL_KEYS)[number];
export type SocialLinks = Record<SocialKey, string>;
export const SOCIAL_LABELS: Record<SocialKey, string> = {
  instagram: "Instagram",
  facebook: "Facebook",
  tiktok: "TikTok",
  pinterest: "Pinterest",
  youtube: "YouTube",
  website: "Website",
};

const SOCIAL_HOSTS: Record<Exclude<SocialKey, "website">, { hosts: string[]; base: string; handle: (h: string) => string }> = {
  instagram: { hosts: ["instagram.com"], base: "https://www.instagram.com/", handle: (h) => h },
  facebook: { hosts: ["facebook.com", "fb.com"], base: "https://www.facebook.com/", handle: (h) => h },
  tiktok: { hosts: ["tiktok.com"], base: "https://www.tiktok.com/", handle: (h) => `@${h}` },
  pinterest: { hosts: ["pinterest.com"], base: "https://www.pinterest.com/", handle: (h) => h },
  youtube: { hosts: ["youtube.com", "youtu.be"], base: "https://www.youtube.com/", handle: (h) => `@${h}` },
};

export function emptySocial(): SocialLinks {
  return { instagram: "", facebook: "", tiktok: "", pinterest: "", youtube: "", website: "" };
}

/** Reads MobileApp.socialJson; unknown keys and non-strings are dropped. */
export function parseSocial(json: string | null | undefined): SocialLinks {
  const out = emptySocial();
  if (!json) return out;
  try {
    const v = JSON.parse(json);
    if (v && typeof v === "object" && !Array.isArray(v)) {
      for (const k of SOCIAL_KEYS) if (typeof v[k] === "string") out[k] = v[k];
    }
  } catch {
    // bad JSON reads as no links
  }
  return out;
}

/** A handle (@studio or studio) or a full profile link becomes a clean https link. */
export function normalizeSocialLink(key: SocialKey, input: string): { ok: true; url: string } | { ok: false; error: string } {
  const raw = (input || "").trim();
  if (!raw) return { ok: true, url: "" };
  const label = SOCIAL_LABELS[key];
  if (key === "website") {
    const n = normalizeCtaUrl(raw);
    if (!n.ok || !/^https:/.test(n.url)) return { ok: false, error: "Website must be a web address like https://yourstudio.com" };
    return n;
  }
  const net = SOCIAL_HOSTS[key];
  const looksLikeUrl = /^[a-z]+:\/\//i.test(raw) || /^(www\.)?[a-z0-9-]+\.[a-z]{2,}\//i.test(raw) || net.hosts.some((h) => raw.toLowerCase().replace(/^www\./, "").startsWith(h));
  if (looksLikeUrl) {
    let u: URL;
    try {
      u = new URL(/^[a-z]+:\/\//i.test(raw) ? raw : `https://${raw}`);
    } catch {
      return { ok: false, error: `${label} link is not a valid web address` };
    }
    const host = u.hostname.toLowerCase().replace(/^(www|m)\./, "");
    if (!["http:", "https:"].includes(u.protocol) || !net.hosts.includes(host)) {
      return { ok: false, error: `${label} link must be on ${net.hosts[0]}` };
    }
    if (u.pathname === "/" || !u.pathname) return { ok: false, error: `${label} link needs your profile name` };
    u.protocol = "https:";
    u.hash = "";
    return { ok: true, url: u.toString() };
  }
  const handle = raw.replace(/^@/, "");
  if (!/^[A-Za-z0-9._-]{1,60}$/.test(handle)) return { ok: false, error: `${label}: enter your @handle or your profile link` };
  return { ok: true, url: net.base + net.handle(handle) };
}

export function validateSocial(input: unknown): { ok: true; json: string; links: SocialLinks } | { ok: false; error: string } {
  if (!input || typeof input !== "object" || Array.isArray(input)) return { ok: false, error: "Links must be an object" };
  const links = emptySocial();
  for (const k of SOCIAL_KEYS) {
    const v = (input as Record<string, unknown>)[k];
    if (v === undefined || v === null) continue;
    if (typeof v !== "string") return { ok: false, error: `${SOCIAL_LABELS[k]} must be text` };
    const n = normalizeSocialLink(k, v);
    if (!n.ok) return n;
    links[k] = n.url;
  }
  return { ok: true, json: JSON.stringify(links), links };
}

// ------------------------------------------------------------------ custom domain (A11)

/** Host name of the Pixora address (APP_URL), which app domains CNAME to. */
export function cnameTargetFromBase(baseUrl: string): string {
  try {
    return new URL(baseUrl).hostname.toLowerCase();
  } catch {
    return "";
  }
}

export function validateAppDomain(
  input: unknown,
  opts: { rootDomain: string; appHost: string }
): { ok: true; domain: string } | { ok: false; error: string } {
  if (typeof input !== "string") return { ok: false, error: "Domain must be text" };
  const domain = normalizeDomain(input);
  if (!domain) return { ok: true, domain: "" };
  if (!isValidDomain(domain)) return { ok: false, error: "Enter a domain like app.yourstudio.com" };
  const root = opts.rootDomain.toLowerCase();
  if (domain === root || domain.endsWith(`.${root}`)) return { ok: false, error: "Use a domain you own, not a Pixora address" };
  if (opts.appHost && domain === opts.appHost.toLowerCase()) return { ok: false, error: "That is the Pixora address itself" };
  return { ok: true, domain };
}

/** The DNS record the photographer adds at their domain provider. */
export function dnsRecordFor(domain: string, target: string): { type: "CNAME"; name: string; value: string } {
  const parts = domain.split(".");
  // app.studio.com -> name "app"; studio.co.uk style apexes keep the full name
  const name = parts.length > 2 ? parts.slice(0, -2).join(".") : "@";
  return { type: "CNAME", name, value: target };
}

/** Both spellings a visitor may type: with and without www. */
export function domainCandidates(host: string): string[] {
  const h = normalizeDomain(host);
  if (!h) return [];
  return h.startsWith("www.") ? [h, h.slice(4)] : [h, `www.${h}`];
}

// ------------------------------------------------------------------ logo + branding (A11)

/** "Made with Pixora" shows unless the plan allows removal AND the photographer switched it off. */
export function brandingVisible(planAllowsRemoval: boolean, showBranding: boolean): boolean {
  return !planAllowsRemoval || showBranding;
}

// ------------------------------------------------------------------ all settings

export interface AppDesign {
  layout: AppLayout;
  theme: AppTheme;
  fontStyle: AppFontStyle;
  coverStyle: AppCoverStyle;
  coverPhotoId: string;
  ctaLabel: string;
  ctaUrl: string;
  social: SocialLinks;
  logoUrl: string;
  showBranding: boolean;
  customDomain: string;
  photoIds: string[] | null;
}

/** Every stored setting with safe defaults, whatever the row holds. */
export function parseAppSettings(row: Partial<Record<string, unknown>>): AppDesign {
  const str = (k: string) => (typeof row[k] === "string" ? (row[k] as string) : "");
  const cta = validateCta(str("ctaLabel"), str("ctaUrl"));
  return {
    layout: parseLayout(row.layout),
    theme: parseTheme(row.theme),
    fontStyle: parseFontStyle(row.fontStyle),
    coverStyle: parseCoverStyle(row.coverStyle),
    coverPhotoId: str("coverPhotoId"),
    ctaLabel: cta.ok ? cta.label : "",
    ctaUrl: cta.ok ? cta.url : "",
    social: parseSocial(str("socialJson")),
    logoUrl: str("logoUrl"),
    showBranding: typeof row.showBranding === "boolean" ? row.showBranding : true,
    customDomain: normalizeDomain(str("customDomain")),
    photoIds: parsePhotoIds(str("photoIdsJson")),
  };
}

/** Cover photo: the app's own pick when it is still shown, else the collection cover, else the first photo. */
export function pickCover<P extends { id: string }>(photos: P[], appCoverId: string, collectionCoverId: string | null | undefined): P | undefined {
  return (
    (appCoverId ? photos.find((p) => p.id === appCoverId) : undefined) ??
    (collectionCoverId ? photos.find((p) => p.id === collectionCoverId) : undefined) ??
    photos[0]
  );
}
