import { db } from "./db";
import { upsertContact } from "./contact-sync";

// Gallery build 2026-12-11 (G111 to G114): one list of marketing subscribers
// per photographer. People join from a gallery checkbox (registration,
// download, favorites sign-in, checkout), the gallery pop-up, or the
// standalone sign-up page. Each row keeps where they came from, which
// collections they joined in, and whether they are still subscribed.

export const SUBSCRIBER_SOURCES = ["SIGNUP_PAGE", "POPUP", "REGISTRATION", "DOWNLOAD", "FAVORITES", "CHECKOUT", "IMPORT", "WEBSITE"] as const;
export type SubscriberSource = (typeof SUBSCRIBER_SOURCES)[number];

export const SOURCE_LABELS: Record<string, string> = {
  SIGNUP_PAGE: "Sign-up page",
  POPUP: "Gallery pop-up",
  REGISTRATION: "Gallery registration",
  DOWNLOAD: "Download sign-in",
  FAVORITES: "Favorites sign-in",
  CHECKOUT: "Store checkout",
  IMPORT: "Imported",
  WEBSITE: "Website form",
  GALLERY: "Gallery",
};

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function validEmail(email: string): boolean {
  return EMAIL.test(email) && email.length <= 254;
}

export async function addSubscriber(opts: {
  userId: string;
  email: string;
  name?: string;
  source: SubscriberSource;
  collectionId?: string;
}): Promise<{ ok: boolean; error?: string }> {
  const email = opts.email.toLowerCase().trim();
  if (!validEmail(email)) return { ok: false, error: "Enter a valid email address" };
  const name = (opts.name || "").trim().slice(0, 120);
  const existing = await db.subscriber.findUnique({ where: { userId_email: { userId: opts.userId, email } } });
  const ids = new Set((existing?.collectionIds || "").split(",").filter(Boolean));
  if (opts.collectionId) ids.add(opts.collectionId);
  const collectionIds = Array.from(ids).slice(-50).join(",");
  if (existing) {
    // Joining again is a fresh opt-in, so an earlier unsubscribe is lifted.
    await db.subscriber.update({
      where: { id: existing.id },
      data: { name: name || existing.name, collectionIds, status: "SUBSCRIBED", unsubscribedAt: null, cleanedAt: null },
    });
  } else {
    await db.subscriber.create({ data: { userId: opts.userId, email, name, source: opts.source, collectionIds } });
  }
  await upsertContact(opts.userId, email, name, "GALLERY", { tag: "marketing opt in" }).catch(() => undefined);
  await db.contact.updateMany({ where: { userId: opts.userId, email, unsubscribedAt: { not: null } }, data: { unsubscribedAt: null } });
  if (opts.collectionId) {
    await db.campaignOptIn
      .upsert({
        where: { collectionId_email: { collectionId: opts.collectionId, email } },
        update: { name: name || undefined },
        create: { collectionId: opts.collectionId, email, name },
      })
      .catch(() => undefined);
  }
  return { ok: true };
}

/** Record an unsubscribe everywhere it matters. */
export async function unsubscribeEmail(userId: string, rawEmail: string): Promise<void> {
  const email = rawEmail.toLowerCase().trim();
  if (!email) return;
  await db.subscriber.updateMany({ where: { userId, email }, data: { status: "UNSUBSCRIBED", unsubscribedAt: new Date() } });
  await db.contact.updateMany({ where: { userId, email, unsubscribedAt: null }, data: { unsubscribedAt: new Date() } });
}

/** A hard delivery failure: stop mailing this address ("cleaned"). */
export async function markCleaned(userId: string, rawEmail: string): Promise<void> {
  const email = rawEmail.toLowerCase().trim();
  const existing = await db.subscriber.findUnique({ where: { userId_email: { userId, email } } });
  if (existing) {
    if (existing.status !== "UNSUBSCRIBED") await db.subscriber.update({ where: { id: existing.id }, data: { status: "CLEANED", cleanedAt: new Date() } });
  } else {
    await db.subscriber.create({ data: { userId, email, source: "IMPORT", status: "CLEANED", cleanedAt: new Date() } });
  }
}

/** Addresses that must never get a campaign: unsubscribed or cleaned. */
export async function blockedEmails(userId: string): Promise<Set<string>> {
  const [subs, contacts] = await Promise.all([
    db.subscriber.findMany({ where: { userId, status: { not: "SUBSCRIBED" } }, select: { email: true } }),
    db.contact.findMany({ where: { userId, unsubscribedAt: { not: null } }, select: { email: true } }),
  ]);
  return new Set([...subs, ...contacts].map((r) => r.email.toLowerCase().trim()).filter(Boolean));
}
