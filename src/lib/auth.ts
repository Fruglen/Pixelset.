import { cookies, headers } from "next/headers";
import { requestDevice } from "./login-alert";
import { redirect } from "next/navigation";
import { createHash, randomBytes, scryptSync, timingSafeEqual } from "crypto";
import { db } from "./db";
// GLE-123 (M1): loaded here so any signed-in route fails loudly in production
// when SESSION_SECRET is missing, not only the routes that sign cookies.
import "./session-secret";
import { SECURE_COOKIES } from "@/lib/cookie-flags";

export const SESSION_COOKIE = "pxl_session";
const SESSION_DAYS = 30;

// GLE-123 (M8): session rows hold a hash of the cookie token, so a database
// read yields no usable sessions. The prefix keeps a stored hash from ever
// matching the legacy raw-token lookup below if it is presented as a cookie.
const LEGACY_TOKEN = /^[0-9a-f]{64}$/;

// Studio build 2026-12-11 (D06): the phone apps sign in through
// /api/v1/auth/sign-in and get a session token of their own (pxa_...), sent as
// "Authorization: Bearer pxa_..." instead of a cookie. It is an ordinary
// session row: same roles, same expiry checks, listed and revocable in
// Settings > Security. Browsers never send this header by themselves, so it
// adds no cross-site risk.
export const APP_TOKEN_RE = /^Bearer\s+(pxa_[0-9a-f]{64})$/i;

/** The session token for this request: the cookie, or a phone app's bearer token. */
export async function requestSessionToken(): Promise<string | undefined> {
  const fromCookie = (await cookies()).get(SESSION_COOKIE)?.value;
  if (fromCookie) return fromCookie;
  try {
    const m = ((await headers()).get("authorization") || "").trim().match(APP_TOKEN_RE);
    return m ? m[1] : undefined;
  } catch {
    return undefined;
  }
}

export function hashSessionToken(token: string): string {
  return `sha256:${createHash("sha256").update(token).digest("hex")}`;
}

/** The session row for a cookie token. Legacy raw-token rows are upgraded on use. */
async function findSessionByToken(token: string) {
  const hashed = hashSessionToken(token);
  const session = await db.session.findUnique({ where: { token: hashed }, include: { user: true } });
  if (session || !LEGACY_TOKEN.test(token)) return session;
  const legacy = await db.session.findUnique({ where: { token }, include: { user: true } });
  if (legacy) {
    await db.session.updateMany({ where: { id: legacy.id, token }, data: { token: hashed } }).catch(() => undefined);
  }
  return legacy;
}

export function hashPassword(password: string): string {
  const salt = randomBytes(16).toString("hex");
  const hash = scryptSync(password, salt, 64).toString("hex");
  return `${salt}:${hash}`;
}

export function verifyPassword(password: string, stored: string): boolean {
  const [salt, hash] = stored.split(":");
  if (!salt || !hash) return false;
  const candidate = scryptSync(password, salt, 64);
  const expected = Buffer.from(hash, "hex");
  return candidate.length === expected.length && timingSafeEqual(candidate, expected);
}

export async function createSession(userId: string, role: string = "OWNER") {
  const token = randomBytes(32).toString("hex");
  const expiresAt = new Date(Date.now() + SESSION_DAYS * 24 * 60 * 60 * 1000);
  // P14: record the browser and network address, for the session list and the new-login alert.
  let where = { userAgent: "", ip: "", device: "" };
  try {
    where = requestDevice(await headers());
  } catch {
    // Outside a request (scripts): leave the device blank.
  }
  const session = await db.session.create({ data: { token: hashSessionToken(token), userId, role, expiresAt, ...where } });
  (await cookies()).set(SESSION_COOKIE, token, {
    httpOnly: true, secure: SECURE_COOKIES,
    sameSite: "lax",
    path: "/",
    expires: expiresAt,
  });
  return session;
}

export async function destroySession() {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  if (token) {
    const stored = LEGACY_TOKEN.test(token) ? [hashSessionToken(token), token] : [hashSessionToken(token)];
    await db.session.deleteMany({ where: { token: { in: stored } } });
  }
  (await cookies()).delete(SESSION_COOKIE);
}

/** For dashboard pages: the signed-in user, or a redirect to sign in.
 * Pages render alongside their layout, so they can't rely on the layout's
 * redirect having run first. */
export async function requirePageUser() {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  return user;
}

export async function getCurrentUser() {
  const token = await requestSessionToken();
  if (!token) return null;
  const session = await findSessionByToken(token);
  if (!session || session.expiresAt < new Date()) return null;
  // Team member logins resolve to the account owner, so every account-scoped
  // query (user.id) sees the studio's data. The member's own role travels on
  // the session row and is enforced by src/lib/team.ts.
  if (session.user.teamOwnerId) {
    const owner = await db.user.findUnique({ where: { id: session.user.teamOwnerId } });
    if (owner) return owner;
  }
  return session.user;
}

/** The raw session row for the current request (role, member login), if any. */
export async function getCurrentSession() {
  const token = await requestSessionToken();
  if (!token) return null;
  const found = await findSessionByToken(token);
  if (!found || found.expiresAt < new Date()) return null;
  const { user: _user, ...session } = found;
  return session;
}

export async function requireUser() {
  const user = await getCurrentUser();
  if (!user) throw new Error("UNAUTHORIZED");
  return user;
}
