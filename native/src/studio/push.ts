// Push alerts (D12) for the studio app.
//
// The server sends straight to Apple (APNs) and Google (FCM), not through
// Expo's push service, so the phone registers its native device token:
// POST /api/push/devices { platform, token, label, appId, sandbox }
// (src/app/api/push/devices/route.ts -> src/lib/push-routes.ts, parseRegister
// in src/lib/push.ts). Permission is asked only when the photographer turns
// alerts on, never at launch.
import { useEffect, useRef } from "react";
import { Platform } from "react-native";
import Constants from "expo-constants";
import * as Device from "expo-device";
import * as Notifications from "expo-notifications";
import { api, savePushToken, savedPushToken } from "./data";
import { hrefFromNotification, pushRegisterBody } from "./logic";

export type AlertsSupport = { ok: true } | { ok: false; reason: string };

/** Expo Go can't receive Pixora's alerts (they go straight to Apple and Google). */
export function isExpoGo(): boolean {
  return Constants.appOwnership === "expo";
}

export function alertsSupport(): AlertsSupport {
  if (Platform.OS !== "ios" && Platform.OS !== "android") return { ok: false, reason: "Alerts work in the Pixora Studio app on iPhone and Android." };
  if (isExpoGo()) return { ok: false, reason: "Alerts work in the installed Pixora Studio app. Expo Go can't receive them." };
  if (!Device.isDevice) return { ok: false, reason: "Alerts need a real phone. Simulators and emulators can't receive them." };
  return { ok: true };
}

// Android: one channel per kind of alert, matching channel_id in the server's
// FCM message (src/lib/native-push.ts fcmBody: kind in lower case).
const CHANNELS: [string, string][] = [
  ["booking", "Bookings"],
  ["invoice_paid", "Payments"],
  ["message", "Messages"],
  ["form_submission", "Inquiries"],
  ["contract_signed", "Contracts"],
  ["quote_accepted", "Quotes"],
  ["questionnaire_completed", "Questionnaires"],
  ["list_submitted", "Favorites"],
  ["order", "Store orders"],
  ["system", "Account"],
];

async function ensureChannels() {
  if (Platform.OS !== "android") return;
  for (const [id, name] of CHANNELS) {
    await Notifications.setNotificationChannelAsync(id, { name, importance: Notifications.AndroidImportance.HIGH }).catch(() => null);
  }
}

function appId(): string {
  const cfg = Constants.expoConfig;
  return (Platform.OS === "ios" ? cfg?.ios?.bundleIdentifier : cfg?.android?.package) ?? "";
}

export type AlertsResult = { ok: true; serverReady: boolean } | { ok: false; message: string };

/** Ask permission, get the native token and register it with Pixora. */
export async function turnOnAlerts(): Promise<AlertsResult> {
  const support = alertsSupport();
  if (!support.ok) return { ok: false, message: support.reason };
  await ensureChannels();
  let perm = await Notifications.getPermissionsAsync();
  if (!perm.granted && perm.canAskAgain) {
    perm = await Notifications.requestPermissionsAsync({ ios: { allowAlert: true, allowBadge: true, allowSound: true } });
  }
  if (!perm.granted) {
    return { ok: false, message: "Alerts are switched off for Pixora Studio. Turn them on in your phone's Settings > Notifications, then try again." };
  }
  let token: unknown;
  try {
    token = (await Notifications.getDevicePushTokenAsync()).data;
  } catch {
    return { ok: false, message: "Your phone didn't give Pixora an alert key. Check you're online and try again." };
  }
  const body = pushRegisterBody(Platform.OS, token, { appId: appId(), sandbox: __DEV__, label: `Pixora Studio on ${Device.modelName || (Platform.OS === "ios" ? "iPhone" : "Android")}` });
  if ("error" in body) return { ok: false, message: body.error };
  const r = await api.registerPush(body);
  await savePushToken(body.token);
  const serverReady = Platform.OS === "ios" ? !!r.ready?.ios : !!r.ready?.android;
  return { ok: true, serverReady };
}

/** Stop alerts to this phone (also used when signing out). Never throws. */
export async function turnOffAlerts(): Promise<void> {
  const token = await savedPushToken();
  if (!token) return;
  await api.removePush(token).catch(() => null);
  await savePushToken(null);
}

/** On when this phone registered a token and still has permission. */
export async function alertsOn(): Promise<boolean> {
  if (!alertsSupport().ok) return false;
  const token = await savedPushToken();
  if (!token) return false;
  const perm = await Notifications.getPermissionsAsync().catch(() => null);
  return !!perm?.granted;
}

let handlerSet = false;
/** Show alerts as a banner even while the app is open. */
export function setForegroundHandler() {
  if (handlerSet || !alertsSupport().ok) return;
  handlerSet = true;
  Notifications.setNotificationHandler({
    handleNotification: async () => ({ shouldShowBanner: true, shouldShowList: true, shouldPlaySound: true, shouldSetBadge: false }),
  });
}

/** Call onHref when the photographer taps an alert (also the one that opened the app). */
export function useAlertTaps(onHref: (href: string) => void, enabled: boolean) {
  const cb = useRef(onHref);
  cb.current = onHref;
  useEffect(() => {
    if (!enabled || !alertsSupport().ok) return;
    setForegroundHandler();
    let seen: string | null = null;
    const handle = (r: Notifications.NotificationResponse | null) => {
      if (!r) return;
      const id = r.notification.request.identifier;
      if (id && id === seen) return;
      seen = id;
      const href = hrefFromNotification(r.notification as unknown as Parameters<typeof hrefFromNotification>[0]);
      if (href) cb.current(href);
    };
    Notifications.getLastNotificationResponseAsync().then(handle).catch(() => null);
    const sub = Notifications.addNotificationResponseReceivedListener(handle);
    return () => sub.remove();
  }, [enabled]);
}
