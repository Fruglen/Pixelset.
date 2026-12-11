import { db } from "./db";
import { appBaseUrl } from "./mailer";
import { chooseVideoSource, isMeetLink, isStandInLink, syncBookingVideo, type VideoTypeLike } from "./video-meetings";
import { zoomConfigured } from "./zoom";

// Night build follow-up (Studio): two way Google Calendar sync.
//
// The integration is fully credential gated, per the owner's order for
// external services: the server needs GOOGLE_CLIENT_ID and
// GOOGLE_CLIENT_SECRET (GOOGLE_REDIRECT_URI optional) before the Connect
// button can work at all, and every state without them says so honestly.
// When a photographer connects:
//   - bookings are pushed to their Google calendar (create / update /
//     delete mirrored from the booking status), and
//   - their personal events are read back through the freebusy API into a
//     busy cache (googleBusyJson) that the availability engine treats as
//     blocked time, so personal events stop double bookings.
// Nothing in here throws into a booking flow: sync is best effort and the
// settings page reports the last sync time and result.

const CALENDAR_SCOPE = [
  "https://www.googleapis.com/auth/calendar.events",
  "https://www.googleapis.com/auth/calendar.freebusy",
  "https://www.googleapis.com/auth/userinfo.email",
  "openid",
].join(" ");

export function googleOAuthConfigured(): boolean {
  return Boolean(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET);
}

function redirectUri(): string {
  return process.env.GOOGLE_REDIRECT_URI || `${appBaseUrl()}/api/studio/google/callback`;
}

export function googleConnectUrl(state: string): string | null {
  if (!googleOAuthConfigured()) return null;
  const params = new URLSearchParams({
    client_id: process.env.GOOGLE_CLIENT_ID as string,
    redirect_uri: redirectUri(),
    response_type: "code",
    scope: CALENDAR_SCOPE,
    access_type: "offline",
    prompt: "consent",
    state,
  });
  return `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`;
}

interface GoogleProfileLike {
  googleRefreshToken: string;
  googleCalendarId: string;
  // M30: Google Meet link per booking (and M29: Zoom wins when connected)
  googleMeetLinks?: boolean;
  zoomRefreshToken?: string;
}

async function tokenRequest(params: Record<string, string>): Promise<Record<string, unknown> | null> {
  try {
    const res = await fetch("https://oauth2.googleapis.com/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams(params).toString(),
    });
    if (!res.ok) return null;
    return (await res.json()) as Record<string, unknown>;
  } catch {
    return null;
  }
}

export async function exchangeGoogleCode(
  code: string
): Promise<{ refreshToken: string; accessToken: string } | { error: string }> {
  const out = await tokenRequest({
    code,
    client_id: process.env.GOOGLE_CLIENT_ID as string,
    client_secret: process.env.GOOGLE_CLIENT_SECRET as string,
    redirect_uri: redirectUri(),
    grant_type: "authorization_code",
  });
  if (!out?.access_token) return { error: "Google did not complete the sign in. Try connecting again." };
  return {
    accessToken: String(out.access_token),
    refreshToken: typeof out.refresh_token === "string" ? out.refresh_token : "",
  };
}

export async function googleEmailFor(accessToken: string): Promise<string> {
  try {
    const res = await fetch("https://www.googleapis.com/oauth2/v2/userinfo", {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    if (!res.ok) return "";
    const out = (await res.json()) as { email?: string };
    return out.email ?? "";
  } catch {
    return "";
  }
}

async function accessTokenFor(profile: GoogleProfileLike): Promise<string | null> {
  if (!profile.googleRefreshToken) return null;
  const out = await tokenRequest({
    refresh_token: profile.googleRefreshToken,
    client_id: process.env.GOOGLE_CLIENT_ID as string,
    client_secret: process.env.GOOGLE_CLIENT_SECRET as string,
    grant_type: "refresh_token",
  });
  return out?.access_token ? String(out.access_token) : null;
}

export interface BusyBlock {
  start: string; // ISO
  end: string; // ISO
  title: string;
}

export function parseBusyJson(json: string | null | undefined): BusyBlock[] {
  if (!json) return [];
  try {
    const raw = JSON.parse(json);
    if (!Array.isArray(raw)) return [];
    return raw
      .filter((b): b is BusyBlock => !!b && typeof b.start === "string" && typeof b.end === "string")
      .map((b) => ({ start: b.start, end: b.end, title: typeof b.title === "string" ? b.title : "Personal event" }));
  } catch {
    return [];
  }
}

/** Read the photographer's personal events (freebusy) into the busy cache. */
export async function refreshGoogleBusy(
  profile: { id: string } & GoogleProfileLike,
  days = 60
): Promise<{ ok: boolean; count: number; detail: string }> {
  const token = await accessTokenFor(profile);
  if (!token) return { ok: false, count: 0, detail: "Google connection expired, reconnect in Studio Settings." };
  const calendarId = profile.googleCalendarId || "primary";
  try {
    const res = await fetch("https://www.googleapis.com/calendar/v3/freeBusy", {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        timeMin: new Date().toISOString(),
        timeMax: new Date(Date.now() + days * 86_400_000).toISOString(),
        items: [{ id: calendarId }],
      }),
    });
    if (!res.ok) return { ok: false, count: 0, detail: `Google freebusy read failed (${res.status}).` };
    const out = (await res.json()) as {
      calendars?: Record<string, { busy?: { start: string; end: string }[] }>;
    };
    const busy = (out.calendars?.[calendarId]?.busy ?? []).map((b) => ({
      start: b.start,
      end: b.end,
      title: "Personal event",
    }));
    await db.studioProfile.update({
      where: { id: profile.id },
      data: { googleBusyJson: JSON.stringify(busy), googleSyncAt: new Date() },
    });
    return { ok: true, count: busy.length, detail: `Read ${busy.length} personal event${busy.length === 1 ? "" : "s"} from Google Calendar.` };
  } catch {
    return { ok: false, count: 0, detail: "Could not reach Google Calendar." };
  }
}

interface BookingLike {
  id: string;
  title: string;
  startsAt: Date;
  endsAt: Date;
  status: string;
  googleEventId: string;
  meetingLink?: string;
  contact?: { name: string; email: string } | null;
  sessionType?: VideoTypeLike | null;
}

/** M30: should this booking's Google event carry a new Google Meet conference? */
export function wantsGoogleMeet(profile: GoogleProfileLike, booking: BookingLike): boolean {
  const source = chooseVideoSource(booking.sessionType, {
    zoomConnected: zoomConfigured() && !!profile.zoomRefreshToken,
    meetOn: !!profile.googleMeetLinks,
  });
  if (source !== "MEET") return false;
  // Keep a Meet link the booking already has; replace only a stand-in.
  return isStandInLink(booking.meetingLink, booking.sessionType) || isMeetLink(booking.meetingLink);
}

/**
 * The Google Calendar event body for a booking (pure, unit tested).
 * With requestMeet the event asks Google for a Meet conference; the request id
 * is fixed per booking, so asking again for the same event is ignored by
 * Google instead of making a second conference.
 */
export function buildGoogleEventPayload(booking: BookingLike, opts: { requestMeet?: boolean } = {}): Record<string, unknown> {
  const link = (booking.meetingLink ?? "").trim();
  // A stand-in room is not worth showing when a Meet link is about to replace it.
  const showLink = link && !(opts.requestMeet && isStandInLink(link, booking.sessionType));
  const payload: Record<string, unknown> = {
    summary: booking.contact?.name ? `${booking.title}, ${booking.contact.name}` : booking.title,
    description: [
      `Pixora booking${booking.contact?.email ? ` for ${booking.contact.email}` : ""}. Status: ${booking.status}.`,
      showLink ? `Join: ${link}` : "",
    ]
      .filter(Boolean)
      .join("\n"),
    start: { dateTime: booking.startsAt.toISOString() },
    end: { dateTime: booking.endsAt.toISOString() },
  };
  if (showLink) payload.location = link;
  if (opts.requestMeet) {
    payload.conferenceData = {
      createRequest: { requestId: `pixora-${booking.id}`, conferenceSolutionKey: { type: "hangoutsMeet" } },
    };
  }
  return payload;
}

/** The Meet join link from a Google event response, if Google made one. */
export function meetLinkFromEvent(json: Record<string, unknown> | null): string {
  if (!json) return "";
  if (typeof json.hangoutLink === "string" && json.hangoutLink) return json.hangoutLink;
  const conf = json.conferenceData as { entryPoints?: { entryPointType?: string; uri?: string }[] } | undefined;
  const video = conf?.entryPoints?.find((e) => e.entryPointType === "video" && typeof e.uri === "string");
  return video?.uri ?? "";
}

async function googleFetch(
  token: string,
  path: string,
  method: string,
  body?: Record<string, unknown>
): Promise<{ ok: boolean; status: number; json: Record<string, unknown> | null }> {
  try {
    const res = await fetch(`https://www.googleapis.com/calendar/v3${path}`, {
      method,
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: body ? JSON.stringify(body) : undefined,
    });
    const json = res.status === 204 ? null : ((await res.json().catch(() => null)) as Record<string, unknown> | null);
    return { ok: res.ok, status: res.status, json };
  } catch {
    return { ok: false, status: 0, json: null };
  }
}

/**
 * Create or update the Google event for a booking. Returns the event id and,
 * when the booking gets a Google Meet conference (M30), its join link.
 */
export async function pushBookingEvent(
  profile: GoogleProfileLike,
  booking: BookingLike
): Promise<{ eventId: string; meetLink: string } | { error: string }> {
  const token = await accessTokenFor(profile);
  if (!token) return { error: "Google connection expired, reconnect in Studio Settings." };
  const calendarId = encodeURIComponent(profile.googleCalendarId || "primary");
  const meet = wantsGoogleMeet(profile, booking);
  if (booking.googleEventId) {
    // Only ask for a conference when the booking still has a stand-in link.
    const patchMeet = meet && isStandInLink(booking.meetingLink, booking.sessionType);
    const out = await googleFetch(
      token,
      `/calendars/${calendarId}/events/${encodeURIComponent(booking.googleEventId)}?conferenceDataVersion=1`,
      "PATCH",
      buildGoogleEventPayload(booking, { requestMeet: patchMeet })
    );
    if (out.ok) return { eventId: booking.googleEventId, meetLink: meet ? meetLinkFromEvent(out.json) : "" };
    if (out.status !== 404 && out.status !== 410) return { error: `Google event update failed (${out.status}).` };
    // Event was deleted on Google's side: fall through and recreate it.
  }
  const out = await googleFetch(
    token,
    `/calendars/${calendarId}/events?conferenceDataVersion=1`,
    "POST",
    buildGoogleEventPayload(booking, { requestMeet: meet })
  );
  if (out.ok && out.json?.id) return { eventId: String(out.json.id), meetLink: meet ? meetLinkFromEvent(out.json) : "" };
  return { error: `Google event create failed (${out.status}).` };
}

/** Save the event id and a new Meet link (only over a stand-in or an older Meet link). */
async function saveGoogleResult(booking: BookingLike, out: { eventId: string; meetLink: string }): Promise<void> {
  const eventChanged = out.eventId !== booking.googleEventId;
  const current = booking.meetingLink ?? "";
  const linkChanged =
    !!out.meetLink && out.meetLink !== current && (isStandInLink(current, booking.sessionType) || isMeetLink(current));
  if (linkChanged) {
    // Written only if nobody changed the link meanwhile (a Zoom meeting wins).
    const saved = await db.booking.updateMany({
      where: { id: booking.id, meetingLink: current },
      data: { meetingLink: out.meetLink, ...(eventChanged ? { googleEventId: out.eventId } : {}) },
    });
    if (saved.count > 0) return;
  }
  if (eventChanged) await db.booking.update({ where: { id: booking.id }, data: { googleEventId: out.eventId } });
}

export async function deleteBookingEvent(profile: GoogleProfileLike, booking: BookingLike): Promise<boolean> {
  if (!booking.googleEventId) return true;
  const token = await accessTokenFor(profile);
  if (!token) return false;
  const calendarId = encodeURIComponent(profile.googleCalendarId || "primary");
  const out = await googleFetch(token, `/calendars/${calendarId}/events/${encodeURIComponent(booking.googleEventId)}`, "DELETE");
  return out.ok || out.status === 404 || out.status === 410;
}

const SYNCED_STATUSES = ["CONFIRMED", "PENDING", "AWAITING_CLIENT", "COMPLETED"];

/**
 * Mirror one booking to Google Calendar (best effort, never throws).
 * Cancelled bookings have their event removed; live bookings are created or
 * updated. Does nothing when sync is off or Google is not connected.
 */
export async function syncBookingToGoogle(bookingId: string): Promise<{ synced: boolean; detail: string }> {
  // M29: the booking's Zoom meeting follows it first (create on confirm, move
  // on reschedule, delete on cancel), so the Google event carries the join
  // link. Every place that mirrors a booking change already calls this.
  await syncBookingVideo(bookingId, "sync");
  try {
    const booking = await db.booking.findUnique({
      where: { id: bookingId },
      include: { contact: { select: { name: true, email: true } }, sessionType: { select: { locationType: true, meetingLink: true, location: true } } },
    });
    if (!booking) return { synced: false, detail: "Booking not found" };
    const profile = await db.studioProfile.findUnique({ where: { userId: booking.userId } });
    if (!profile || !profile.googleCalendarSync || !profile.googleRefreshToken) {
      return { synced: false, detail: "Google Calendar is not connected" };
    }
    if (booking.status === "CANCELLED") {
      if (!booking.googleEventId) return { synced: true, detail: "No Google event to remove" };
      const removed = await deleteBookingEvent(profile, booking);
      if (removed) {
        await db.booking.update({ where: { id: booking.id }, data: { googleEventId: "" } });
        return { synced: true, detail: "Removed from Google Calendar" };
      }
      return { synced: false, detail: "Could not remove the Google event" };
    }
    if (!SYNCED_STATUSES.includes(booking.status)) {
      return { synced: false, detail: `Bookings with status ${booking.status} are not mirrored` };
    }
    const out = await pushBookingEvent(profile, booking);
    if ("error" in out) return { synced: false, detail: out.error };
    await saveGoogleResult(booking, out);
    return { synced: true, detail: out.meetLink ? "Mirrored to Google Calendar with a Google Meet link" : "Mirrored to Google Calendar" };
  } catch {
    return { synced: false, detail: "Google sync failed" };
  }
}

/** Push every upcoming live booking that has no Google event yet, then refresh the busy cache. */
export async function syncAllBookingsToGoogle(
  userId: string
): Promise<{ pushed: number; busy: number; detail: string }> {
  const profile = await db.studioProfile.findUnique({ where: { userId } });
  if (!profile || !profile.googleRefreshToken) return { pushed: 0, busy: 0, detail: "Google Calendar is not connected" };
  if (!googleOAuthConfigured()) return { pushed: 0, busy: 0, detail: "Google Calendar is not configured on this server" };
  const bookings = await db.booking.findMany({
    where: {
      userId,
      status: { in: SYNCED_STATUSES },
      endsAt: { gt: new Date(Date.now() - 86_400_000) },
    },
    include: { contact: { select: { name: true, email: true } }, sessionType: { select: { locationType: true, meetingLink: true, location: true } } },
    orderBy: { startsAt: "asc" },
    take: 200,
  });
  let pushed = 0;
  for (const b of bookings) {
    const out = await pushBookingEvent(profile, b);
    if ("eventId" in out) {
      pushed++;
      await saveGoogleResult(b, out);
    }
  }
  const busy = await refreshGoogleBusy(profile);
  return {
    pushed,
    busy: busy.count,
    detail: `Pushed ${pushed} booking${pushed === 1 ? "" : "s"} to Google Calendar. ${busy.detail}`,
  };
}
