import { createHmac, timingSafeEqual } from "crypto";
import { cookies } from "next/headers";
import { openForOwner } from "./secret-vault";

// Gallery build 2026-12-11 (G77, G98): password gates for the gallery homepage
// and for shared folders. The password is kept sealed (see secret-vault) so
// the photographer can look it up; a visitor who enters it gets a signed
// cookie that stops working as soon as the password changes.

function key(): string {
  return process.env.SESSION_SECRET || "dev-secret";
}

function sign(kind: "home" | "folder", id: string, sealed: string): string {
  return createHmac("sha256", key()).update(`${kind}:${id}:${sealed}`).digest("base64url");
}

export function accessCookieName(kind: "home" | "folder", id: string): string {
  return `pxl_${kind === "home" ? "h" : "f"}_${id.slice(-12)}`;
}

export function passwordMatches(sealed: string, presented: string): boolean {
  const real = openForOwner(sealed);
  if (!real || !presented) return false;
  const a = createHmac("sha256", key()).update(real).digest();
  const b = createHmac("sha256", key()).update(presented.trim()).digest();
  return timingSafeEqual(a, b);
}

/** True when there is no password, or this visitor already entered it. */
export async function hasAccess(kind: "home" | "folder", id: string, sealed: string): Promise<boolean> {
  if (!sealed) return true;
  const got = (await cookies()).get(accessCookieName(kind, id))?.value || "";
  const want = sign(kind, id, sealed);
  return got.length === want.length && timingSafeEqual(Buffer.from(got), Buffer.from(want));
}

export async function grantAccess(kind: "home" | "folder", id: string, sealed: string): Promise<void> {
  (await cookies()).set(accessCookieName(kind, id), sign(kind, id, sealed), {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production" && process.env.COOKIE_INSECURE !== "1",
    path: "/",
    maxAge: 60 * 60 * 24 * 30,
  });
}

/** An easy to read password: no look-alike letters. */
export function friendlyPassword(bytes: Buffer): string {
  const alphabet = "abcdefghjkmnpqrstuvwxyz23456789";
  let out = "";
  for (let i = 0; i < bytes.length; i++) out += alphabet[bytes[i] % alphabet.length];
  return `${out.slice(0, 4)}-${out.slice(4, 8)}`;
}
