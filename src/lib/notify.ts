import { db } from "./db";
import { pushToUser } from "./push";
import { emailNotification } from "./notify-email";

// Phase 5B: in-app notification feed (header bell + unread count).
// Fed by bookings, quote acceptances, invoice payments, contract signatures,
// questionnaire completions, submitted favorite lists, and store orders.

export type NotificationKind =
  | "BOOKING"
  | "QUOTE_ACCEPTED"
  | "INVOICE_PAID"
  | "INVOICE_OVERDUE"
  | "CONTRACT_SIGNED"
  | "QUESTIONNAIRE_COMPLETED"
  | "LIST_SUBMITTED"
  | "ORDER"
  | "FORM_SUBMISSION"
  | "MESSAGE"
  | "SYSTEM";

export async function notify(
  userId: string,
  kind: NotificationKind,
  title: string,
  body = "",
  href = ""
) {
  try {
    await db.notification.create({ data: { userId, kind, title, body, href } });
  } catch {
    // Notifications never break the action that produced them.
  }
  // D12: the same alert goes to the photographer's browsers and phones.
  // Not awaited: a slow push service never delays the booking or payment.
  void pushToUser(userId, { kind, title, body, href }).catch(() => {});
  // P17: and an email, when the matching Settings > Notifications toggle is on.
  void emailNotification(userId, kind, title, body, href).catch(() => {});
}
