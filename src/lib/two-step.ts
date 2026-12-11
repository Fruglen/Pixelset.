import { createHmac, randomBytes } from "crypto";
import { db } from "./db";
import { SESSION_SECRET, safeEqual } from "./session-secret";
import { openForOwner } from "./secret-vault";
import { matchTotp, useRecoveryCode, parseRecoveryHashes } from "./totp";

// P13 account build 2026-12-11: the server side of two-step sign-in.
//
// After a correct password on an account with two-step on, the login route
// returns a short-lived signed ticket instead of a session. The second step
// trades the ticket plus a 6 digit code (or a recovery code) for the session.
// The ticket names the user and expires in 5 minutes; it works once.

const TICKET_TTL_MS = 5 * 60 * 1000;

const g = globalThis as unknown as {
  pixoraSpentTickets?: Map<string, number>;
  pixoraLastTotpStep?: Map<string, number>;
};
const spentTickets = (g.pixoraSpentTickets ??= new Map<string, number>());
const lastStep = (g.pixoraLastTotpStep ??= new Map<string, number>());

function sign(payload: string): string {
  return createHmac("sha256", SESSION_SECRET).update(`two-step-ticket\n${payload}`).digest("base64url");
}

export function makeLoginTicket(userId: string, now = Date.now()): string {
  const payload = `${userId}.${now + TICKET_TTL_MS}.${randomBytes(9).toString("base64url")}`;
  return `${payload}.${sign(payload)}`;
}

/** The user id a ticket names, or null when it is forged, expired or spent. */
export function readLoginTicket(ticket: string, now = Date.now()): string | null {
  const parts = String(ticket || "").split(".");
  if (parts.length !== 4) return null;
  const [userId, exp, nonce, sig] = parts;
  const payload = `${userId}.${exp}.${nonce}`;
  if (!safeEqual(sig, sign(payload))) return null;
  if (!(Number(exp) > now)) return null;
  if (spentTickets.has(payload)) return null;
  return userId;
}

export function spendLoginTicket(ticket: string, now = Date.now()) {
  const payload = String(ticket).split(".").slice(0, 3).join(".");
  spentTickets.set(payload, now + TICKET_TTL_MS);
  if (spentTickets.size > 5000) {
    spentTickets.forEach((until, key) => {
      if (until < now) spentTickets.delete(key);
    });
  }
}

export interface TwoStepUser {
  id: string;
  totpSecret: string;
  totpEnabledAt: Date | null;
  totpRecovery: string;
}

export function twoStepOn(user: { totpEnabledAt: Date | null; totpSecret: string }): boolean {
  return !!user.totpEnabledAt && !!user.totpSecret;
}

/** Checks a time code against the user's secret, refusing a step already used. */
export function checkTimeCode(user: { id: string; totpSecret: string }, code: string, now = Date.now()): boolean {
  const secret = openForOwner(user.totpSecret);
  if (!secret) return false;
  const step = matchTotp(secret, code, now);
  if (step === null) return false;
  if ((lastStep.get(user.id) ?? -1) >= step) return false;
  lastStep.set(user.id, step);
  return true;
}

export type SecondStepResult =
  | { ok: true; usedRecovery: boolean; recoveryLeft: number }
  | { ok: false };

/** Accepts a 6 digit code or a recovery code. A used recovery code is removed. */
export async function verifySecondStep(user: TwoStepUser, code: string): Promise<SecondStepResult> {
  const digits = String(code || "").replace(/\s/g, "");
  if (/^\d{6}$/.test(digits)) {
    return checkTimeCode(user, digits)
      ? { ok: true, usedRecovery: false, recoveryLeft: parseRecoveryHashes(user.totpRecovery).length }
      : { ok: false };
  }
  const left = useRecoveryCode(user.totpRecovery, code);
  if (!left) return { ok: false };
  // Compare-and-set so two requests can't both spend the same code.
  const done = await db.user.updateMany({
    where: { id: user.id, totpRecovery: user.totpRecovery },
    data: { totpRecovery: JSON.stringify(left) },
  });
  if (done.count !== 1) return { ok: false };
  return { ok: true, usedRecovery: true, recoveryLeft: left.length };
}
