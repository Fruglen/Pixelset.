import { createHash, createHmac, randomBytes, randomInt } from "crypto";
import { safeEqual } from "./session-secret";

// P13 account build 2026-12-11: two-step sign-in with an authenticator app
// (Google Authenticator, 1Password, Authy, Microsoft Authenticator). Plain
// RFC 6238 time codes: 6 digits, 30 second steps, SHA-1, no package needed.

const B32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

export function base32Encode(buf: Buffer): string {
  let bits = 0;
  let value = 0;
  let out = "";
  for (let n = 0; n < buf.length; n++) {
    const byte = buf[n];
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      out += B32[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) out += B32[(value << (5 - bits)) & 31];
  return out;
}

export function base32Decode(text: string): Buffer {
  const clean = text.toUpperCase().replace(/[\s=-]/g, "");
  let bits = 0;
  let value = 0;
  const out: number[] = [];
  for (let n = 0; n < clean.length; n++) {
    const ch = clean[n];
    const i = B32.indexOf(ch);
    if (i < 0) throw new Error("Not base32");
    value = (value << 5) | i;
    bits += 5;
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  return Buffer.from(out);
}

/** A new 160-bit secret, base32, the form authenticator apps expect. */
export function newTotpSecret(): string {
  return base32Encode(randomBytes(20));
}

/** RFC 4226 HOTP value for one counter. */
export function hotp(secret: Buffer, counter: number, digits = 6): string {
  const msg = Buffer.alloc(8);
  msg.writeBigUInt64BE(BigInt(counter));
  const mac = createHmac("sha1", secret).update(msg).digest();
  const offset = mac[mac.length - 1] & 15;
  const code = ((mac[offset] & 127) << 24) | (mac[offset + 1] << 16) | (mac[offset + 2] << 8) | mac[offset + 3];
  return String(code % 10 ** digits).padStart(digits, "0");
}

export function totpStep(atMs = Date.now()): number {
  return Math.floor(atMs / 1000 / 30);
}

export function totpCode(secretB32: string, atMs = Date.now()): string {
  return hotp(base32Decode(secretB32), totpStep(atMs));
}

/**
 * The time step a code matches, allowing one step either side for clock
 * drift, or null. Callers refuse a step they have already accepted, so a
 * code seen over someone's shoulder can't be used a second time.
 */
export function matchTotp(secretB32: string, code: string, atMs = Date.now()): number | null {
  const digits = String(code || "").replace(/\s/g, "");
  if (!/^\d{6}$/.test(digits)) return null;
  let key: Buffer;
  try {
    key = base32Decode(secretB32);
  } catch {
    return null;
  }
  if (key.length < 10) return null;
  const now = totpStep(atMs);
  for (const step of [now, now - 1, now + 1]) {
    if (safeEqual(hotp(key, step), digits)) return step;
  }
  return null;
}

/** The otpauth:// address an authenticator app reads from the QR code. */
export function otpauthUrl(secretB32: string, accountEmail: string, issuer = "Pixora"): string {
  const label = encodeURIComponent(`${issuer}:${accountEmail}`);
  return `otpauth://totp/${label}?secret=${secretB32}&issuer=${encodeURIComponent(issuer)}&algorithm=SHA1&digits=6&period=30`;
}

// Recovery codes: ten one-time codes, shown once, stored only as hashes.
const RC_ALPHABET = "abcdefghjkmnpqrstuvwxyz23456789"; // no 0/o, 1/l/i

export function newRecoveryCodes(count = 10): string[] {
  const codes: string[] = [];
  for (let n = 0; n < count; n++) {
    let raw = "";
    for (let i = 0; i < 10; i++) raw += RC_ALPHABET[randomInt(RC_ALPHABET.length)];
    codes.push(`${raw.slice(0, 5)}-${raw.slice(5)}`);
  }
  return codes;
}

export function normalizeRecoveryCode(code: string): string {
  return String(code || "").toLowerCase().replace(/[^a-z0-9]/g, "");
}

export function hashRecoveryCode(code: string): string {
  return createHash("sha256").update(`pixora-recovery:${normalizeRecoveryCode(code)}`).digest("hex");
}

export function parseRecoveryHashes(stored: string): string[] {
  try {
    const list = JSON.parse(stored || "[]");
    return Array.isArray(list) ? list.filter((x): x is string => typeof x === "string") : [];
  } catch {
    return [];
  }
}

/** The remaining hashes after using one code, or null when the code is not one of them. */
export function useRecoveryCode(stored: string, code: string): string[] | null {
  const norm = normalizeRecoveryCode(code);
  if (norm.length !== 10) return null;
  const hashes = parseRecoveryHashes(stored);
  const h = hashRecoveryCode(norm);
  const i = hashes.findIndex((x) => safeEqual(x, h));
  if (i < 0) return null;
  return [...hashes.slice(0, i), ...hashes.slice(i + 1)];
}
