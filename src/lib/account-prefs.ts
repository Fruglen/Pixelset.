// GLE-217: Workspace Profile extras (User.businessProfile JSON) and
// notification toggles (User.notificationPrefs JSON). Shared by the settings
// pages and the /api/account/profile + /api/account/notifications routes.

export const PROFILE_TEXT_FIELDS = [
  "businessEmail",
  "country",
  "address1",
  "address2",
  "city",
  "state",
  "zip",
  "phone",
  "businessHours",
  "about",
  "instagram",
  "facebook",
  "twitter",
  "linkedin",
  "youtube",
  "pinterest",
  "businessType",
  "workspaceLogoUrl",
] as const;

export type ProfileField = (typeof PROFILE_TEXT_FIELDS)[number];
export type BusinessProfile = Record<ProfileField, string>;

export const BUSINESS_TYPES = [
  "Photography",
  "Videography",
  "Photography & Videography",
  "Design",
  "Other",
];

export function readBusinessProfile(raw: unknown): BusinessProfile {
  const src = raw && typeof raw === "object" && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
  const out = {} as BusinessProfile;
  for (const k of PROFILE_TEXT_FIELDS) out[k] = typeof src[k] === "string" ? (src[k] as string) : "";
  if (!out.businessType) out.businessType = "Photography";
  return out;
}

export const EMAIL_NOTIFICATIONS = [
  { key: "invoiceOverdue", label: "An invoice is overdue" },
  { key: "newOrder", label: "I receive a new order" },
  { key: "newMessage", label: "I receive a new message" },
  { key: "contractCompleted", label: "A client completes a contract" },
  { key: "questionnaireCompleted", label: "A client completes a questionnaire" },
  { key: "newBooking", label: "A client makes a booking" },
] as const;

export const PUSH_NOTIFICATIONS = [
  { key: "messages", label: "New messages" },
  { key: "orders", label: "New orders" },
  { key: "payments", label: "New payments" },
  { key: "invoiceOverdue", label: "Invoice overdue" },
  // D12: every bell notification can now reach a phone or computer
  { key: "bookings", label: "Bookings and schedule changes" },
  { key: "documents", label: "Signed contracts, accepted quotes and forms" },
  { key: "favorites", label: "Finished favourites lists" },
  { key: "account", label: "Gallery and account alerts" },
] as const;

// Run 3 wave C: Client Gallery > Settings > Preferences > Notifications
// ("Email On" toggles). Stored under notificationPrefs.gallery.
export const GALLERY_NOTIFICATIONS = [
  { key: "newOrder", label: "New Order" },
  { key: "newComment", label: "New Comment" },
  { key: "newFavorite", label: "New Favorite" },
  { key: "newDownload", label: "New Download" },
  { key: "newRegistration", label: "New Registration" },
] as const;

export type NotificationPrefs = {
  email: Record<(typeof EMAIL_NOTIFICATIONS)[number]["key"], boolean>;
  push: Record<(typeof PUSH_NOTIFICATIONS)[number]["key"], boolean>;
  gallery: Record<(typeof GALLERY_NOTIFICATIONS)[number]["key"], boolean>;
};

/** Every toggle defaults to On; stored values override. */
export function readNotificationPrefs(raw: unknown): NotificationPrefs {
  const src = raw && typeof raw === "object" && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
  const pick = (group: unknown, keys: readonly { key: string }[]) => {
    const g = group && typeof group === "object" ? (group as Record<string, unknown>) : {};
    const out: Record<string, boolean> = {};
    for (const { key } of keys) out[key] = typeof g[key] === "boolean" ? (g[key] as boolean) : true;
    return out;
  };
  return {
    email: pick(src.email, EMAIL_NOTIFICATIONS) as NotificationPrefs["email"],
    push: pick(src.push, PUSH_NOTIFICATIONS) as NotificationPrefs["push"],
    gallery: pick(src.gallery, GALLERY_NOTIFICATIONS) as NotificationPrefs["gallery"],
  };
}

export function referralSlug(user: { galleryHomeSlug: string | null; businessName: string; name: string; id: string }): string {
  const base = user.galleryHomeSlug || user.businessName || user.name || "";
  const slug = base.replace(/[^A-Za-z0-9]+/g, "");
  return slug || user.id.slice(0, 10);
}
