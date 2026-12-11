import { db } from "./db";
import { domainCandidates } from "./mobile-app-design";
import { GALLERY_LIMITS, planFor } from "./plans";

// Phase 5B: /app/<slug> serves either a collection's app (shared link) or a
// per client install of it (own slug, greeting, manifest).
export async function resolveMobileApp(slug: string) {
  const include = {
    collection: { include: { photos: { where: { deletedAt: null }, orderBy: { order: "asc" as const } } } },
    user: {
      select: {
        businessName: true,
        name: true,
        brandLogoUrl: true,
        // Night build (Mobile App): the photographer's social links live on
        // their website settings and are shown inside the app too.
        website: { select: { socialInstagram: true, socialFacebook: true, socialPinterest: true } },
      },
    },
  };
  const app = await db.mobileApp.findUnique({ where: { slug }, include });
  if (app) return { app, client: null };
  const client = await db.mobileAppClient.findUnique({ where: { slug } });
  if (!client) return null;
  const parent = await db.mobileApp.findUnique({ where: { id: client.appId }, include });
  if (!parent) return null;
  return { app: parent, client };
}

export function greetingFor(client: { clientName: string; greeting: string } | null, collectionName: string): string {
  if (!client) return "";
  const first = client.clientName.split(" ")[0] || client.clientName;
  return client.greeting
    ? client.greeting.replace(/\{name\}/g, first)
    : `Welcome, ${first}. Your photos from ${collectionName} are ready.`;
}

// A11: the enabled app whose custom domain is this host (with or without www),
// on a plan that still includes custom domains. Used by the middleware lookup
// (/api/mobile-apps/host) and ready for the TLS "ask" check.
export async function mobileAppForDomain(host: string): Promise<{ slug: string } | null> {
  const cands = domainCandidates(host);
  if (!cands.length) return null;
  const app = await db.mobileApp.findFirst({ where: { customDomain: { in: cands }, enabled: true }, select: { slug: true, userId: true } });
  if (!app) return null;
  if (!GALLERY_LIMITS[(await planFor(app.userId)).gallery].customDomain) return null;
  return { slug: app.slug };
}

// Gallery build 2026-12-11 (A02 to A11): an app is a hand picked set of up to
// 200 photos with a saved look, a link button, social links and a logo.
export const APP_PHOTO_CAP = 200;
export const APP_THEMES = ["echo", "spring", "lark", "sage"] as const;
export const APP_GRIDS = ["vertical", "horizontal"] as const;
export const APP_COLORS = ["light", "dark"] as const;
export const APP_COVERS = ["full", "third", "none"] as const;

export function parseAppPhotoIds(csv: string): string[] {
  const seen = new Set<string>();
  for (const id of csv.split(",")) {
    const t = id.trim();
    if (t) seen.add(t);
  }
  return Array.from(seen).slice(0, APP_PHOTO_CAP);
}

/**
 * The photos an app shows. With a saved pick the app shows those photos in
 * the picked order (photos since deleted or made private drop out). With no
 * pick it shows the first 200 of the gallery, in gallery order.
 */
export function appPhotoSelection<T extends { id: string }>(all: T[], csv: string): T[] {
  const picked = parseAppPhotoIds(csv);
  if (picked.length === 0) return all.slice(0, APP_PHOTO_CAP);
  const byId = new Map(all.map((p) => [p.id, p]));
  const out: T[] = [];
  for (const id of picked) {
    const p = byId.get(id);
    if (p) out.push(p);
  }
  return out;
}

/** Only plain web links are kept: https, http, mailto or tel. Anything else becomes "". */
export function cleanAppLink(raw: unknown): string {
  if (typeof raw !== "string") return "";
  let v = raw.trim();
  if (!v) return "";
  if (v.length > 500) return "";
  if (/^(mailto:|tel:)/i.test(v)) return /[\s<>"']/.test(v) ? "" : v;
  if (!/^[a-z][a-z0-9+.-]*:/i.test(v)) v = `https://${v}`;
  try {
    const u = new URL(v);
    if (u.protocol !== "https:" && u.protocol !== "http:") return "";
    if (!u.hostname.includes(".")) return "";
    return u.toString();
  } catch {
    return "";
  }
}

const SOCIAL_HOST: Record<string, string> = {
  instagram: "https://www.instagram.com/",
  facebook: "https://www.facebook.com/",
  tiktok: "https://www.tiktok.com/@",
};

/** Accepts "@name", "name" or a full link and returns a safe full link, or "". */
export function socialLink(kind: "instagram" | "facebook" | "tiktok", raw: unknown): string {
  if (typeof raw !== "string") return "";
  const v = raw.trim();
  if (!v) return "";
  if (/^https?:\/\//i.test(v) || v.includes("/") || v.includes(".com")) return cleanAppLink(v);
  const handle = v.replace(/^@/, "");
  if (!/^[A-Za-z0-9._-]{1,60}$/.test(handle)) return "";
  return SOCIAL_HOST[kind] + handle;
}
