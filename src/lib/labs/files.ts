import { createHmac } from "crypto";
import { SESSION_SECRET, safeEqual } from "../session-secret";

// Store build (labs builder), Dec 11: signed links to an order item's
// full-size print file, for the lab. Originals are never public under
// /media, so the lab gets /api/store/lab-file/<token>: the token names the
// order item and an expiry and is signed with the server secret.

export const LAB_FILE_DAYS = 30;

function sign(body: string): string {
  return createHmac("sha256", `lab-file:${SESSION_SECRET}`).update(body).digest("base64url");
}

export function labFileToken(itemId: string, now = Date.now(), days = LAB_FILE_DAYS): string {
  const body = Buffer.from(`${itemId}.${Math.floor(now / 1000) + days * 86400}`).toString("base64url");
  return `${body}.${sign(body)}`;
}

/** The order item id when the token is genuine and not expired, else null. */
export function readLabFileToken(token: string, now = Date.now()): string | null {
  const [body, sig] = token.split(".");
  if (!body || !sig || !safeEqual(sig, sign(body))) return null;
  const [itemId, exp] = Buffer.from(body, "base64url").toString("utf8").split(".");
  if (!itemId || !(Number(exp) * 1000 > now)) return null;
  return itemId;
}
