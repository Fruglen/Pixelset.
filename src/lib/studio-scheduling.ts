import { randomBytes } from "crypto";
import { db } from "./db";
import { absoluteUrl } from "./mailer";
import { sendStudioEmail, sessionDateLabel } from "./studio-flow";
import { logStudioMessage } from "./studio";
import { notify } from "./notify";
import { syncBookingToGoogle } from "./google-calendar";

// Studio builder (Dec 11): scheduling features that sit on top of the slot
// engine in availability.ts — calendar feed (M28), waitlist offers (M17),
// availability requests (M09) and shared helpers.

// ------------------------------------------------------------ calendar feed

function icsEscape(s: string): string {
  return s.replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");
}

function icsDate(d: Date): string {
  return d.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
}

/** Fold long lines at 75 octets as RFC 5545 asks. */
function fold(line: string): string {
  if (line.length <= 75) return line;
  const parts: string[] = [];
  let rest = line;
  parts.push(rest.slice(0, 75));
  rest = rest.slice(75);
  while (rest.length > 74) {
    parts.push(" " + rest.slice(0, 74));
    rest = rest.slice(74);
  }
  if (rest) parts.push(" " + rest);
  return parts.join("\r\n");
}

export interface FeedEvent {
  uid: string;
  title: string;
  startsAt: Date;
  endsAt: Date;
  location?: string;
  description?: string;
  status?: "CONFIRMED" | "TENTATIVE" | "CANCELLED";
  updatedAt?: Date;
}

/** An iCalendar (ICS) document any calendar app can subscribe to. */
export function buildIcs(calendarName: string, events: FeedEvent[]): string {
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Pixora//Studio//EN",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    `X-WR-CALNAME:${icsEscape(calendarName)}`,
    "X-PUBLISHED-TTL:PT15M",
    "REFRESH-INTERVAL;VALUE=DURATION:PT15M",
  ];
  const stamp = icsDate(new Date());
  for (const e of events) {
    lines.push(
      "BEGIN:VEVENT",
      `UID:${e.uid}@pixora`,
      `DTSTAMP:${stamp}`,
      `DTSTART:${icsDate(e.startsAt)}`,
      `DTEND:${icsDate(e.endsAt)}`,
      `SUMMARY:${icsEscape(e.title)}`
    );
    if (e.location) lines.push(`LOCATION:${icsEscape(e.location)}`);
    if (e.description) lines.push(`DESCRIPTION:${icsEscape(e.description)}`);
    if (e.status) lines.push(`STATUS:${e.status}`);
    if (e.updatedAt) lines.push(`LAST-MODIFIED:${icsDate(e.updatedAt)}`);
    lines.push("END:VEVENT");
  }
  lines.push("END:VCALENDAR");
  return lines.map(fold).join("\r\n") + "\r\n";
}

export function newFeedToken(): string {
  return randomBytes(18).toString("base64url");
}

/** The private subscribe link for a photographer, created on first use. */
export async function calendarFeedUrl(userId: string): Promise<string> {
  const p = await db.studioProfile.findUnique({ where: { userId }, select: { calendarFeedToken: true } });
  if (!p) return "";
  let token = p.calendarFeedToken;
  if (!token) {
    token = newFeedToken();
    await db.studioProfile.update({ where: { userId }, data: { calendarFeedToken: token } });
  }
  return absoluteUrl(`/api/calendar/${token}`);
}

// ------------------------------------------------------------ waitlist

const LIVE = ["CONFIRMED", "PENDING", "AWAITING_CLIENT"];

export function isOfferOpen(b: { status: string; offerExpiresAt: Date | null }, now = Date.now()): boolean {
  return b.status === "WAITLIST" && !!b.offerExpiresAt && b.offerExpiresAt.getTime() > now;
}

/** Count of people already waiting on a slot (used for the waitlist cap). */
export async function waitlistCount(slotId: string): Promise<number> {
  return db.booking.count({ where: { slotId, status: "WAITLIST" } });
}

/**
 * A spot opened on a mini session slot: offer it to the next person on the
 * waitlist (first come, first served) with a time-limited claim link. Does
 * nothing when the slot is still full, someone already holds an open offer,
 * or the session type has auto offers switched off.
 */
export async function offerFreedSpot(slotId: string): Promise<{ offeredTo: string } | null> {
  const slot = await db.miniSlot.findUnique({
    where: { id: slotId },
    include: {
      bookings: { where: { status: { in: [...LIVE, "WAITLIST"] } }, orderBy: { createdAt: "asc" }, include: { contact: true } },
      date: { include: { sessionType: true } },
    },
  });
  if (!slot) return null;
  const type = slot.date.sessionType;
  if (!type.waitlistEnabled || !type.waitlistAutoOffer) return null;
  if (slot.startsAt.getTime() < Date.now()) return null;
  const live = slot.bookings.filter((b) => LIVE.includes(b.status)).length;
  const now = Date.now();
  const openOffers = slot.bookings.filter((b) => isOfferOpen(b, now)).length;
  if (live + openOffers >= slot.capacity) return null;
  const next = slot.bookings.find((b) => b.status === "WAITLIST" && !b.offeredAt);
  if (!next) return null;
  const holdMs = Math.max(1, type.waitlistHoldHours) * 3_600_000;
  // Never hold the spot past the session start.
  const expires = new Date(Math.min(now + holdMs, slot.startsAt.getTime()));
  await db.booking.update({ where: { id: next.id }, data: { offeredAt: new Date(now), offerExpiresAt: expires } });
  if (next.contact?.email) {
    const link = absoluteUrl(`/book/manage/${next.clientToken ?? ""}`);
    await sendStudioEmail(
      next.userId,
      { email: next.contact.email, name: next.contact.name },
      `A spot opened up: ${next.title}`,
      `Hi ${next.contact.name},\n\nGood news, a spot opened up for ${next.title} on ${sessionDateLabel(slot.startsAt)}. ` +
        `It is held for you until ${sessionDateLabel(expires)}.\n\nClaim it here: ${link}\n\nIf you no longer need it, you can ignore this email and it will go to the next person.`,
      "Waitlist spot offered"
    );
  }
  await notify(next.userId, "BOOKING", `Waitlist spot offered to ${next.contact?.name ?? "a client"}`, `${next.title}, ${sessionDateLabel(slot.startsAt)}`, "/studio/calendar");
  return { offeredTo: next.contact?.email ?? next.id };
}

/** The waitlister accepts an open offer: they take the spot. */
export async function claimWaitlistOffer(bookingId: string): Promise<{ ok: true } | { error: string }> {
  const b = await db.booking.findUnique({ where: { id: bookingId }, include: { contact: true } });
  if (!b || b.status !== "WAITLIST") return { error: "This waitlist spot is no longer available." };
  if (!isOfferOpen(b)) return { error: "This offer has expired. You are still on the waitlist." };
  if (b.slotId) {
    const live = await db.booking.count({ where: { slotId: b.slotId, status: { in: LIVE }, id: { not: b.id } } });
    const slot = await db.miniSlot.findUnique({ where: { id: b.slotId } });
    if (!slot || live >= slot.capacity) return { error: "Sorry, that spot was just taken." };
  }
  await db.booking.update({ where: { id: b.id }, data: { status: "CONFIRMED", offerExpiresAt: null } });
  if (b.contactId) await db.contact.update({ where: { id: b.contactId }, data: { state: "CLIENT" } }).catch(() => null);
  const existing = await db.project.findUnique({ where: { bookingId: b.id } });
  if (!existing) {
    const max = await db.project.aggregate({ where: { userId: b.userId, stage: "BOOKED" }, _max: { order: true } });
    await db.project.create({
      data: {
        userId: b.userId,
        name: b.contact ? `${b.contact.name}, ${b.title}` : b.title,
        contactId: b.contactId,
        bookingId: b.id,
        stage: "BOOKED",
        order: (max._max.order ?? 0) + 1,
      },
    });
  }
  await syncBookingToGoogle(b.id);
  await logStudioMessage(b.userId, {
    kind: "BOOKING",
    name: b.contact?.name ?? "",
    email: b.contact?.email ?? "",
    subject: `Waitlist spot claimed: ${b.title}, ${b.contact?.name ?? ""}`,
    body: `${b.contact?.name ?? "A client"} claimed the open spot for ${b.title} on ${sessionDateLabel(b.startsAt)}.`,
  });
  await notify(b.userId, "BOOKING", `Waitlist spot claimed: ${b.contact?.name ?? ""}`, b.title, "/studio/calendar");
  return { ok: true };
}

/** Expired offers go back in line (behind newer people) and the spot moves on. */
export async function sweepWaitlistOffers(userId?: string): Promise<number> {
  const expired = await db.booking.findMany({
    where: { status: "WAITLIST", offerExpiresAt: { lt: new Date() }, ...(userId ? { userId } : {}) },
    select: { id: true, slotId: true },
  });
  let moved = 0;
  for (const b of expired) {
    // offeredAt stays set so the same person is not offered the spot again.
    await db.booking.update({ where: { id: b.id }, data: { offerExpiresAt: null } });
    if (b.slotId && (await offerFreedSpot(b.slotId))) moved++;
  }
  return moved;
}

// ------------------------------------------------------------ availability requests

export interface PreferredTime {
  date: string;
  time: string;
}

export function parsePreferred(input: unknown): PreferredTime[] {
  const list = Array.isArray(input) ? input : [];
  const out: PreferredTime[] = [];
  for (const p of list) {
    const date = typeof p?.date === "string" ? p.date : "";
    const time = typeof p?.time === "string" ? p.time : "";
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) continue;
    const at = new Date(`${date}T${time}:00`);
    if (isNaN(at.getTime()) || at.getTime() < Date.now()) continue;
    out.push({ date, time });
    if (out.length === 3) break;
  }
  return out;
}

export function preferredLabel(p: PreferredTime): string {
  return sessionDateLabel(new Date(`${p.date}T${p.time}:00`));
}

// ------------------------------------------------------------ time block-offs

export function validBlock(startsAt: unknown, endsAt: unknown): { start: Date; end: Date } | { error: string } {
  const start = new Date(String(startsAt ?? ""));
  const end = new Date(String(endsAt ?? ""));
  if (isNaN(start.getTime()) || isNaN(end.getTime())) return { error: "Pick a start and end time" };
  if (end.getTime() <= start.getTime()) return { error: "The end must be after the start" };
  if (end.getTime() - start.getTime() > 366 * 86_400_000) return { error: "Block off at most one year at a time" };
  return { start, end };
}
