import { requirePageUser } from "@/lib/auth";
import { readNotificationPrefs } from "@/lib/account-prefs";
import { NotificationSettingsClient } from "./notifications-client";

export const dynamic = "force-dynamic";

// GLE-217: Notification Settings (inventory 2e).
export default async function NotificationSettingsPage() {
  const user = (await requirePageUser());
  return <NotificationSettingsClient initial={readNotificationPrefs(user.notificationPrefs)} />;
}
