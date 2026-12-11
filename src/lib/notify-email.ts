import { db } from "./db";
import { readNotificationPrefs, type NotificationPrefs } from "./account-prefs";
import { absoluteUrl, sendMail } from "./mailer";

// P17: Settings > Notifications "Email" toggles and Client Gallery >
// Preferences "Email On" toggles now send the photographer an email.
// Every toggle defaults to on (readNotificationPrefs). Without RESEND_API_KEY
// sendMail is a no-op, so nothing changes until email is connected.

type EmailKey = keyof NotificationPrefs["email"];
type GalleryKey = keyof NotificationPrefs["gallery"];

/** Which Settings > Notifications > Email toggle covers a bell notification kind. */
export function emailKeyForKind(kind: string): EmailKey | null {
  switch (kind) {
    case "ORDER":
      return "newOrder";
    case "MESSAGE":
    case "FORM_SUBMISSION":
      return "newMessage";
    case "CONTRACT_SIGNED":
      return "contractCompleted";
    case "QUESTIONNAIRE_COMPLETED":
      return "questionnaireCompleted";
    case "BOOKING":
      return "newBooking";
    case "INVOICE_OVERDUE":
      return "invoiceOverdue";
    default:
      return null;
  }
}

/** Which gallery "Email On" toggle covers a gallery activity type. */
export function galleryKeyForActivity(type: string): GalleryKey | null {
  switch (type) {
    case "COMMENT":
      return "newComment";
    case "FAVORITE":
      return "newFavorite";
    case "DOWNLOAD":
    case "DOWNLOAD_ALL":
    case "DOWNLOAD_ZIP":
      return "newDownload";
    case "EMAIL_REGISTRATION":
      return "newRegistration";
    default:
      return null;
  }
}

export function wantsEmail(prefsRaw: unknown, kind: string): boolean {
  const key = emailKeyForKind(kind);
  return key ? readNotificationPrefs(prefsRaw).email[key] !== false : false;
}

export function wantsGalleryEmail(prefsRaw: unknown, type: string): boolean {
  const key = galleryKeyForActivity(type);
  return key ? readNotificationPrefs(prefsRaw).gallery[key] !== false : false;
}

/** Emails the photographer about a bell notification when their toggle is on. */
export async function emailNotification(userId: string, kind: string, title: string, body: string, href: string) {
  if (!emailKeyForKind(kind)) return;
  const user = await db.user.findUnique({ where: { id: userId }, select: { email: true, notificationPrefs: true } });
  if (!user || !wantsEmail(user.notificationPrefs, kind)) return;
  const link = href && href.startsWith("/") && !href.startsWith("//") ? absoluteUrl(href) : absoluteUrl("/dashboard");
  await sendMail({
    userId,
    to: user.email,
    subject: title,
    text: `${title}\n\n${body ? `${body}\n\n` : ""}Open it in Pixora: ${link}\n\nYou can turn these emails off in Settings > Notifications.`,
    pixoraBrand: true,
  });
}

const GALLERY_LABEL: Record<GalleryKey, string> = {
  newOrder: "New order",
  newComment: "New comment",
  newFavorite: "New favorite",
  newDownload: "New download",
  newRegistration: "New registration",
};

/** One email per gallery and kind every 30 minutes, so a busy client doesn't flood the inbox. */
export const GALLERY_EMAIL_WINDOW_MS = 30 * 60 * 1000;

/** Emails the photographer about gallery activity (favorites, comments, downloads, registrations). */
export async function emailGalleryActivity(collectionId: string, type: string, detail: string, clientEmail: string, now = new Date()) {
  const key = galleryKeyForActivity(type);
  if (!key) return;
  const collection = await db.collection.findUnique({
    where: { id: collectionId },
    select: { id: true, name: true, userId: true, user: { select: { email: true, notificationPrefs: true } } },
  });
  if (!collection?.user || !wantsGalleryEmail(collection.user.notificationPrefs, type)) return;
  const title = `${GALLERY_LABEL[key]} in ${collection.name}`;
  const href = `/collections/${collection.id}`;
  const recent = await db.notification.findFirst({
    where: { userId: collection.userId, title, createdAt: { gte: new Date(now.getTime() - GALLERY_EMAIL_WINDOW_MS) } },
    select: { id: true },
  });
  if (recent) return;
  const who = clientEmail ? `${clientEmail}: ` : "";
  await db.notification.create({ data: { userId: collection.userId, kind: "SYSTEM", title, body: `${who}${detail}`.slice(0, 300), href } });
  await sendMail({
    userId: collection.userId,
    to: collection.user.email,
    subject: title,
    text: `${title}\n\n${who}${detail}\n\nSee all activity: ${absoluteUrl(href)}\n\nYou can turn these emails off in Client Gallery > Settings > Preferences.`,
    pixoraBrand: true,
  });
}
