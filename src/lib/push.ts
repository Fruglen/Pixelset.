import { db } from "./db";
import { readNotificationPrefs, type NotificationPrefs } from "./account-prefs";
import { allowedPushEndpoint, generateVapidKeys, sendWebPush, validVapidKeys, type VapidKeys } from "./web-push";
import { sendApns, sendFcm, type NativeMessage } from "./native-push";

// D12: push notifications. Every bell notification (src/lib/notify.ts) is
// also sent to the photographer's browsers and phones, filtered by their
// Settings > Notifications > Push choices.

export const PUSH_PLATFORMS = ["WEB", "IOS", "ANDROID"] as const;
export type PushPlatform = (typeof PUSH_PLATFORMS)[number];
export const MAX_DEVICES_PER_USER = 20;
/** A device that failed this many sends in a row is dropped. */
export const MAX_FAILURES = 15;

type PushKey = keyof NotificationPrefs["push"];

/** Which Settings > Notifications > Push toggle covers a bell notification kind. */
export function pushKeyForKind(kind: string): PushKey {
  switch (kind) {
    case "MESSAGE":
    case "FORM_SUBMISSION":
      return "messages";
    case "ORDER":
      return "orders";
    case "INVOICE_PAID":
      return "payments";
    case "INVOICE_OVERDUE":
      return "invoiceOverdue";
    case "BOOKING":
      return "bookings";
    case "QUOTE_ACCEPTED":
    case "CONTRACT_SIGNED":
    case "QUESTIONNAIRE_COMPLETED":
      return "documents";
    case "LIST_SUBMITTED":
      return "favorites";
    default:
      return "account";
  }
}

export function wantsPush(prefsRaw: unknown, kind: string): boolean {
  return readNotificationPrefs(prefsRaw).push[pushKeyForKind(kind)] !== false;
}

/** Short enough for a lock screen. */
export function pushText(title: string, body: string) {
  const clip = (s: string, n: number) => {
    const t = s.replace(/\s+/g, " ").trim();
    return t.length > n ? `${t.slice(0, n - 1)}…` : t;
  };
  return { title: clip(title || "Pixora", 110), body: clip(body, 230) };
}

/** Links in a push open inside Pixora only. */
export function safeHref(href: string): string {
  return typeof href === "string" && href.startsWith("/") && !href.startsWith("//") ? href : "/";
}

// ---------- VAPID keys ----------

let cachedKeys: VapidKeys | null = null;

/** Env keys win; otherwise one pair is made once and kept in the database, so subscriptions survive restarts. */
export async function vapidKeys(): Promise<VapidKeys> {
  if (cachedKeys) return cachedKeys;
  const env = { publicKey: process.env.VAPID_PUBLIC_KEY || "", privateKey: process.env.VAPID_PRIVATE_KEY || "" };
  if (validVapidKeys(env)) return (cachedKeys = env);
  const row = await db.serverKey.findUnique({ where: { name: "vapid" } });
  if (row) {
    try {
      const parsed = JSON.parse(row.value);
      if (validVapidKeys(parsed)) return (cachedKeys = parsed);
    } catch {}
  }
  const fresh = generateVapidKeys();
  try {
    await db.serverKey.create({ data: { name: "vapid", value: JSON.stringify(fresh) } });
    return (cachedKeys = fresh);
  } catch {
    // Another request made the pair at the same moment: use theirs.
    const again = await db.serverKey.findUnique({ where: { name: "vapid" } });
    const parsed = again ? JSON.parse(again.value) : null;
    if (validVapidKeys(parsed)) return (cachedKeys = parsed);
    throw new Error("Could not prepare the push keys");
  }
}

export function vapidSubject(): string {
  if (process.env.VAPID_SUBJECT) return process.env.VAPID_SUBJECT;
  const base = process.env.NEXT_PUBLIC_APP_URL || process.env.APP_URL || "";
  return /^https:\/\//.test(base) ? base.replace(/\/+$/, "") : "mailto:push@example.com";
}

// ---------- sending ----------

export type DeviceSendResult = { id: string; platform: string; label: string; ok: boolean; error?: string; removed?: boolean };

type DeviceRow = { id: string; platform: string; endpoint: string; p256dh: string; auth: string; label: string; appId: string; sandbox: boolean; failures: number };

async function sendOne(d: DeviceRow, msg: NativeMessage): Promise<DeviceSendResult> {
  let ok = false;
  let gone = false;
  let error = "";
  if (d.platform === "WEB") {
    if (!allowedPushEndpoint(d.endpoint)) {
      gone = true;
      error = "Unknown push service";
    } else {
      const r = await sendWebPush(d, msg, await vapidKeys(), vapidSubject(), { topic: msg.tag, urgency: "high" });
      ok = r.ok;
      if (!r.ok) {
        gone = r.gone;
        error = r.error;
      }
    }
  } else {
    const r = d.platform === "IOS" ? await sendApns(d, msg) : await sendFcm(d, msg);
    ok = r.ok;
    if (!r.ok) {
      gone = r.gone;
      error = r.error;
    }
  }
  if (ok) {
    await db.pushDevice.update({ where: { id: d.id }, data: { failures: 0, lastSentAt: new Date() } }).catch(() => {});
    return { id: d.id, platform: d.platform, label: d.label, ok: true };
  }
  // A native device skipped because the server has no Apple/Google key is not the device's fault.
  const notSetUp = /not set up on the server/.test(error);
  if (gone || (!notSetUp && d.failures + 1 >= MAX_FAILURES)) {
    await db.pushDevice.delete({ where: { id: d.id } }).catch(() => {});
    return { id: d.id, platform: d.platform, label: d.label, ok: false, error, removed: true };
  }
  if (!notSetUp) await db.pushDevice.update({ where: { id: d.id }, data: { failures: { increment: 1 } } }).catch(() => {});
  return { id: d.id, platform: d.platform, label: d.label, ok: false, error };
}

/** Send to every device of a user. `force` skips the per-kind setting (used by the test button). */
export async function pushToUser(
  userId: string,
  n: { kind: string; title: string; body?: string; href?: string; tag?: string },
  opts: { force?: boolean } = {}
): Promise<DeviceSendResult[]> {
  const devices = await db.pushDevice.findMany({ where: { userId }, orderBy: { createdAt: "asc" } });
  if (devices.length === 0) return [];
  if (!opts.force) {
    const user = await db.user.findUnique({ where: { id: userId }, select: { notificationPrefs: true } });
    if (!user || !wantsPush(user.notificationPrefs, n.kind)) return [];
  }
  const text = pushText(n.title, n.body ?? "");
  const msg: NativeMessage = { ...text, href: safeHref(n.href ?? "/"), kind: n.kind, tag: n.tag || `${n.kind}-${Date.now()}` };
  return Promise.all(devices.map((d) => sendOne(d, msg)));
}

// ---------- registering devices ----------

export type RegisterInput = {
  platform: PushPlatform;
  endpoint: string;
  p256dh: string;
  auth: string;
  label: string;
  appId: string;
  sandbox: boolean;
};

/** Read a register call from a browser ({ endpoint, keys: { p256dh, auth } }) or a native app ({ platform, token }). */
export function parseRegister(body: Record<string, unknown>, userAgent = ""): RegisterInput | { error: string } {
  const str = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");
  const platformRaw = str(body.platform, 20).toUpperCase();
  const platform: PushPlatform = platformRaw === "IOS" || platformRaw === "ANDROID" ? platformRaw : "WEB";
  const label = str(body.label, 80) || labelFromUserAgent(userAgent, platform);
  if (platform === "WEB") {
    const endpoint = str(body.endpoint, 1000);
    const keys = (body.keys && typeof body.keys === "object" ? body.keys : {}) as Record<string, unknown>;
    const p256dh = str(keys.p256dh ?? body.p256dh, 200);
    const auth = str(keys.auth ?? body.auth, 100);
    if (!allowedPushEndpoint(endpoint)) return { error: "This browser's push service is not supported." };
    if (!/^[A-Za-z0-9_-]{80,100}$/.test(p256dh) || !/^[A-Za-z0-9_-]{16,40}$/.test(auth)) return { error: "The browser sent incomplete push keys." };
    return { platform, endpoint, p256dh, auth, label, appId: "", sandbox: false };
  }
  const token = str(body.token ?? body.endpoint, 400);
  if (platform === "IOS" && !/^[0-9a-fA-F]{64,200}$/.test(token)) return { error: "Send the Apple device token as hex in token." };
  if (platform === "ANDROID" && !/^[A-Za-z0-9_:\-]{20,400}$/.test(token)) return { error: "Send the Firebase registration token in token." };
  return { platform, endpoint: platform === "IOS" ? token.toLowerCase() : token, p256dh: "", auth: "", label, appId: str(body.appId, 200), sandbox: body.sandbox === true };
}

export function labelFromUserAgent(ua: string, platform: PushPlatform): string {
  if (platform === "IOS") return "Pixora app on iPhone or iPad";
  if (platform === "ANDROID") return "Pixora app on Android";
  const device = /iPhone/.test(ua) ? "iPhone" : /iPad/.test(ua) ? "iPad" : /Android/.test(ua) ? "Android" : /Macintosh/.test(ua) ? "Mac" : /Windows/.test(ua) ? "Windows" : /Linux/.test(ua) ? "Linux" : "";
  const browser = /Edg\//.test(ua) ? "Edge" : /Firefox\//.test(ua) ? "Firefox" : /Chrome\//.test(ua) ? "Chrome" : /Safari\//.test(ua) ? "Safari" : "";
  return [browser, device].filter(Boolean).join(" on ") || "This browser";
}

export async function registerDevice(userId: string, input: RegisterInput, opts: { keepLabel?: boolean } = {}) {
  const existing = await db.pushDevice.findUnique({ where: { endpoint: input.endpoint } });
  if (!existing) {
    const count = await db.pushDevice.count({ where: { userId } });
    if (count >= MAX_DEVICES_PER_USER) {
      // Make room by dropping the oldest device rather than refusing a new phone.
      const oldest = await db.pushDevice.findFirst({ where: { userId }, orderBy: { createdAt: "asc" } });
      if (oldest) await db.pushDevice.delete({ where: { id: oldest.id } });
    }
    return db.pushDevice.create({ data: { userId, ...input } });
  }
  // Same browser or phone signing in again (maybe as another account): it now belongs to this account.
  const label = opts.keepLabel && existing.label ? existing.label : input.label;
  return db.pushDevice.update({ where: { id: existing.id }, data: { userId, ...input, label, failures: 0 } });
}

export function publicDevice(d: { id: string; platform: string; label: string; createdAt: Date; lastSentAt: Date | null; endpoint: string }) {
  return { id: d.id, platform: d.platform, label: d.label, createdAt: d.createdAt.toISOString(), lastSentAt: d.lastSentAt ? d.lastSentAt.toISOString() : null };
}
