// Unit tests for video-call bookings: Zoom meetings (M29), Google Meet links
// (M30), which link wins, and the client's contract step on the manage page.
// Every Zoom / Google call here goes to a stubbed fetch; nothing leaves the machine.
import { test, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import {
  buildZoomMeetingBody,
  createZoomMeeting,
  deleteZoomMeeting,
  forgetZoomTokens,
  updateZoomMeeting,
  zoomAccessToken,
  zoomConnectUrl,
  zoomMeetingTopic,
  zoomStartTime,
  zoomTokenRequestInit,
  type ZoomTokenStore,
} from "../src/lib/zoom";
import { bookingInviteIcs, chooseVideoSource, isStandInLink, meetingProviderLabel } from "../src/lib/video-meetings";
import { buildGoogleEventPayload, meetLinkFromEvent, wantsGoogleMeet } from "../src/lib/google-calendar";
import { clientContractLabel, clientContractState, clientSignedContract } from "../src/lib/client-steps";

// ------------------------------------------------------------ fetch stub

interface Call {
  url: string;
  method: string;
  headers: Record<string, string>;
  body: string;
}

const realFetch = globalThis.fetch;
let calls: Call[] = [];
let replies: ((c: Call) => Response)[] = [];

function json(status: number, body: unknown): Response {
  return new Response(status === 204 ? null : JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
}

function stubFetch() {
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const call: Call = {
      url: String(input),
      method: init?.method ?? "GET",
      headers: Object.fromEntries(Object.entries((init?.headers as Record<string, string>) ?? {})),
      body: typeof init?.body === "string" ? init.body : "",
    };
    calls.push(call);
    const next = replies.shift();
    if (!next) throw new Error(`Unexpected fetch ${call.method} ${call.url}`);
    return next(call);
  }) as typeof fetch;
}

function memoryStore() {
  const saved: { previous: string; next: string }[] = [];
  const revoked: string[] = [];
  const store: ZoomTokenStore = {
    async saveRefreshToken(_id, previous, next) {
      saved.push({ previous, next });
    },
    async markRevoked(_id, previous) {
      revoked.push(previous);
    },
  };
  return { store, saved, revoked };
}

const ENV_KEYS = ["ZOOM_CLIENT_ID", "ZOOM_CLIENT_SECRET", "ZOOM_REDIRECT_URI", "APP_URL"] as const;
const savedEnv: Record<string, string | undefined> = {};

beforeEach(() => {
  for (const k of ENV_KEYS) savedEnv[k] = process.env[k];
  process.env.ZOOM_CLIENT_ID = "client-id";
  process.env.ZOOM_CLIENT_SECRET = "client-secret";
  delete process.env.ZOOM_REDIRECT_URI;
  process.env.APP_URL = "https://studio.example.com";
  calls = [];
  replies = [];
  forgetZoomTokens();
  stubFetch();
});

afterEach(() => {
  globalThis.fetch = realFetch;
  for (const k of ENV_KEYS) {
    if (savedEnv[k] === undefined) delete process.env[k];
    else process.env[k] = savedEnv[k];
  }
});

const tokenReply = (access: string, refresh: string, expiresIn = 3600) => () =>
  json(200, { access_token: access, refresh_token: refresh, expires_in: expiresIn, token_type: "bearer" });

// ------------------------------------------------------------ Zoom: connect + tokens

test("zoom connect URL needs the keys and carries client id, callback and state", () => {
  const url = new URL(zoomConnectUrl("state-123") as string);
  assert.equal(url.origin + url.pathname, "https://zoom.us/oauth/authorize");
  assert.equal(url.searchParams.get("response_type"), "code");
  assert.equal(url.searchParams.get("client_id"), "client-id");
  assert.equal(url.searchParams.get("redirect_uri"), "https://studio.example.com/api/studio/zoom/callback");
  assert.equal(url.searchParams.get("state"), "state-123");
  delete process.env.ZOOM_CLIENT_SECRET;
  assert.equal(zoomConnectUrl("x"), null);
});

test("token requests use Basic auth with the app keys and a form body", () => {
  const init = zoomTokenRequestInit({ grant_type: "refresh_token", refresh_token: "r1" });
  const headers = init.headers as Record<string, string>;
  assert.equal(headers.Authorization, `Basic ${Buffer.from("client-id:client-secret").toString("base64")}`);
  assert.equal(headers["Content-Type"], "application/x-www-form-urlencoded");
  assert.equal(init.body, "grant_type=refresh_token&refresh_token=r1");
});

test("access token: refreshes once, stores the rotated refresh token, then reuses the cache", async () => {
  const { store, saved } = memoryStore();
  replies.push(tokenReply("access-1", "refresh-2"));
  const first = await zoomAccessToken({ id: "p1", zoomRefreshToken: "refresh-1" }, store);
  assert.deepEqual(first, { token: "access-1" });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, "https://zoom.us/oauth/token");
  assert.equal(calls[0].method, "POST");
  assert.equal(calls[0].body, "grant_type=refresh_token&refresh_token=refresh-1");
  assert.deepEqual(saved, [{ previous: "refresh-1", next: "refresh-2" }]);

  // The profile now holds the rotated token: the cached access token is used.
  const second = await zoomAccessToken({ id: "p1", zoomRefreshToken: "refresh-2" }, store);
  assert.deepEqual(second, { token: "access-1" });
  assert.equal(calls.length, 1);

  // A different refresh token (reconnected account) never uses the old cache.
  replies.push(tokenReply("access-9", "refresh-10"));
  const other = await zoomAccessToken({ id: "p1", zoomRefreshToken: "refresh-new" }, store);
  assert.deepEqual(other, { token: "access-9" });
  assert.equal(calls.length, 2);
});

test("access token: an expiring token is refreshed, parallel callers share one refresh", async () => {
  const { store } = memoryStore();
  let now = 1_000_000;
  replies.push(tokenReply("a1", "r2", 120));
  await zoomAccessToken({ id: "p2", zoomRefreshToken: "r1" }, store, () => now);
  now += 90_000; // within a minute of expiry
  replies.push(tokenReply("a2", "r3"));
  const [x, y] = await Promise.all([
    zoomAccessToken({ id: "p2", zoomRefreshToken: "r2" }, store, () => now),
    zoomAccessToken({ id: "p2", zoomRefreshToken: "r2" }, store, () => now),
  ]);
  assert.deepEqual(x, { token: "a2" });
  assert.deepEqual(y, { token: "a2" });
  assert.equal(calls.length, 2);
});

test("access token: a refused refresh token marks the connection gone", async () => {
  const { store, revoked } = memoryStore();
  replies.push(() => json(400, { reason: "Invalid Token!", error: "invalid_grant" }));
  const out = await zoomAccessToken({ id: "p3", zoomRefreshToken: "dead" }, store);
  assert.ok("error" in out && out.revoked);
  assert.deepEqual(revoked, ["dead"]);
  // A network failure is not treated as a removed connection.
  replies.push(() => {
    throw new Error("offline");
  });
  const down = await zoomAccessToken({ id: "p3", zoomRefreshToken: "fine" }, store);
  assert.ok("error" in down && !down.revoked);
  assert.deepEqual(revoked, ["dead"]);
});

test("not connected: no token request is made", async () => {
  const out = await zoomAccessToken({ id: "p4", zoomRefreshToken: "" }, memoryStore().store);
  assert.ok("error" in out);
  assert.equal(calls.length, 0);
});

// ------------------------------------------------------------ Zoom: meetings

const meetingInput = {
  topic: zoomMeetingTopic("Headshot call", "Ana Ruiz"),
  startsAt: new Date("2027-03-04T15:30:00.000Z"),
  endsAt: new Date("2027-03-04T16:15:00.000Z"),
  timezone: "America/Chicago",
  agenda: "Headshot call, booked with Pixora",
};

test("meeting body: topic, Zoom time format, duration, timezone and private defaults", () => {
  assert.equal(meetingInput.topic, "Headshot call with Ana Ruiz");
  assert.equal(zoomMeetingTopic("Consult", ""), "Consult");
  assert.equal(zoomStartTime(meetingInput.startsAt), "2027-03-04T15:30:00Z");
  const body = buildZoomMeetingBody(meetingInput);
  assert.equal(body.type, 2);
  assert.equal(body.start_time, "2027-03-04T15:30:00Z");
  assert.equal(body.duration, 45);
  assert.equal(body.timezone, "America/Chicago");
  const settings = body.settings as Record<string, unknown>;
  assert.equal(settings.waiting_room, true);
  assert.equal(settings.join_before_host, false);
  // A move only changes time and title, never the photographer's own Zoom settings.
  const patch = buildZoomMeetingBody(meetingInput, true);
  assert.equal(patch.settings, undefined);
  assert.equal(patch.type, undefined);
  assert.equal(buildZoomMeetingBody({ ...meetingInput, timezone: "Not/AZone" }).timezone, "UTC");
});

test("createZoomMeeting posts to /users/me/meetings and returns the join link", async () => {
  replies.push(tokenReply("tok", "r2"));
  replies.push(() => json(201, { id: 81234567890, join_url: "https://us02web.zoom.us/j/81234567890?pwd=abc", start_url: "https://host-only" }));
  const out = await createZoomMeeting({ id: "m1", zoomRefreshToken: "r1" }, meetingInput, memoryStore().store);
  assert.deepEqual(out, { meetingId: "81234567890", joinUrl: "https://us02web.zoom.us/j/81234567890?pwd=abc" });
  const call = calls[1];
  assert.equal(call.url, "https://api.zoom.us/v2/users/me/meetings");
  assert.equal(call.method, "POST");
  assert.equal(call.headers.Authorization, "Bearer tok");
  const sent = JSON.parse(call.body);
  assert.equal(sent.topic, "Headshot call with Ana Ruiz");
  assert.equal(sent.duration, 45);
  assert.ok(!JSON.stringify(out).includes("host-only"), "the host link is never kept");
});

test("a 401 from Zoom refreshes the token once and retries", async () => {
  replies.push(tokenReply("old", "r2"));
  replies.push(() => json(401, { code: 124, message: "Invalid access token." }));
  replies.push(tokenReply("fresh", "r3"));
  replies.push(() => json(201, { id: "55", join_url: "https://zoom.us/j/55" }));
  const out = await createZoomMeeting({ id: "m2", zoomRefreshToken: "r1" }, meetingInput, memoryStore().store);
  assert.deepEqual(out, { meetingId: "55", joinUrl: "https://zoom.us/j/55" });
  assert.equal(calls[3].headers.Authorization, "Bearer fresh");
});

test("Zoom errors come back as results, never throws", async () => {
  replies.push(tokenReply("tok", "r2"));
  replies.push(() => json(429, { code: 429, message: "Too many requests" }));
  const out = await createZoomMeeting({ id: "m3", zoomRefreshToken: "r1" }, meetingInput, memoryStore().store);
  assert.ok("error" in out);
  assert.equal(out.status, 429);
  assert.match(out.error, /Too many requests/);
});

test("updateZoomMeeting patches the meeting; deleting a gone meeting counts as done", async () => {
  replies.push(tokenReply("tok", "r2"));
  replies.push(() => json(204, null));
  const moved = await updateZoomMeeting({ id: "m4", zoomRefreshToken: "r1" }, "777", meetingInput, memoryStore().store);
  assert.deepEqual(moved, { ok: true });
  assert.equal(calls[1].url, "https://api.zoom.us/v2/meetings/777");
  assert.equal(calls[1].method, "PATCH");
  assert.equal(JSON.parse(calls[1].body).start_time, "2027-03-04T15:30:00Z");

  replies.push(() => json(404, { code: 3001, message: "Meeting does not exist" }));
  const gone = await deleteZoomMeeting({ id: "m4", zoomRefreshToken: "r2" }, "777", memoryStore().store);
  assert.deepEqual(gone, { ok: true });
  assert.equal(calls[2].method, "DELETE");

  replies.push(() => json(404, { code: 3001, message: "Meeting does not exist" }));
  const missing = await updateZoomMeeting({ id: "m4", zoomRefreshToken: "r2" }, "777", meetingInput, memoryStore().store);
  assert.ok("error" in missing && missing.status === 404, "a 404 on move lets the caller create a new meeting");
});

// ------------------------------------------------------------ which link wins

test("which link wins: fixed link, then Zoom, then Meet, then the free room", () => {
  const video = { locationType: "VIDEO", meetingLink: "", location: "" };
  assert.equal(chooseVideoSource(video, { zoomConnected: true, meetOn: true }), "ZOOM");
  assert.equal(chooseVideoSource(video, { zoomConnected: false, meetOn: true }), "MEET");
  assert.equal(chooseVideoSource(video, { zoomConnected: false, meetOn: false }), "AUTO");
  assert.equal(chooseVideoSource({ ...video, meetingLink: "https://my.room/x" }, { zoomConnected: true, meetOn: true }), "FIXED");
  const zoomType = { locationType: "ZOOM", meetingLink: "", location: "https://zoom.us/j/111" };
  assert.equal(chooseVideoSource(zoomType, { zoomConnected: true, meetOn: true }), "ZOOM");
  assert.equal(chooseVideoSource(zoomType, { zoomConnected: false, meetOn: true }), "STATIC_ZOOM");
  assert.equal(chooseVideoSource({ locationType: "IN_PERSON" }, { zoomConnected: true, meetOn: true }), "NONE");
  assert.equal(chooseVideoSource(null, { zoomConnected: true, meetOn: true }), "NONE");
});

test("stand-in links may be replaced, real ones are kept", () => {
  assert.equal(isStandInLink("", null), true);
  assert.equal(isStandInLink("https://meet.jit.si/pixora-consult-ab12cd", null), true);
  assert.equal(isStandInLink("https://zoom.us/j/111", { locationType: "ZOOM", location: "https://zoom.us/j/111" }), true);
  assert.equal(isStandInLink("https://us02web.zoom.us/j/999?pwd=x", { locationType: "ZOOM", location: "https://zoom.us/j/111" }), false);
  assert.equal(isStandInLink("https://meet.google.com/abc-defg-hij", null), false);
  assert.equal(meetingProviderLabel("https://us02web.zoom.us/j/9"), "Zoom");
  assert.equal(meetingProviderLabel("https://meet.google.com/abc-defg-hij"), "Google Meet");
  assert.equal(meetingProviderLabel("https://meet.jit.si/pixora-x"), "video call");
  assert.equal(meetingProviderLabel("https://evilzoom.us.example.com/j/1"), "video call");
});

// ------------------------------------------------------------ Google Meet

const booking = {
  id: "bk_1",
  title: "Brand consult",
  startsAt: new Date("2027-05-01T17:00:00.000Z"),
  endsAt: new Date("2027-05-01T17:30:00.000Z"),
  status: "CONFIRMED",
  googleEventId: "",
  meetingLink: "https://meet.jit.si/pixora-brand-consult-x1y2z3",
  contact: { name: "Sam Lee", email: "sam@example.com" },
  sessionType: { locationType: "VIDEO", meetingLink: "", location: "" },
};

test("Meet payload asks for a hangoutsMeet conference with a per-booking request id", () => {
  const p = buildGoogleEventPayload(booking, { requestMeet: true });
  assert.deepEqual(p.conferenceData, {
    createRequest: { requestId: "pixora-bk_1", conferenceSolutionKey: { type: "hangoutsMeet" } },
  });
  assert.equal(p.summary, "Brand consult, Sam Lee");
  assert.deepEqual(p.start, { dateTime: "2027-05-01T17:00:00.000Z" });
  // The stand-in room is not advertised when Meet is replacing it.
  assert.ok(!String(p.description).includes("meet.jit.si"));
  assert.equal(p.location, undefined);
});

test("without Meet the event carries the booking's own join link", () => {
  const p = buildGoogleEventPayload({ ...booking, meetingLink: "https://us02web.zoom.us/j/42" });
  assert.equal(p.conferenceData, undefined);
  assert.equal(p.location, "https://us02web.zoom.us/j/42");
  assert.match(String(p.description), /Join: https:\/\/us02web\.zoom\.us\/j\/42/);
});

test("Meet is only requested when the switch is on and Zoom does not win", () => {
  const profile = { googleRefreshToken: "g", googleCalendarId: "primary", googleMeetLinks: true, zoomRefreshToken: "" };
  assert.equal(wantsGoogleMeet(profile, booking), true);
  assert.equal(wantsGoogleMeet({ ...profile, googleMeetLinks: false }, booking), false);
  assert.equal(wantsGoogleMeet({ ...profile, zoomRefreshToken: "z" }, booking), false, "Zoom wins when connected");
  delete process.env.ZOOM_CLIENT_ID; // Zoom keys missing: a stored token can't make meetings, so Meet steps in
  assert.equal(wantsGoogleMeet({ ...profile, zoomRefreshToken: "z" }, booking), true);
  assert.equal(wantsGoogleMeet(profile, { ...booking, sessionType: { locationType: "VIDEO", meetingLink: "https://fixed.link/room", location: "" } }), false);
  assert.equal(wantsGoogleMeet(profile, { ...booking, sessionType: { locationType: "IN_PERSON", meetingLink: "", location: "Studio" } }), false);
  assert.equal(wantsGoogleMeet(profile, { ...booking, meetingLink: "https://us02web.zoom.us/j/1" }), false, "a real link is kept");
  assert.equal(wantsGoogleMeet(profile, { ...booking, meetingLink: "https://meet.google.com/abc-defg-hij" }), true);
});

test("the Meet link is read from hangoutLink or the conference entry points", () => {
  assert.equal(meetLinkFromEvent({ id: "e1", hangoutLink: "https://meet.google.com/aaa-bbbb-ccc" }), "https://meet.google.com/aaa-bbbb-ccc");
  assert.equal(
    meetLinkFromEvent({
      id: "e1",
      conferenceData: { entryPoints: [{ entryPointType: "phone", uri: "tel:+1" }, { entryPointType: "video", uri: "https://meet.google.com/x-y-z" }] },
    }),
    "https://meet.google.com/x-y-z"
  );
  assert.equal(meetLinkFromEvent({ id: "e1", conferenceData: { createRequest: { status: { statusCode: "pending" } } } }), "");
  assert.equal(meetLinkFromEvent(null), "");
});

// ------------------------------------------------------------ calendar invite

test("the confirmation's calendar file carries the time and the join link", () => {
  const ics = bookingInviteIcs({
    id: "bk_1",
    title: "Brand consult",
    startsAt: booking.startsAt,
    endsAt: booking.endsAt,
    businessName: "Lumen Studio",
    where: "Video call: https://us02web.zoom.us/j/42",
    meetingLink: "https://us02web.zoom.us/j/42",
    manageUrl: "https://studio.example.com/book/manage/t1",
  });
  assert.match(ics, /BEGIN:VEVENT/);
  assert.match(ics, /UID:booking-bk_1@pixora/);
  assert.match(ics, /DTSTART:20270501T170000Z/);
  assert.match(ics, /URL:https:\/\/us02web\.zoom\.us\/j\/42/);
  assert.match(ics, /LOCATION:https:\/\/us02web\.zoom\.us\/j\/42/);
  assert.match(ics.replace(/\r\n /g, ""), /Join the Zoom: https:\/\/us02web\.zoom\.us\/j\/42/);
  assert.ok(ics.split("\r\n").every((l) => l.length <= 75));
});

// ------------------------------------------------------------ client's contract step

test("the client's contract step is done once the client signed", () => {
  const base = { status: "SENT", signedAt: null, secondSignerEmail: "", secondSignedAt: null, requireBusinessSignature: true, businessSignedAt: null };
  assert.equal(clientSignedContract(base), false);
  assert.equal(clientContractState(base), "TO_SIGN");
  assert.equal(clientContractLabel(base), "Ready for your signature");

  const signedByClient = { ...base, signedAt: new Date() };
  assert.equal(clientSignedContract(signedByClient), true);
  assert.equal(clientContractState(signedByClient), "WAITING_PHOTOGRAPHER");
  assert.equal(clientContractLabel(signedByClient), "Signed by you, waiting for the photographer's signature");

  const second = { ...signedByClient, requireBusinessSignature: false, secondSignerEmail: "partner@example.com" };
  assert.equal(clientContractState(second), "WAITING_SECOND");

  const full = { ...signedByClient, status: "SIGNED", businessSignedAt: new Date() };
  assert.equal(clientContractState(full), "SIGNED");
  assert.equal(clientContractLabel(full), "Signed");
  assert.equal(clientSignedContract(null), true, "no contract, nothing to sign");
});
