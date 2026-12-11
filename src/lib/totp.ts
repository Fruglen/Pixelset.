import { createHash, createHmac, randomBytes } from "crypto";
import { cookies } from "next/headers";
import { db } from "./db";
import { SESSION_SECRET, safeEqual } from "./session-secret";
import { SECURE_COOKIES } from "./cookie-flags";
import { openForOwner, sealForOwner } from "./secret-vault";

// Plans build 2026-12-11 (P13): two-step sign-in with an authenticator app.
// Standard time-based codes (RFC 6238: SHA-1, 6 digits, 30 seconds), made
// with Node's own crypto, so any authenticator app works and no extra
// package is needed. The secret is stored encrypted; recovery codes are
// stored only as hashes and each works once.

const ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
const STEP_SECONDS = 30;
const DIGITS = 6;

export function base32Encode(buf: Buffer): string {
  let bits = 0;
  let value = 0;
  let out = "";
  for (const byte of Array.from(buf)) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      out += ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) out += ALPHABET[(value << (5 - bits)) & 31];
  return out;
}

export function base32Decode(text: string): Buffer {
  const clean = text.toUpperCase().replace(/[^A-Z2-7]/g, "");
  let bits = 0;
  let value = 0;
  const out: number[] = [];
  for (const ch of clean) {
    value = (value << 5) | ALPHABET.indexOf(ch);
    bits += 5;
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  return Buffer.from(out);
}

export function newTotpSecret(): string {
  return base32Encode(randomBytes(20));
}

/** The code for one 30-second step. */
export function totpCode(secret: string, step: number): string {
  const counter = Buffer.alloc(8);
  counter.writeUInt32BE(Math.floor(step / 0x100000000), 0);
  counter.writeUInt32BE(step >>> 0, 4);
  const mac = createHmac("sha1", base32Decode(secret)).update(counter).digest();
  const offset = mac[mac.length - 1] & 15;
  const bin = ((mac[offset] & 127) << 24) | (mac[offset + 1] << 16) | (mac[offset + 2] << 8) | mac[offset + 3];
  return String(bin % 10 ** DIGITS).padStart(DIGITS, "0");
}

export const stepAt = (ms: number) => Math.floor(ms / 1000 / STEP_SECONDS);

/**
 * The step a code belongs to, or -1. One step either side is accepted for
 * clocks that are slightly off; a step at or before `after` is refused so a
 * code cannot be used twice.
 */
export function matchTotp(secret: string, code: string, nowMs = Date.now(), after = -1): number {
  const clean = code.replace(/\s+/g, "");
  if (!/^\d{6}$/.test(clean) || !secret) return -1;
  const now = stepAt(nowMs);
  for (const step of [now, now - 1, now + 1]) {
    if (step > after && safeEqual(totpCode(secret, step), clean)) return step;
  }
  return -1;
}

export function otpauthUri(secret: string, account: string, issuer = "Pixora"): string {
  return `otpauth://totp/${encodeURIComponent(`${issuer}:${account}`)}?secret=${secret}&issuer=${encodeURIComponent(issuer)}&algorithm=SHA1&digits=${DIGITS}&period=${STEP_SECONDS}`;
}

// ---------------------------------------------------------------- recovery codes

const hashCode = (code: string) => createHash("sha256").update(`pixora-recovery:${code.toLowerCase().replace(/[^a-z0-9]/g, "")}`).digest("hex");

export function newRecoveryCodes(n = 10): string[] {
  const letters = "abcdefghjkmnpqrstuvwxyz23456789";
  return Array.from({ length: n }, () => {
    const raw = Array.from(randomBytes(10), (b) => letters[b % letters.length]).join("");
    return `${raw.slice(0, 5)}-${raw.slice(5)}`;
  });
}

interface TotpState {
  codes: string[]; // hashes of unused recovery codes
  last: number; // last accepted step
}

function readState(raw: string): TotpState {
  try {
    const v = JSON.parse(raw || "{}");
    if (Array.isArray(v)) return { codes: v.filter((x) => typeof x === "string"), last: -1 };
    return { codes: Array.isArray(v.codes) ? v.codes.filter((x: unknown) => typeof x === "string") : [], last: typeof v.last === "number" ? v.last : -1 };
  } catch {
    return { codes: [], last: -1 };
  }
}

export function recoveryCodesLeft(raw: string): number {
  return readState(raw).codes.length;
}

/** Start setup: a fresh secret, saved but not switched on until a code proves it works. */
export async function startTotpSetup(userId: string, email: string) {
  const secret = newTotpSecret();
  await db.user.update({ where: { id: userId }, data: { totpSecret: sealForOwner(secret), totpEnabledAt: null, totpRecovery: "[]" } });
  return { secret, uri: otpauthUri(secret, email) };
}

/** Finish setup with the first code. Returns the recovery codes, shown once. */
export async function enableTotp(userId: string, code: string): Promise<{ recovery: string[] } | { error: string }> {
  const user = await db.user.findUnique({ where: { id: userId }, select: { totpSecret: true, totpEnabledAt: true } });
  if (!user || !user.totpSecret) return { error: "Start the setup again." };
  if (user.totpEnabledAt) return { error: "Two-step sign-in is already on." };
  const step = matchTotp(openForOwner(user.totpSecret), code);
  if (step < 0) return { error: "That code is not right. Check the time on your phone and enter the newest code." };
  const recovery = newRecoveryCodes();
  await db.user.update({ where: { id: userId }, data: { totpEnabledAt: new Date(), totpRecovery: JSON.stringify({ codes: recovery.map(hashCode), last: step }) } });
  return { recovery };
}

/** Check a sign-in code: an authenticator code, or a recovery code (used up when accepted). */
export async function checkSecondStep(userId: string, code: string): Promise<{ ok: boolean; usedRecovery?: boolean; recoveryLeft?: number }> {
  const user = await db.user.findUnique({ where: { id: userId }, select: { totpSecret: true, totpEnabledAt: true, totpRecovery: true } });
  if (!user || !user.totpEnabledAt) return { ok: false };
  const state = readState(user.totpRecovery);
  const step = matchTotp(openForOwner(user.totpSecret), code, Date.now(), state.last);
  if (step >= 0) {
    await db.user.update({ where: { id: userId }, data: { totpRecovery: JSON.stringify({ ...state, last: step }) } });
    return { ok: true };
  }
  const hashed = hashCode(code);
  if (code.replace(/[^a-z0-9]/gi, "").length === 10 && state.codes.includes(hashed)) {
    const codes = state.codes.filter((c) => c !== hashed);
    // Only one caller can spend a recovery code.
    const won = await db.user.updateMany({ where: { id: userId, totpRecovery: user.totpRecovery }, data: { totpRecovery: JSON.stringify({ ...state, codes }) } });
    if (won.count === 1) return { ok: true, usedRecovery: true, recoveryLeft: codes.length };
  }
  return { ok: false };
}

export async function regenerateRecovery(userId: string): Promise<string[]> {
  const user = await db.user.findUnique({ where: { id: userId }, select: { totpRecovery: true } });
  const state = readState(user?.totpRecovery ?? "");
  const recovery = newRecoveryCodes();
  await db.user.update({ where: { id: userId }, data: { totpRecovery: JSON.stringify({ ...state, codes: recovery.map(hashCode) }) } });
  return recovery;
}

export async function disableTotp(userId: string) {
  await db.user.update({ where: { id: userId }, data: { totpSecret: "", totpEnabledAt: null, totpRecovery: "[]" } });
}

// ---------------------------------------------------------------- the wait between password and code

// After the password (or Apple) step, a short-lived signed cookie remembers
// who is half way through signing in. It is not a session: it opens nothing
// until the code is right.
export const PENDING_COOKIE = "pxl_2step";
const PENDING_MINUTES = 10;

const sign = (body: string) => createHmac("sha256", SESSION_SECRET).update(`2step:${body}`).digest("base64url");

export async function setPendingSignIn(userId: string) {
  const body = `${userId}.${Date.now() + PENDING_MINUTES * 60000}`;
  (await cookies()).set(PENDING_COOKIE, `${body}.${sign(body)}`, { httpOnly: true, secure: SECURE_COOKIES, sameSite: "lax", path: "/", maxAge: PENDING_MINUTES * 60 });
}

export async function readPendingSignIn(): Promise<string | null> {
  const raw = (await cookies()).get(PENDING_COOKIE)?.value ?? "";
  const parts = raw.split(".");
  if (parts.length !== 3) return null;
  const [userId, exp, sig] = parts;
  if (!safeEqual(sig, sign(`${userId}.${exp}`)) || Number(exp) < Date.now()) return null;
  return userId;
}

export async function clearPendingSignIn() {
  (await cookies()).delete(PENDING_COOKIE);
}
