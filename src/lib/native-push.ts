import crypto from "crypto";
import http2 from "http2";
import { b64url } from "./web-push";

// D12: pushes to the future native Pixora apps.
// - iPhone and iPad: Apple Push Notification service (HTTP/2, token auth).
//   Needs APNS_KEY_P8 (the .p8 key text), APNS_KEY_ID, APNS_TEAM_ID and
//   APNS_BUNDLE_ID (the app's bundle id).
// - Android: Firebase Cloud Messaging HTTP v1.
//   Needs FCM_SERVICE_ACCOUNT_JSON (the Firebase service account file's JSON).
// Without those settings native devices are skipped with a clear reason;
// web push keeps working.

export type NativeMessage = { title: string; body: string; href: string; kind: string; tag: string };
export type NativeResult = { ok: true } | { ok: false; gone: boolean; error: string };

// ---------- Apple ----------

export function apnsConfigured(): boolean {
  return !!(process.env.APNS_KEY_P8 && process.env.APNS_KEY_ID && process.env.APNS_TEAM_ID && process.env.APNS_BUNDLE_ID);
}

let apnsJwt: { token: string; at: number } | null = null;

function apnsToken(nowSec = Math.floor(Date.now() / 1000)): string {
  // Apple accepts a token for an hour and refuses one refreshed more than every 20 minutes.
  if (apnsJwt && nowSec - apnsJwt.at < 45 * 60) return apnsJwt.token;
  const header = b64url(Buffer.from(JSON.stringify({ alg: "ES256", kid: process.env.APNS_KEY_ID })));
  const claims = b64url(Buffer.from(JSON.stringify({ iss: process.env.APNS_TEAM_ID, iat: nowSec })));
  const pem = (process.env.APNS_KEY_P8 || "").replace(/\\n/g, "\n");
  const sig = crypto.sign("sha256", Buffer.from(`${header}.${claims}`), { key: crypto.createPrivateKey(pem), dsaEncoding: "ieee-p1363" });
  apnsJwt = { token: `${header}.${claims}.${b64url(sig)}`, at: nowSec };
  return apnsJwt.token;
}

export function apnsBody(msg: NativeMessage) {
  return { aps: { alert: { title: msg.title, body: msg.body }, sound: "default", "thread-id": msg.kind }, href: msg.href, kind: msg.kind };
}

export async function sendApns(device: { endpoint: string; appId: string; sandbox: boolean }, msg: NativeMessage): Promise<NativeResult> {
  if (!apnsConfigured()) return { ok: false, gone: false, error: "Apple push is not set up on the server yet (APNS_* settings)." };
  if (!/^[0-9a-f]{64,200}$/i.test(device.endpoint)) return { ok: false, gone: true, error: "Not an Apple device token" };
  const host = device.sandbox ? "https://api.sandbox.push.apple.com" : "https://api.push.apple.com";
  let token: string;
  try {
    token = apnsToken();
  } catch {
    return { ok: false, gone: false, error: "The Apple push key could not be read. Check APNS_KEY_P8." };
  }
  return new Promise((resolve) => {
    const client = http2.connect(host);
    const done = (r: NativeResult) => {
      client.close();
      resolve(r);
    };
    client.on("error", (e) => done({ ok: false, gone: false, error: e.message }));
    const req = client.request({
      ":method": "POST",
      ":path": `/3/device/${device.endpoint}`,
      authorization: `bearer ${token}`,
      "apns-topic": device.appId || process.env.APNS_BUNDLE_ID || "",
      "apns-push-type": "alert",
      "apns-priority": "10",
      "apns-collapse-id": msg.tag.slice(0, 64),
      "content-type": "application/json",
    });
    let status = 0;
    let data = "";
    req.setTimeout(10_000, () => {
      req.close();
      done({ ok: false, gone: false, error: "Apple push timed out" });
    });
    req.on("response", (h) => {
      status = Number(h[":status"]) || 0;
    });
    req.on("data", (c) => (data += c));
    req.on("end", () => {
      if (status === 200) return done({ ok: true });
      let reason = "";
      try {
        reason = JSON.parse(data).reason || "";
      } catch {}
      const gone = status === 410 || reason === "BadDeviceToken" || reason === "Unregistered" || reason === "DeviceTokenNotForTopic";
      done({ ok: false, gone, error: reason || `Apple answered ${status}` });
    });
    req.on("error", (e) => done({ ok: false, gone: false, error: e.message }));
    req.end(JSON.stringify(apnsBody(msg)));
  });
}

// ---------- Google (Firebase Cloud Messaging) ----------

type ServiceAccount = { client_email: string; private_key: string; project_id: string };

export function fcmAccount(): ServiceAccount | null {
  const raw = process.env.FCM_SERVICE_ACCOUNT_JSON;
  if (!raw) return null;
  try {
    const j = JSON.parse(raw);
    if (typeof j.client_email === "string" && typeof j.private_key === "string" && typeof j.project_id === "string") return j;
  } catch {}
  return null;
}

let fcmAccess: { token: string; until: number } | null = null;

async function fcmAccessToken(sa: ServiceAccount): Promise<string> {
  const now = Math.floor(Date.now() / 1000);
  if (fcmAccess && fcmAccess.until - 60 > now) return fcmAccess.token;
  const header = b64url(Buffer.from(JSON.stringify({ alg: "RS256", typ: "JWT" })));
  const claims = b64url(
    Buffer.from(
      JSON.stringify({ iss: sa.client_email, scope: "https://www.googleapis.com/auth/firebase.messaging", aud: "https://oauth2.googleapis.com/token", iat: now, exp: now + 3600 })
    )
  );
  const sig = crypto.sign("sha256", Buffer.from(`${header}.${claims}`), crypto.createPrivateKey(sa.private_key.replace(/\\n/g, "\n")));
  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion: `${header}.${claims}.${b64url(sig)}` }),
    signal: AbortSignal.timeout(10_000),
  });
  const j = (await res.json().catch(() => ({}))) as { access_token?: string; expires_in?: number; error_description?: string };
  if (!res.ok || !j.access_token) throw new Error(j.error_description || `Google sign-in answered ${res.status}`);
  fcmAccess = { token: j.access_token, until: now + (j.expires_in ?? 3600) };
  return j.access_token;
}

export function fcmBody(token: string, msg: NativeMessage) {
  return {
    message: {
      token,
      notification: { title: msg.title, body: msg.body },
      data: { href: msg.href, kind: msg.kind, tag: msg.tag },
      android: { priority: "HIGH", notification: { tag: msg.tag, channel_id: msg.kind.toLowerCase() } },
    },
  };
}

export async function sendFcm(device: { endpoint: string }, msg: NativeMessage): Promise<NativeResult> {
  const sa = fcmAccount();
  if (!sa) return { ok: false, gone: false, error: "Android push is not set up on the server yet (FCM_SERVICE_ACCOUNT_JSON)." };
  try {
    const access = await fcmAccessToken(sa);
    const res = await fetch(`https://fcm.googleapis.com/v1/projects/${encodeURIComponent(sa.project_id)}/messages:send`, {
      method: "POST",
      headers: { Authorization: `Bearer ${access}`, "Content-Type": "application/json" },
      body: JSON.stringify(fcmBody(device.endpoint, msg)),
      signal: AbortSignal.timeout(10_000),
    });
    if (res.ok) return { ok: true };
    const j = (await res.json().catch(() => ({}))) as { error?: { status?: string; message?: string; details?: { errorCode?: string }[] } };
    const code = j.error?.details?.find((d) => d.errorCode)?.errorCode || j.error?.status || "";
    const gone = res.status === 404 || code === "UNREGISTERED" || (res.status === 400 && /registration token/i.test(j.error?.message || ""));
    return { ok: false, gone, error: j.error?.message || code || `Google answered ${res.status}` };
  } catch (e) {
    return { ok: false, gone: false, error: (e as Error).message };
  }
}
