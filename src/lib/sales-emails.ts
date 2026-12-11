import { createHmac, timingSafeEqual } from "node:crypto";
import { db } from "./db";
import { renderTemplate } from "./emails";
import { absoluteUrl, deliveryNote, sendMail } from "./mailer";
import { logActivity } from "./activity";
import { logStudioMessage } from "./studio";
import { reminderRecipients } from "./expiry-reminders";

// Complaint fix 1 (Dec 11 2026): automatic sales emails after delivery.
//
// Photographers said the old way left money on the table: a gallery went out
// and nobody reminded the client to order prints. Every collection now sends a
// short series on its own, switched on by default (Collection Settings, General,
// "Sales emails after delivery"):
//
//   1. Favorites nudge, 3 days after the gallery is published.
//   2. Print offer, 10 days after, only when the gallery's store is on.
//   3. Last chance, 5 days before the gallery expires, or 25 days after
//      publishing when it never expires.
//
// The wording lives in Settings, Email Templates (GALLERY_SALES_1/2/3) so the
// photographer can rewrite it. Recipients are the people who have the gallery
// (the same list the expiry reminder uses). Anyone who unsubscribed from the
// photographer's emails is skipped, and every email carries its own one-click
// unsubscribe link. A step is sent once per collection. Steps that fell due
// more than a week ago are marked done without sending, so switching the
// feature on never floods old clients. It runs from the gallery cron and
// whenever the photographer opens their collection pages.

const DAY = 24 * 3600 * 1000;
export const SALES_STEP_KEYS = ["GALLERY_SALES_1", "GALLERY_SALES_2", "GALLERY_SALES_3"] as const;
export const SALES_STEP_LABELS = ["Favorites nudge", "Print offer", "Last chance"] as const;
const STALE_AFTER = 7 * DAY;

/** When each step is due for a collection (null when it does not apply). Pure, for tests. */
export function salesStepDueDates(opts: { publishedAt: Date; expiresAt: Date | null; storeOn: boolean }): (Date | null)[] {
  const p = opts.publishedAt.getTime();
  const step1 = new Date(p + 3 * DAY);
  const step2 = opts.storeOn ? new Date(p + 10 * DAY) : null;
  let step3: Date | null = opts.expiresAt ? new Date(opts.expiresAt.getTime() - 5 * DAY) : new Date(p + 25 * DAY);
  // A gallery that expires very soon after publishing gets its last chance no
  // earlier than the day after the favorites nudge.
  if (step3 && step3.getTime() <= step1.getTime()) step3 = opts.expiresAt && opts.expiresAt.getTime() > step1.getTime() + DAY ? new Date(step1.getTime() + DAY) : null;
  return [step1, step2, step3];
}

/** Which steps to send now and which to mark done without sending. Pure, for tests. */
export function dueSalesSteps(opts: {
  publishedAt: Date;
  expiresAt: Date | null;
  storeOn: boolean;
  sent: string;
  now: Date;
}): { send: number[]; skip: number[] } {
  const sent = new Set(opts.sent.split(",").filter(Boolean));
  const dates = salesStepDueDates(opts);
  const send: number[] = [];
  const skip: number[] = [];
  if (opts.expiresAt && opts.expiresAt.getTime() <= opts.now.getTime()) return { send, skip };
  dates.forEach((d, i) => {
    const n = i + 1;
    if (!d || sent.has(String(n)) || d.getTime() > opts.now.getTime()) return;
    if (opts.now.getTime() - d.getTime() > STALE_AFTER) skip.push(n);
    else send.push(n);
  });
  // Two steps falling due together (a long gap between runs) send only the later one.
  while (send.length > 1) skip.push(send.shift()!);
  return { send, skip };
}

function secret(): string {
  return process.env.SESSION_SECRET || "pixora-dev-secret";
}

/** A signature that lets one address unsubscribe from one photographer's emails. */
export function unsubscribeSig(userId: string, email: string): string {
  return createHmac("sha256", secret()).update(`unsub:${userId}:${email.trim().toLowerCase()}`).digest("hex").slice(0, 32);
}

export function checkUnsubscribeSig(userId: string, email: string, sig: string): boolean {
  if (!/^[0-9a-f]{32}$/.test(sig)) return false;
  const want = Buffer.from(unsubscribeSig(userId, email));
  const got = Buffer.from(sig);
  return want.length === got.length && timingSafeEqual(want, got);
}

export function salesUnsubscribeUrl(userId: string, email: string): string {
  const e = email.trim().toLowerCase();
  return absoluteUrl(`/unsubscribe?u=${encodeURIComponent(userId)}&e=${encodeURIComponent(e)}&s=${unsubscribeSig(userId, e)}`);
}

async function optedOut(userId: string, emails: string[]): Promise<Set<string>> {
  if (!emails.length) return new Set();
  const [subs, contacts] = await Promise.all([
    db.subscriber.findMany({ where: { userId, email: { in: emails }, status: { in: ["UNSUBSCRIBED", "CLEANED"] } }, select: { email: true } }),
    db.contact.findMany({ where: { userId, email: { in: emails }, unsubscribedAt: { not: null } }, select: { email: true } }),
  ]);
  return new Set([...subs, ...contacts].map((r) => r.email.toLowerCase()));
}

export interface SalesEmailResult {
  collectionId: string;
  step: number;
  recipients: { email: string; delivered: boolean; error: string | null }[];
}

/** Send one step of the series for one collection, now. */
export async function sendSalesStep(collectionId: string, step: number): Promise<SalesEmailResult | null> {
  if (step < 1 || step > 3) return null;
  const c = await db.collection.findUnique({ where: { id: collectionId }, include: { user: true } });
  if (!c) return null;
  const tz = c.user.timezone || "America/Chicago";
  const business = c.user.businessName || c.user.name;
  const link = absoluteUrl(`/g/${c.slug}`);
  const expiry = c.expiresAt ? c.expiresAt.toLocaleDateString("en-US", { timeZone: tz, month: "long", day: "numeric" }) : "";
  const all = await reminderRecipients(c.id);
  const skip = await optedOut(c.userId, all);
  const results: SalesEmailResult["recipients"] = [];
  for (const email of all.filter((e) => !skip.has(e))) {
    const rendered = await renderTemplate(c.userId, SALES_STEP_KEYS[step - 1], {
      gallery_name: c.name,
      gallery_link: link,
      store_link: link,
      open_until: expiry ? ` The gallery is open until ${expiry}.` : " ",
      business_name: business,
    });
    const unsub = salesUnsubscribeUrl(c.userId, email);
    const text = `${rendered.body}\n\nDon't want these emails? Unsubscribe: ${unsub}`;
    const mail = await sendMail({ userId: c.userId, to: email, subject: rendered.subject, text });
    results.push({ email, delivered: mail.sent, error: mail.error ?? null });
    await logActivity(c.id, "SALES_EMAIL", `${SALES_STEP_LABELS[step - 1]} email to ${email} (${deliveryNote(mail)})`, email);
    await logStudioMessage(c.userId, {
      kind: "EMAIL",
      email,
      subject: rendered.subject,
      body: text,
      meta: `Sales email: ${SALES_STEP_LABELS[step - 1]} · ${deliveryNote(mail)}`,
      read: true,
    });
  }
  return { collectionId: c.id, step, recipients: results };
}

/** Send every sales email that is due for this photographer. Safe to call often. */
export async function processSalesEmails(userId: string, now = new Date()): Promise<SalesEmailResult[]> {
  const out: SalesEmailResult[] = [];
  const cols = await db.collection.findMany({
    where: {
      userId,
      salesEmails: true,
      status: "PUBLISHED",
      publishedAt: { not: null, gt: new Date(now.getTime() - 90 * DAY) },
      OR: [{ expiresAt: null }, { expiresAt: { gt: now } }],
    },
    select: { id: true, publishedAt: true, expiresAt: true, salesEmailsSent: true, storeEnabled: true, priceSheetId: true },
  });
  for (const c of cols) {
    const { send, skip } = dueSalesSteps({
      publishedAt: c.publishedAt!,
      expiresAt: c.expiresAt,
      storeOn: c.storeEnabled && !!c.priceSheetId,
      sent: c.salesEmailsSent,
      now,
    });
    if (!send.length && !skip.length) continue;
    // Mark first, so two overlapping runs never send the same step twice.
    const done = new Set(c.salesEmailsSent.split(",").filter(Boolean));
    [...send, ...skip].forEach((n) => done.add(String(n)));
    const claimed = await db.collection.updateMany({
      where: { id: c.id, salesEmailsSent: c.salesEmailsSent },
      data: { salesEmailsSent: Array.from(done).sort().join(",") },
    });
    if (claimed.count === 0) continue;
    for (const n of send) {
      const r = await sendSalesStep(c.id, n);
      if (r) out.push(r);
    }
  }
  return out;
}

/** For Collection Settings: each step's due date and whether it went. */
export function salesSchedule(c: { publishedAt: Date | null; expiresAt: Date | null; storeOn: boolean; sent: string }) {
  const sent = new Set(c.sent.split(",").filter(Boolean));
  const dates = c.publishedAt ? salesStepDueDates({ publishedAt: c.publishedAt, expiresAt: c.expiresAt, storeOn: c.storeOn }) : [null, null, null];
  return SALES_STEP_LABELS.map((label, i) => ({ step: i + 1, label, due: dates[i] ? dates[i]!.toISOString() : null, done: sent.has(String(i + 1)), applies: !!c.publishedAt ? !!dates[i] : i !== 1 || c.storeOn }));
}
