import { randomBytes, timingSafeEqual } from "crypto";

// GLE-123 (M1): the one source of the key behind every signed cookie (gallery
// access, site gates, OAuth state). Production refuses to run on a missing or
// publicly known secret, because anyone could then forge those cookies.

const DEV_FALLBACK = "pixelset-dev-secret";

function resolveSecret(): string {
  const configured = process.env.SESSION_SECRET;
  if (process.env.NODE_ENV !== "production") return configured || DEV_FALLBACK;
  // `next build` runs with NODE_ENV=production and loads route modules, but
  // serves no requests. The real check runs when the server loads them.
  if (process.env.NEXT_PHASE === "phase-production-build") return configured || randomBytes(32).toString("hex");
  if (!configured || configured === DEV_FALLBACK) {
    throw new Error("SESSION_SECRET must be set to a private value in production. Refusing to start.");
  }
  return configured;
}

export const SESSION_SECRET = resolveSecret();

/** Constant-time string comparison for signatures. */
export function safeEqual(a: string, b: string): boolean {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
}
