// Plans build 2026-12-11 (P18): the studio's own terms, privacy note and
// refund policy, written once in Settings and shown on every gallery.
// Stored as JSON on User.galleryPolicies.

export interface GalleryPolicies {
  terms: string;
  privacy: string;
  refunds: string;
  /** Clients must tick "I agree" before paying in the gallery store. */
  requireAccept: boolean;
}

export const POLICY_MAX = 20000;
export const EMPTY_POLICIES: GalleryPolicies = { terms: "", privacy: "", refunds: "", requireAccept: false };

function text(v: unknown): string {
  return typeof v === "string" ? v.replace(/\r\n/g, "\n").trim().slice(0, POLICY_MAX) : "";
}

export function parsePolicies(raw: unknown): GalleryPolicies {
  let o: Record<string, unknown> = {};
  if (raw && typeof raw === "object" && !Array.isArray(raw)) o = raw as Record<string, unknown>;
  else if (typeof raw === "string") {
    try {
      const p = JSON.parse(raw);
      if (p && typeof p === "object") o = p;
    } catch {
      /* empty */
    }
  }
  const out = { terms: text(o.terms), privacy: text(o.privacy), refunds: text(o.refunds), requireAccept: o.requireAccept === true };
  if (!hasPolicies(out)) out.requireAccept = false;
  return out;
}

export function hasPolicies(p: Pick<GalleryPolicies, "terms" | "privacy" | "refunds">): boolean {
  return Boolean(p.terms || p.privacy || p.refunds);
}

/** Which sections exist, for the gallery footer links. */
export function policySections(p: GalleryPolicies): ("terms" | "privacy" | "refunds")[] {
  return (["terms", "privacy", "refunds"] as const).filter((k) => p[k]);
}

/** Plain starting text a photographer can edit. {studio} is replaced with the business name. */
export function starterPolicies(studio: string): Pick<GalleryPolicies, "terms" | "privacy" | "refunds"> {
  const s = studio || "the studio";
  return {
    terms: `These photos were made by ${s} and are protected by copyright.\n\nYou may download and share them for personal use. Please do not edit them, remove a watermark, sell them or enter them in competitions without written permission.\n\nPrints and products ordered here are made to order.`,
    privacy: `${s} keeps your name and email address so you can open this gallery, save favourites and receive your order. They are never sold or passed on for advertising.\n\nAsk at any time for a copy of what is held about you, or for it to be deleted.`,
    refunds: `Prints and products are made to order, so they cannot be returned if you change your mind.\n\nIf something arrives damaged or is not what you ordered, tell ${s} within 14 days with a photo of the problem and it will be reprinted or refunded.\n\nDigital downloads cannot be refunded once they have been downloaded.`,
  };
}
