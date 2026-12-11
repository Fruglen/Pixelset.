import { createHash } from "crypto";
import { db } from "./db";

// Website batch 2 (W55): built in, privacy friendly visitor statistics.
// No cookies and no stored IP addresses: a visitor is a hash of the site,
// the day, the IP and the browser string with a server secret, so the same
// person counts once per day and cannot be followed across days. Only the
// referring site's host name is kept, never the full address.

export const RANGES = [7, 30, 90] as const;
export const KEEP_DAYS = 400;

const BOT = /bot|crawl|spider|slurp|bingpreview|facebookexternalhit|embedly|quora link|whatsapp|telegrambot|discordbot|preview|headless|lighthouse|pingdom|uptime|monitor|curl|wget|python-requests|axios|node-fetch|go-http/i;

export function isBot(ua: string): boolean {
  return !ua || BOT.test(ua);
}

export function dayKey(d = new Date()): string {
  return d.toISOString().slice(0, 10);
}

export function deviceFor(width: unknown, ua: string): "mobile" | "tablet" | "desktop" {
  const w = typeof width === "number" ? width : parseInt(String(width ?? ""), 10);
  if (Number.isFinite(w) && w > 0) return w < 640 ? "mobile" : w < 1024 ? "tablet" : "desktop";
  if (/ipad|tablet/i.test(ua)) return "tablet";
  if (/mobi|iphone|android/i.test(ua)) return "mobile";
  return "desktop";
}

/** The referring host, or "" for direct visits and visits from the site itself. */
export function referrerHost(ref: unknown, ownHosts: string[]): string {
  try {
    const u = new URL(String(ref ?? ""));
    if (u.protocol !== "http:" && u.protocol !== "https:") return "";
    const host = u.hostname.toLowerCase().replace(/^www\./, "");
    if (ownHosts.some((h) => h && host === h.toLowerCase().replace(/^www\./, ""))) return "";
    return host.slice(0, 120);
  } catch {
    return "";
  }
}

export function cleanPath(raw: unknown): string {
  let p = String(raw ?? "/").split(/[?#]/)[0] || "/";
  if (!p.startsWith("/")) p = `/${p}`;
  p = p.replace(/\/{2,}/g, "/");
  if (p.length > 1) p = p.replace(/\/$/, "");
  return p.slice(0, 200);
}

export function visitorHash(secret: string, websiteId: string, day: string, ip: string, ua: string): string {
  return createHash("sha256").update(`${secret}|${websiteId}|${day}|${ip}|${ua}`).digest("hex").slice(0, 32);
}

export async function recordView(opts: { websiteId: string; path: string; referrer: string; ip: string; ua: string; width: unknown }) {
  const day = dayKey();
  const secret = process.env.SESSION_SECRET || "pixora-analytics";
  await db.sitePageView.create({
    data: {
      websiteId: opts.websiteId,
      day,
      path: cleanPath(opts.path),
      referrer: opts.referrer,
      visitor: visitorHash(secret, opts.websiteId, day, opts.ip, opts.ua),
      device: deviceFor(opts.width, opts.ua),
    },
  });
  if (Math.random() < 0.01) {
    const cutoff = new Date(Date.now() - KEEP_DAYS * 86400_000);
    await db.sitePageView.deleteMany({ where: { websiteId: opts.websiteId, createdAt: { lt: cutoff } } }).catch(() => undefined);
  }
}

export interface ViewRow {
  day: string;
  path: string;
  referrer: string;
  visitor: string;
  device: string;
}

/** Pure summary of rows (used by the report and the tests). */
export function summarize(rows: ViewRow[], days: number, today = new Date()) {
  const series: { day: string; views: number; visitors: number }[] = [];
  for (let i = days - 1; i >= 0; i--) {
    series.push({ day: dayKey(new Date(today.getTime() - i * 86400_000)), views: 0, visitors: 0 });
  }
  const byDay = new Map(series.map((s) => [s.day, s]));
  const visitorDays = new Map<string, Set<string>>();
  const pages = new Map<string, { views: number; visitors: Set<string> }>();
  const refs = new Map<string, Set<string>>();
  const devices = new Map<string, Set<string>>();
  for (const r of rows) {
    const s = byDay.get(r.day);
    if (!s) continue;
    s.views++;
    const vk = `${r.day}|${r.visitor}`;
    if (!visitorDays.has(r.day)) visitorDays.set(r.day, new Set());
    visitorDays.get(r.day)!.add(r.visitor);
    const pg = pages.get(r.path) ?? { views: 0, visitors: new Set<string>() };
    pg.views++;
    pg.visitors.add(vk);
    pages.set(r.path, pg);
    if (r.referrer) {
      if (!refs.has(r.referrer)) refs.set(r.referrer, new Set());
      refs.get(r.referrer)!.add(vk);
    }
    const dv = r.device || "desktop";
    if (!devices.has(dv)) devices.set(dv, new Set());
    devices.get(dv)!.add(vk);
  }
  let visitors = 0;
  for (const s of series) {
    s.visitors = visitorDays.get(s.day)?.size ?? 0;
    visitors += s.visitors;
  }
  const views = series.reduce((n, s) => n + s.views, 0);
  return {
    days,
    views,
    visitors,
    series,
    topPages: Array.from(pages.entries())
      .map(([path, v]) => ({ path, views: v.views, visitors: v.visitors.size }))
      .sort((a, b) => b.views - a.views)
      .slice(0, 10),
    referrers: Array.from(refs.entries())
      .map(([host, v]) => ({ host, visitors: v.size }))
      .sort((a, b) => b.visitors - a.visitors)
      .slice(0, 10),
    devices: Array.from(devices.entries())
      .map(([device, v]) => ({ device, visitors: v.size }))
      .sort((a, b) => b.visitors - a.visitors),
  };
}

export async function siteReport(websiteId: string, days: number) {
  const d = (RANGES as readonly number[]).includes(days) ? days : 30;
  const since = new Date(Date.now() - d * 86400_000);
  const rows = await db.sitePageView.findMany({
    where: { websiteId, createdAt: { gte: since } },
    select: { day: true, path: true, referrer: true, visitor: true, device: true },
    take: 200_000,
  });
  return summarize(rows, d);
}
