import crypto from "crypto";

// D12: standard Web Push with no outside package.
// - Payload encryption: RFC 8291 (aes128gcm content coding, RFC 8188).
// - Server identification: RFC 8292 VAPID (ES256 JWT).
// Works with Chrome, Edge, Firefox and Safari (iPhone and iPad once the app is
// added to the Home Screen, iOS 16.4 and later).

export function b64url(buf: Buffer | Uint8Array): string {
  return Buffer.from(buf).toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function fromB64url(s: string): Buffer {
  return Buffer.from(s.replace(/-/g, "+").replace(/_/g, "/"), "base64");
}

export type VapidKeys = { publicKey: string; privateKey: string }; // base64url: 65-byte point, 32-byte scalar

export function generateVapidKeys(): VapidKeys {
  const { publicKey, privateKey } = crypto.generateKeyPairSync("ec", { namedCurve: "prime256v1" });
  const pub = publicKey.export({ format: "jwk" });
  const priv = privateKey.export({ format: "jwk" });
  const point = Buffer.concat([Buffer.from([4]), fromB64url(pub.x as string), fromB64url(pub.y as string)]);
  return { publicKey: b64url(point), privateKey: priv.d as string };
}

export function validVapidKeys(k: Partial<VapidKeys> | null | undefined): k is VapidKeys {
  if (!k || typeof k.publicKey !== "string" || typeof k.privateKey !== "string") return false;
  try {
    return fromB64url(k.publicKey).length === 65 && fromB64url(k.privateKey).length === 32;
  } catch {
    return false;
  }
}

function hmac(key: Buffer, data: Buffer): Buffer {
  return crypto.createHmac("sha256", key).update(data).digest();
}

/** VAPID Authorization header value for one push service origin. */
export function vapidAuthorization(endpoint: string, keys: VapidKeys, subject: string, nowSec = Math.floor(Date.now() / 1000)): string {
  const aud = new URL(endpoint).origin;
  const header = b64url(Buffer.from(JSON.stringify({ typ: "JWT", alg: "ES256" })));
  const claims = b64url(Buffer.from(JSON.stringify({ aud, exp: nowSec + 12 * 3600, sub: subject })));
  const point = fromB64url(keys.publicKey);
  const key = crypto.createPrivateKey({
    key: { kty: "EC", crv: "P-256", x: b64url(point.subarray(1, 33)), y: b64url(point.subarray(33, 65)), d: keys.privateKey },
    format: "jwk",
  });
  const sig = crypto.sign("sha256", Buffer.from(`${header}.${claims}`), { key, dsaEncoding: "ieee-p1363" });
  return `vapid t=${header}.${claims}.${b64url(sig)}, k=${keys.publicKey}`;
}

/**
 * Encrypt one push message for a browser subscription (RFC 8291).
 * `salt` and `serverKeys` are only passed by tests; normal calls make fresh ones.
 */
export function encryptPayload(
  payload: Buffer,
  p256dh: string,
  authSecret: string,
  opts: { salt?: Buffer; serverKeys?: crypto.ECDH } = {}
): Buffer {
  const uaPublic = fromB64url(p256dh);
  const auth = fromB64url(authSecret);
  if (uaPublic.length !== 65 || auth.length < 16) throw new Error("Bad browser push keys");
  const ecdh = opts.serverKeys ?? crypto.createECDH("prime256v1");
  if (!opts.serverKeys) ecdh.generateKeys();
  const asPublic = ecdh.getPublicKey();
  const shared = ecdh.computeSecret(uaPublic);
  const salt = opts.salt ?? crypto.randomBytes(16);

  const prkKey = hmac(auth, shared);
  const keyInfo = Buffer.concat([Buffer.from("WebPush: info\0"), uaPublic, asPublic, Buffer.from([1])]);
  const ikm = hmac(prkKey, keyInfo);
  const prk = hmac(salt, ikm);
  const cek = hmac(prk, Buffer.from("Content-Encoding: aes128gcm\0\x01", "binary")).subarray(0, 16);
  const nonce = hmac(prk, Buffer.from("Content-Encoding: nonce\0\x01", "binary")).subarray(0, 12);

  const cipher = crypto.createCipheriv("aes-128-gcm", cek, nonce);
  const body = Buffer.concat([cipher.update(Buffer.concat([payload, Buffer.from([2])])), cipher.final(), cipher.getAuthTag()]);
  const rs = Buffer.alloc(4);
  rs.writeUInt32BE(4096);
  return Buffer.concat([salt, rs, Buffer.from([asPublic.length]), asPublic, body]);
}

/** Receiver side of RFC 8291, used by tests to prove the encryption round-trips. */
export function decryptPayload(message: Buffer, receiver: crypto.ECDH, authSecret: Buffer): Buffer {
  const salt = message.subarray(0, 16);
  const idlen = message[20];
  const asPublic = message.subarray(21, 21 + idlen);
  const body = message.subarray(21 + idlen);
  const uaPublic = receiver.getPublicKey();
  const shared = receiver.computeSecret(asPublic);
  const prkKey = hmac(authSecret, shared);
  const ikm = hmac(prkKey, Buffer.concat([Buffer.from("WebPush: info\0"), uaPublic, asPublic, Buffer.from([1])]));
  const prk = hmac(salt, ikm);
  const cek = hmac(prk, Buffer.from("Content-Encoding: aes128gcm\0\x01", "binary")).subarray(0, 16);
  const nonce = hmac(prk, Buffer.from("Content-Encoding: nonce\0\x01", "binary")).subarray(0, 12);
  const decipher = crypto.createDecipheriv("aes-128-gcm", cek, nonce);
  decipher.setAuthTag(body.subarray(body.length - 16));
  const plain = Buffer.concat([decipher.update(body.subarray(0, body.length - 16)), decipher.final()]);
  const end = plain.lastIndexOf(2);
  return plain.subarray(0, end);
}

export type WebPushResult = { ok: true; status: number } | { ok: false; status: number; gone: boolean; error: string };

/** Send one encrypted message. `gone` means the subscription no longer exists and should be removed. */
export async function sendWebPush(
  sub: { endpoint: string; p256dh: string; auth: string },
  payload: unknown,
  keys: VapidKeys,
  subject: string,
  opts: { ttlSec?: number; urgency?: "very-low" | "low" | "normal" | "high"; topic?: string } = {}
): Promise<WebPushResult> {
  let body: Buffer;
  try {
    body = encryptPayload(Buffer.from(JSON.stringify(payload)), sub.p256dh, sub.auth);
  } catch (e) {
    return { ok: false, status: 0, gone: true, error: (e as Error).message };
  }
  const headers: Record<string, string> = {
    "Content-Type": "application/octet-stream",
    "Content-Encoding": "aes128gcm",
    TTL: String(opts.ttlSec ?? 24 * 3600),
    Urgency: opts.urgency ?? "normal",
    Authorization: vapidAuthorization(sub.endpoint, keys, subject),
  };
  if (opts.topic) headers.Topic = opts.topic.replace(/[^A-Za-z0-9_-]/g, "").slice(0, 32);
  try {
    const res = await fetch(sub.endpoint, { method: "POST", headers, body: new Uint8Array(body), signal: AbortSignal.timeout(10_000) });
    if (res.ok) return { ok: true, status: res.status };
    const text = (await res.text().catch(() => "")).slice(0, 200);
    return { ok: false, status: res.status, gone: res.status === 404 || res.status === 410, error: text || `Push service answered ${res.status}` };
  } catch (e) {
    return { ok: false, status: 0, gone: false, error: (e as Error).message };
  }
}

/** Only real push services may be posted to, so a stored endpoint can never point the server at an internal address. */
export function allowedPushEndpoint(endpoint: string): boolean {
  let u: URL;
  try {
    u = new URL(endpoint);
  } catch {
    return false;
  }
  if (u.protocol !== "https:" || u.port) return false;
  const h = u.hostname.toLowerCase();
  return (
    h === "fcm.googleapis.com" ||
    h === "android.googleapis.com" ||
    h.endsWith(".push.services.mozilla.com") ||
    h === "updates.push.services.mozilla.com" ||
    h.endsWith(".notify.windows.com") ||
    h.endsWith(".push.apple.com") ||
    h === "web.push.apple.com"
  );
}
