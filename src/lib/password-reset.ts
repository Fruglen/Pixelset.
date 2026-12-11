import { createHash, randomBytes } from "crypto";
import { db } from "./db";
import { hashPassword } from "./auth";
import { appBaseUrl, sendMail } from "./mailer";

// Forgot-password flow. A reset request mints a one-hour, single-use token;
// only its sha256 hash is stored (the same treatment session tokens get), so
// a database read yields no usable reset links. Delivery goes through the
// shared mailer: delivered when Resend is connected, honestly logged-only
// until then — the token row is created either way, so the flow's state is
// real and the link works the moment email delivery is connected.

export const RESET_TOKEN_TTL_MS = 60 * 60 * 1000;

function hashResetToken(token: string): string {
  return `sha256:${createHash("sha256").update(token).digest("hex")}`;
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * Start a reset for an email address. Returns true when an account exists and
 * a token was minted; the API answers identically either way so the endpoint
 * never reveals which addresses have accounts.
 */
export async function requestPasswordReset(rawEmail: string): Promise<boolean> {
  const email = rawEmail.toLowerCase().trim();
  if (!EMAIL.test(email)) return false;
  const user = await db.user.findUnique({ where: { email }, select: { id: true, name: true } });
  if (!user) return false;

  // One live token per account: a new request retires any unused older ones.
  await db.passwordResetToken.deleteMany({ where: { userId: user.id, usedAt: null } });
  const token = randomBytes(32).toString("hex");
  await db.passwordResetToken.create({
    data: {
      userId: user.id,
      tokenHash: hashResetToken(token),
      expiresAt: new Date(Date.now() + RESET_TOKEN_TTL_MS),
    },
  });

  const link = `${appBaseUrl()}/reset-password?token=${token}`;
  await sendMail({
    userId: user.id,
    to: email,
    subject: "Reset your Pixora password",
    pixoraBrand: true,
    text: [
      `Hi ${user.name.split(/\s+/)[0] || "there"},`,
      "",
      "We received a request to reset the password for your Pixora account.",
      "Use the link below within the next hour to choose a new password:",
      "",
      link,
      "",
      "If you did not request this, you can ignore this email — your password stays unchanged.",
    ].join("\n"),
  });
  return true;
}

export type ResetOutcome = { ok: true } | { ok: false; error: string };

/** Consume a reset token: set the new password and sign out every session. */
export async function resetPassword(rawToken: string, newPassword: string): Promise<ResetOutcome> {
  if (typeof rawToken !== "string" || !/^[0-9a-f]{64}$/.test(rawToken)) {
    return { ok: false, error: "This reset link is invalid or has expired. Request a new one." };
  }
  if (typeof newPassword !== "string" || newPassword.length < 8) {
    return { ok: false, error: "Password must be at least 8 characters" };
  }
  const row = await db.passwordResetToken.findUnique({ where: { tokenHash: hashResetToken(rawToken) } });
  if (!row || row.usedAt || row.expiresAt < new Date()) {
    return { ok: false, error: "This reset link is invalid or has expired. Request a new one." };
  }
  await db.user.update({ where: { id: row.userId }, data: { passwordHash: hashPassword(newPassword) } });
  await db.passwordResetToken.update({ where: { id: row.id }, data: { usedAt: new Date() } });
  // A reset signs the account out everywhere: any session an attacker (or a
  // lost device) holds dies with the old password.
  await db.session.deleteMany({ where: { userId: row.userId } });
  return { ok: true };
}
