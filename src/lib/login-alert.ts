import { db } from "./db";
import { absoluteUrl, sendMail } from "./mailer";
import { notify } from "./notify";

// P14 account build 2026-12-11: tell the photographer when their account is
// signed in from a browser or device it hasn't seen before, by email and in
// the bell, with a link to Settings > Security to end that session.

export function deviceLabel(ua: string): string {
  const device = /iPhone/.test(ua) ? "iPhone" : /iPad/.test(ua) ? "iPad" : /Android/.test(ua) ? "Android" : /Macintosh/.test(ua) ? "Mac" : /Windows/.test(ua) ? "Windows" : /CrOS/.test(ua) ? "Chromebook" : /Linux/.test(ua) ? "Linux" : "";
  const browser = /Edg\//.test(ua) ? "Edge" : /OPR\//.test(ua) ? "Opera" : /Firefox\//.test(ua) ? "Firefox" : /CriOS\/|Chrome\//.test(ua) ? "Chrome" : /Safari\//.test(ua) ? "Safari" : /Lightroom/i.test(ua) ? "Lightroom" : "";
  return [browser, device].filter(Boolean).join(" on ") || "an unknown browser";
}

export function requestDevice(headers: Headers): { userAgent: string; ip: string; device: string } {
  const userAgent = (headers.get("user-agent") || "").slice(0, 400);
  const fwd = headers.get("x-forwarded-for");
  const ip = ((fwd ? fwd.split(",")[0] : headers.get("x-real-ip")) || "").trim().slice(0, 64);
  return { userAgent, ip, device: deviceLabel(userAgent) };
}

/**
 * True when this sign-in should raise an alert: the login has signed in
 * before from a recorded device, and never from this browser and device
 * pair. Logins made before this build carry no device, so the first
 * sign-in after it is quiet rather than alarming everyone at once.
 */
export function isNewDevice(previous: { device: string }[], device: string): boolean {
  const recorded = previous.filter((p) => p.device);
  if (recorded.length === 0) return false;
  return !recorded.some((p) => p.device === device);
}

function when(date: Date, timeZone: string): string {
  try {
    return new Intl.DateTimeFormat("en-US", { dateStyle: "medium", timeStyle: "short", timeZone, timeZoneName: "short" }).format(date);
  } catch {
    return date.toUTCString();
  }
}

export function alertText(opts: { name: string; device: string; ip: string; at: string; link: string }) {
  const subject = `New sign-in to your Pixora account from ${opts.device}`;
  const text = [
    `Hi ${opts.name || "there"},`,
    "",
    `Your Pixora account was just signed in from ${opts.device}.`,
    `Time: ${opts.at}`,
    opts.ip ? `Network address: ${opts.ip}` : "",
    "",
    "If this was you, there's nothing to do.",
    `If it wasn't, end that session and change your password in Settings > Security: ${opts.link}`,
  ]
    .filter((l, i, all) => l !== "" || all[i - 1] !== "")
    .join("\n");
  return { subject, text };
}

/** Called after a session is made at sign-in. Never throws. */
export async function maybeAlertNewLogin(loginUserId: string, sessionId: string, device: string, ip: string) {
  try {
    const previous = await db.session.findMany({
      where: { userId: loginUserId, NOT: { id: sessionId } },
      select: { device: true },
      orderBy: { createdAt: "desc" },
      take: 200,
    });
    if (!isNewDevice(previous, device)) return { alerted: false };
    const user = await db.user.findUnique({ where: { id: loginUserId }, select: { email: true, name: true, timezone: true, teamOwnerId: true } });
    if (!user) return { alerted: false };
    const link = absoluteUrl("/settings/security");
    const { subject, text } = alertText({ name: user.name, device, ip, at: when(new Date(), user.timezone), link });
    await sendMail({ to: user.email, subject, text, pixoraBrand: true });
    // The bell lives on the studio account; a team member's sign-in shows there too.
    await notify(user.teamOwnerId || loginUserId, "SYSTEM", subject, ip ? `From ${ip}. Not you? End the session in Settings > Security.` : "Not you? End the session in Settings > Security.", "/settings/security");
    return { alerted: true };
  } catch {
    return { alerted: false };
  }
}
