import { db } from "./db";
import { notify } from "./notify";
import { createZoomMeeting, deleteZoomMeeting, updateZoomMeeting, zoomConfigured, zoomMeetingTopic } from "./zoom";

// M29 + M30: which video link a booking gets, and keeping its Zoom meeting in
// step with the booking (created on confirm, moved on reschedule, deleted on
// cancel). Google Meet links come from the Google Calendar event itself, see
// pushBookingEvent in google-calendar.ts.
//
// Order of precedence for a video-call session type:
//   1. a fixed link the photographer typed on the session type,
//   2. a Zoom meeting per booking (Zoom connected),
//   3. a Google Meet link per booking (Meet switch on, Google connected),
//   4. a free browser video room (no account needed).
// A "Zoom" session type uses a per-booking Zoom meeting once Zoom is
// connected, and the photographer's own Zoom link until then.
// Nothing here ever fails a booking: problems are logged and the
// photographer gets a notification, the client keeps a working link.

export type VideoSource = "NONE" | "FIXED" | "STATIC_ZOOM" | "ZOOM" | "MEET" | "AUTO";

export interface VideoTypeLike {
  locationType: string;
  meetingLink?: string | null;
  location?: string | null;
}

export function chooseVideoSource(t: VideoTypeLike | null | undefined, flags: { zoomConnected: boolean; meetOn: boolean }): VideoSource {
  if (!t) return "NONE";
  if (t.locationType === "VIDEO") {
    if ((t.meetingLink ?? "").trim()) return "FIXED";
    if (flags.zoomConnected) return "ZOOM";
    if (flags.meetOn) return "MEET";
    return "AUTO";
  }
  if (t.locationType === "ZOOM") return flags.zoomConnected ? "ZOOM" : "STATIC_ZOOM";
  return "NONE";
}

const AUTO_ROOM_PREFIX = "https://meet.jit.si/pixora-";

/** A link Pixora made up as a stand-in (free room), which a real Zoom or Meet link may replace. */
export function isStandInLink(link: string | null | undefined, t?: VideoTypeLike | null): boolean {
  const l = (link ?? "").trim();
  if (!l) return true;
  if (l.startsWith(AUTO_ROOM_PREFIX)) return true;
  if (t?.locationType === "ZOOM" && (t.location ?? "").trim() && l === (t.location ?? "").trim()) return true;
  return false;
}

function hostOf(link: string): string {
  try {
    return new URL(link).hostname.toLowerCase();
  } catch {
    return "";
  }
}

export function isZoomLink(link: string | null | undefined): boolean {
  const h = hostOf(link ?? "");
  return h === "zoom.us" || h.endsWith(".zoom.us") || h === "zoomgov.com" || h.endsWith(".zoomgov.com");
}

export function isMeetLink(link: string | null | undefined): boolean {
  return hostOf(link ?? "") === "meet.google.com";
}

/** What to call the link on the client's pages: "Zoom", "Google Meet" or "video call". */
export function meetingProviderLabel(link: string | null | undefined): string {
  if (isZoomLink(link)) return "Zoom";
  if (isMeetLink(link)) return "Google Meet";
  return "video call";
}

/** Statuses whose Zoom meeting is kept in step with the booking. */
const LIVE = ["CONFIRMED", "PENDING", "AWAITING_CLIENT"];

export interface VideoSyncResult {
  action: "none" | "created" | "updated" | "deleted" | "cleared" | "failed";
  detail: string;
}

async function tellPhotographer(userId: string, title: string, body: string) {
  await notify(userId, "SYSTEM", title, body, "/studio/availability");
}

/**
 * Keep a booking's Zoom meeting in step with it.
 *   mode "sync":   create (confirmed), move (live), or delete (cancelled).
 *   mode "ensure": only create a missing meeting for a confirmed booking,
 *                  used right before the confirmation email goes out.
 * Never throws.
 */
export async function syncBookingVideo(bookingId: string, mode: "sync" | "ensure" = "sync"): Promise<VideoSyncResult> {
  try {
    const b = await db.booking.findUnique({
      where: { id: bookingId },
      include: { sessionType: true, contact: { select: { name: true } } },
    });
    if (!b) return { action: "none", detail: "Booking not found" };
    const profile = await db.studioProfile.findUnique({ where: { userId: b.userId } });
    const zoomConnected = zoomConfigured() && !!profile?.zoomRefreshToken;

    // ---- cancelled: remove the meeting so the slot frees up in Zoom too.
    if (b.status === "CANCELLED") {
      if (mode === "ensure" || !b.zoomMeetingId) return { action: "none", detail: "Nothing to remove" };
      if (zoomConnected && profile) {
        const out = await deleteZoomMeeting(profile, b.zoomMeetingId);
        if ("error" in out) {
          console.error(`[zoom] delete meeting for booking ${b.id} failed: ${out.error}`);
          await tellPhotographer(b.userId, "Zoom meeting not removed", `${b.title} was cancelled but its Zoom meeting could not be deleted. Remove it in Zoom. ${out.error}`);
        }
      }
      await db.booking.update({
        where: { id: b.id },
        data: { zoomMeetingId: "", ...(isZoomLink(b.meetingLink) ? { meetingLink: "" } : {}) },
      });
      return { action: "deleted", detail: "Zoom meeting removed" };
    }

    const source = chooseVideoSource(b.sessionType, { zoomConnected, meetOn: false });
    // A confirmed video booking never goes out without a link (for example one
    // that was waiting for Zoom when Zoom was disconnected). A Meet link
    // replaces the stand-in room on the Google push that follows.
    if (b.status === "CONFIRMED" && !b.meetingLink && b.sessionType && (source === "AUTO" || source === "STATIC_ZOOM")) {
      const link =
        source === "STATIC_ZOOM"
          ? (b.sessionType.location ?? "").trim()
          : (await import("./availability")).generateMeetingLink(`${b.title}-${b.contact?.name ?? ""}`);
      if (link) await db.booking.updateMany({ where: { id: b.id, meetingLink: "" }, data: { meetingLink: link } });
      return { action: "none", detail: link ? "Video link added" : "No video link set" };
    }
    if (source !== "ZOOM" || !profile || !b.sessionType) return { action: "none", detail: "No Zoom meeting needed" };

    const user = await db.user.findUnique({ where: { id: b.userId }, select: { timezone: true } });
    const input = {
      topic: zoomMeetingTopic(b.sessionType.name || b.title, b.contact?.name),
      startsAt: b.startsAt,
      endsAt: b.endsAt,
      timezone: user?.timezone || "UTC",
      agenda: `${b.title}, booked with Pixora`,
    };

    // ---- an existing meeting follows the booking's time.
    if (b.zoomMeetingId) {
      if (mode === "ensure" || !LIVE.includes(b.status)) return { action: "none", detail: "Zoom meeting already set" };
      const out = await updateZoomMeeting(profile, b.zoomMeetingId, input);
      if ("ok" in out) return { action: "updated", detail: "Zoom meeting moved" };
      if (out.status !== 404) {
        console.error(`[zoom] update meeting for booking ${b.id} failed: ${out.error}`);
        await tellPhotographer(b.userId, "Zoom meeting not moved", `${b.title} moved, but its Zoom meeting keeps the old time. Update it in Zoom. ${out.error}`);
        return { action: "failed", detail: out.error };
      }
      // Deleted in Zoom (or another account is connected now): make a new one below.
      await db.booking.update({ where: { id: b.id }, data: { zoomMeetingId: "" } });
    }

    // ---- not confirmed yet: the Zoom link comes on confirmation, so don't
    // hand out the stand-in room in the meantime.
    if (b.status !== "CONFIRMED") {
      if (mode === "sync" && b.sessionType.locationType === "VIDEO" && b.meetingLink.startsWith(AUTO_ROOM_PREFIX)) {
        await db.booking.update({ where: { id: b.id }, data: { meetingLink: "" } });
        return { action: "cleared", detail: "Zoom link follows on confirmation" };
      }
      return { action: "none", detail: "Waiting for confirmation" };
    }

    const out = await createZoomMeeting(profile, input);
    if ("error" in out) {
      console.error(`[zoom] create meeting for booking ${b.id} failed: ${out.error}`);
      // The client still gets a working link: the photographer's own Zoom link or a free room.
      // (availability.ts is loaded lazily: it imports google-calendar.ts, which imports this file.)
      const fallback =
        b.meetingLink ||
        (b.sessionType.locationType === "ZOOM"
          ? b.sessionType.location
          : (await import("./availability")).generateMeetingLink(`${b.title}-${b.contact?.name ?? ""}`));
      if (fallback !== b.meetingLink) await db.booking.update({ where: { id: b.id }, data: { meetingLink: fallback } });
      await tellPhotographer(
        b.userId,
        out.revoked ? "Reconnect Zoom" : "Zoom meeting not created",
        `${b.title}${b.contact?.name ? ` with ${b.contact.name}` : ""}: ${out.error}${fallback ? ` The client got this link instead: ${fallback}` : ""}`
      );
      return { action: "failed", detail: out.error };
    }
    // Only one meeting per booking even if two confirmations race.
    const saved = await db.booking.updateMany({
      where: { id: b.id, zoomMeetingId: "" },
      data: { zoomMeetingId: out.meetingId, meetingLink: out.joinUrl },
    });
    if (saved.count === 0) {
      await deleteZoomMeeting(profile, out.meetingId).catch(() => undefined);
      return { action: "none", detail: "Zoom meeting already set" };
    }
    return { action: "created", detail: "Zoom meeting created" };
  } catch (err) {
    console.error(`[zoom] video sync for booking ${bookingId} failed`, err instanceof Error ? err.message : err);
    return { action: "failed", detail: "Video link sync failed" };
  }
}

/** Remove a booking's Zoom meeting before the booking itself is deleted. */
export async function removeBookingZoomMeeting(booking: { userId: string; zoomMeetingId: string; title: string }): Promise<void> {
  if (!booking.zoomMeetingId || !zoomConfigured()) return;
  try {
    const profile = await db.studioProfile.findUnique({ where: { userId: booking.userId } });
    if (!profile?.zoomRefreshToken) return;
    const out = await deleteZoomMeeting(profile, booking.zoomMeetingId);
    if ("error" in out) {
      console.error(`[zoom] delete meeting ${booking.zoomMeetingId} failed: ${out.error}`);
      await tellPhotographer(booking.userId, "Zoom meeting not removed", `${booking.title} was deleted but its Zoom meeting could not be removed. Delete it in Zoom.`);
    }
  } catch {
    /* best effort */
  }
}

// ------------------------------------------------------------ calendar invite

function icsText(s: string): string {
  return s.replace(/\\/g, "\\\\").replace(/;/g, "\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");
}

function icsStamp(d: Date): string {
  return d.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
}

function icsFold(line: string): string {
  if (line.length <= 75) return line;
  const out = [line.slice(0, 75)];
  for (let i = 75; i < line.length; i += 74) out.push(" " + line.slice(i, i + 74));
  return out.join("\r\n");
}

/**
 * The calendar file attached to a booking confirmation, so the client can
 * add the session (with its join link) to any calendar app in one tap. The
 * same UID with a higher SEQUENCE updates the event after a reschedule.
 */
export function bookingInviteIcs(b: {
  id: string;
  title: string;
  startsAt: Date;
  endsAt: Date;
  businessName: string;
  where: string;
  meetingLink: string;
  manageUrl: string;
  cancelled?: boolean;
}): string {
  const link = b.meetingLink.trim();
  const description = [
    link ? `Join the ${meetingProviderLabel(link)}: ${link}` : "",
    b.manageUrl ? `Manage your booking: ${b.manageUrl}` : "",
  ]
    .filter(Boolean)
    .join("\n");
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Pixora//Bookings//EN",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    "BEGIN:VEVENT",
    `UID:booking-${b.id}@pixora`,
    `SEQUENCE:${Math.floor(Date.now() / 1000)}`,
    `DTSTAMP:${icsStamp(new Date())}`,
    `DTSTART:${icsStamp(b.startsAt)}`,
    `DTEND:${icsStamp(b.endsAt)}`,
    `SUMMARY:${icsText(b.businessName ? `${b.title} with ${b.businessName}` : b.title)}`,
  ];
  if (link || b.where) lines.push(`LOCATION:${icsText(link || b.where)}`);
  if (link) lines.push(`URL:${icsText(link)}`);
  if (description) lines.push(`DESCRIPTION:${icsText(description)}`);
  lines.push(`STATUS:${b.cancelled ? "CANCELLED" : "CONFIRMED"}`, "END:VEVENT", "END:VCALENDAR");
  return lines.map(icsFold).join("\r\n") + "\r\n";
}
