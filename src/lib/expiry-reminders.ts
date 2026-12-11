import { db } from "./db";
import { renderTemplate } from "./emails";
import { absoluteUrl, deliveryNote, sendMail } from "./mailer";
import { logActivity } from "./activity";
import { logStudioMessage } from "./studio";
import { openForOwner } from "./secret-vault";
import { notify } from "./notify";

// Phase 5B: automated gallery expiry reminders.
//
// For every collection with the expiry reminder switched on, the reminder email
// (Settings, Email Templates, "Gallery expiry reminder") goes to everyone who
// has the gallery: registered emails, invited clients and favorite list owners,
// once per expiry date, when the gallery is within its reminder window. It runs
// lazily whenever the photographer's dashboard collection pages load, the same
// no-cron pattern the app uses for automations, and can be sent on demand from
// Collection Settings. Delivery goes through the mailer: real when
// RESEND_API_KEY is set, honestly logged otherwise.

const DAY = 24 * 3600 * 1000;

export interface ReminderResult {
  collectionId: string;
  name: string;
  recipients: { email: string; delivered: boolean; error: string | null }[];
}

export async function reminderRecipients(collectionId: string): Promise<string[]> {
  const [regs, invites, lists] = await Promise.all([
    db.emailRegistration.findMany({ where: { collectionId }, select: { email: true } }),
    db.invite.findMany({ where: { collectionId }, select: { email: true } }),
    db.favoriteList.findMany({ where: { collectionId, isPreset: false }, select: { clientEmail: true } }),
  ]);
  const all = [...regs.map((r) => r.email), ...invites.map((i) => i.email), ...lists.map((l) => l.clientEmail)];
  return Array.from(new Set(all.map((e) => e.toLowerCase().trim()).filter((e) => e.includes("@"))));
}

/** Which reminder slots (1, 2, 3) are due right now and not yet sent for this expiry date. Pure, for tests. */
export function dueReminderSlots(opts: { expiresAt: Date; now: Date; days: (number | null | undefined)[]; sent: string; legacySent: boolean }): number[] {
  const left = opts.expiresAt.getTime() - opts.now.getTime();
  if (left <= 0) return [];
  const sent = new Set(opts.sent.split(",").filter(Boolean));
  if (opts.legacySent) sent.add("1");
  const due: number[] = [];
  opts.days.forEach((d, i) => {
    if (d === null || d === undefined) return;
    const slot = String(i + 1);
    if (!sent.has(slot) && left <= Math.max(0, d) * DAY) due.push(i + 1);
  });
  return due;
}

export async function sendExpiryReminder(collectionId: string): Promise<ReminderResult | null> {
  const c = await db.collection.findUnique({ where: { id: collectionId }, include: { user: true } });
  if (!c || !c.expiresAt) return null;
  const tz = c.user.timezone || "America/Chicago";
  const expiryDate = c.expiresAt.toLocaleDateString("en-US", { timeZone: tz, year: "numeric", month: "long", day: "numeric" });
  const businessName = c.user.businessName || c.user.name;
  const rendered = await renderTemplate(c.userId, "GALLERY_EXPIRY", {
    gallery_name: c.name,
    gallery_link: absoluteUrl(`/g/${c.slug}`),
    expiry_date: `${expiryDate} at 11:59 pm`,
    business_name: businessName,
  });
  // Gallery build 2026-12-11 (G36): the photographer's own note, and the PIN or
  // password when they chose to include them.
  const extras: string[] = [];
  if (c.expiryReminderText.trim()) extras.push(c.expiryReminderText.trim());
  if (c.expiryReminderIncludePassword) {
    const pw = openForOwner(c.passwordEnc);
    if (pw) extras.push(`Gallery password: ${pw}`);
  }
  if (c.expiryReminderIncludePin && c.pinEnabled) {
    const pin = openForOwner(c.downloadPinEnc);
    if (pin) extras.push(`Download PIN: ${pin}`);
  }
  if (extras.length) rendered.body = `${rendered.body}\n\n${extras.join("\n")}`;
  const recipients = await reminderRecipients(c.id);
  const results: ReminderResult["recipients"] = [];
  for (const email of recipients) {
    const mail = await sendMail({ userId: c.userId, to: email, subject: rendered.subject, text: rendered.body });
    results.push({ email, delivered: mail.sent, error: mail.error ?? null });
    await logActivity(c.id, "EXPIRY_REMINDER", `Expiry reminder to ${email} (${deliveryNote(mail)})`, email);
    await logStudioMessage(c.userId, {
      kind: "EMAIL",
      email,
      subject: rendered.subject,
      body: rendered.body,
      meta: `Gallery expiry reminder · ${deliveryNote(mail)}`,
    });
  }
  if (results.length > 0) await db.collection.update({ where: { id: c.id }, data: { expiryReminderSentAt: new Date() } });
  return { collectionId: c.id, name: c.name, recipients: results };
}

/**
 * Send every reminder that is due for this photographer (idempotent per expiry
 * date and per reminder slot). Up to three reminders per collection. Also tells
 * the photographer once when a collection is within a week of expiring (G37).
 */
export async function processExpiryReminders(userId: string): Promise<ReminderResult[]> {
  const now = new Date();
  const out: ReminderResult[] = [];
  const due = await db.collection.findMany({
    where: { userId, expiryReminder: true, expiresAt: { gt: now } },
    select: { id: true, expiresAt: true, expiryReminderDays: true, expiryReminderDays2: true, expiryReminderDays3: true, expiryRemindersSent: true, expiryReminderSentAt: true },
  });
  for (const c of due) {
    const slots = dueReminderSlots({
      expiresAt: c.expiresAt!,
      now,
      days: [c.expiryReminderDays, c.expiryReminderDays2, c.expiryReminderDays3],
      sent: c.expiryRemindersSent,
      legacySent: !!c.expiryReminderSentAt && c.expiryRemindersSent === "",
    });
    if (slots.length === 0) continue;
    // Several slots falling due together still send one email.
    const r = await sendExpiryReminder(c.id);
    const sent = new Set(c.expiryRemindersSent.split(",").filter(Boolean));
    if (c.expiryReminderSentAt && c.expiryRemindersSent === "") sent.add("1");
    slots.forEach((n) => sent.add(String(n)));
    await db.collection.update({ where: { id: c.id }, data: { expiryRemindersSent: Array.from(sent).sort().join(",") } });
    if (r) out.push(r);
  }

  // G37: a heads-up for the photographer, once per expiry date.
  const soon = await db.collection.findMany({
    where: { userId, expiryOwnerNotifiedAt: null, expiresAt: { gt: now, lt: new Date(now.getTime() + OWNER_NOTICE_DAYS * DAY) } },
    select: { id: true, name: true, expiresAt: true },
  });
  for (const c of soon) {
    const days = Math.max(1, Math.ceil((c.expiresAt!.getTime() - now.getTime()) / DAY));
    await notify(userId, "SYSTEM", `“${c.name}” expires in ${days} day${days === 1 ? "" : "s"}`, "Open its settings to extend the date or leave it to expire.", `/collections/${c.id}/settings`);
    await db.collection.update({ where: { id: c.id }, data: { expiryOwnerNotifiedAt: new Date() } });
  }
  return out;
}

export const OWNER_NOTICE_DAYS = 7;

/** Collections of this photographer that expire within the notice window (for the dashboard banner). */
export async function expiringSoon(userId: string) {
  const now = new Date();
  return db.collection.findMany({
    where: { userId, expiresAt: { gt: now, lt: new Date(now.getTime() + OWNER_NOTICE_DAYS * DAY) } },
    orderBy: { expiresAt: "asc" },
    select: { id: true, name: true, expiresAt: true },
  });
}
