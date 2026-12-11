import { randomBytes } from "crypto";
import { db } from "./db";
import { hashSessionToken } from "./auth";
import { deviceLabel } from "./login-alert";
import { maybeAlertNewLogin } from "./login-alert";

// Studio build 2026-12-11 (D06): sessions for the Pixora phone apps. The app
// signs in once and keeps a token; every Studio Manager endpoint then works
// for it exactly as for the web dashboard (see requestSessionToken in auth.ts).

export const APP_SESSION_DAYS = 90;

export async function roleForLogin(user: { id: string; teamOwnerId: string | null }): Promise<string> {
  if (!user.teamOwnerId) return "OWNER";
  const member = await db.teamMember.findFirst({ where: { loginUserId: user.id } });
  return member?.role ?? "ASSISTANT";
}

/** "Pixora app on iPhone": what Settings > Security lists for this device. */
export function appDeviceLabel(deviceName: string, userAgent: string): string {
  const name = deviceName.replace(/[\u0000-\u001f<>"\\`{}]/g, "").trim().slice(0, 40);
  if (name) return `Pixora app on ${name}`;
  const ua = deviceLabel(userAgent);
  const on = ua.includes(" on ") ? ua.split(" on ").pop() : "";
  return on ? `Pixora app on ${on}` : "Pixora app";
}

export function newAppToken(): string {
  return `pxa_${randomBytes(32).toString("hex")}`;
}

export async function createAppSession(
  user: { id: string; teamOwnerId: string | null },
  opts: { deviceName: string; userAgent: string; ip: string }
): Promise<{ token: string; expiresAt: Date; role: string }> {
  const role = await roleForLogin(user);
  const token = newAppToken();
  const expiresAt = new Date(Date.now() + APP_SESSION_DAYS * 24 * 3600_000);
  const device = appDeviceLabel(opts.deviceName, opts.userAgent);
  const session = await db.session.create({
    data: { token: hashSessionToken(token), userId: user.id, role, expiresAt, userAgent: opts.userAgent.slice(0, 400), ip: opts.ip.slice(0, 64), device },
  });
  void maybeAlertNewLogin(user.id, session.id, device, session.ip);
  return { token, expiresAt, role };
}
