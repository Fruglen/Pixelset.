import { db } from "./db";
import { appBaseUrl } from "./mailer";

// M29: Zoom meetings for video-call bookings.
//
// The photographer connects their own Zoom account (user-level OAuth app).
// The server needs ZOOM_CLIENT_ID and ZOOM_CLIENT_SECRET before Connect can
// work at all (ZOOM_REDIRECT_URI is optional, it defaults to
// <APP_URL>/api/studio/zoom/callback). Only the refresh token is stored, on
// StudioProfile.zoomRefreshToken; access tokens live in memory for their
// short life. No token ever goes to the browser.
//
// Everything here uses fetch only and never throws: each call answers with a
// result object so the booking flows can carry on when Zoom is down.

export const ZOOM_OAUTH_BASE = "https://zoom.us/oauth";
export const ZOOM_API_BASE = "https://api.zoom.us/v2";

export function zoomConfigured(): boolean {
  return Boolean(process.env.ZOOM_CLIENT_ID && process.env.ZOOM_CLIENT_SECRET);
}

export function zoomRedirectUri(): string {
  return process.env.ZOOM_REDIRECT_URI || `${appBaseUrl()}/api/studio/zoom/callback`;
}

/** Zoom's consent page for this photographer, or null when the server has no Zoom keys. */
export function zoomConnectUrl(state: string): string | null {
  if (!zoomConfigured()) return null;
  const params = new URLSearchParams({
    response_type: "code",
    client_id: process.env.ZOOM_CLIENT_ID as string,
    redirect_uri: zoomRedirectUri(),
    state,
  });
  return `${ZOOM_OAUTH_BASE}/authorize?${params.toString()}`;
}

// ------------------------------------------------------------------ tokens

export interface ZoomTokens {
  accessToken: string;
  refreshToken: string;
  expiresIn: number; // seconds
}

/** revoked: Zoom refused the refresh token itself, so the photographer has to connect again. */
export type ZoomTokenResult = ZoomTokens | { error: string; revoked: boolean };

function basicAuthHeader(): string {
  const raw = `${process.env.ZOOM_CLIENT_ID ?? ""}:${process.env.ZOOM_CLIENT_SECRET ?? ""}`;
  return `Basic ${Buffer.from(raw, "utf8").toString("base64")}`;
}

/** The request Pixora sends to Zoom's token endpoint (exported for tests). */
export function zoomTokenRequestInit(params: Record<string, string>): RequestInit {
  return {
    method: "POST",
    headers: { Authorization: basicAuthHeader(), "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams(params).toString(),
  };
}

async function tokenRequest(params: Record<string, string>): Promise<ZoomTokenResult> {
  if (!zoomConfigured()) return { error: "Zoom is not set up on this server.", revoked: false };
  try {
    const res = await fetch(`${ZOOM_OAUTH_BASE}/token`, zoomTokenRequestInit(params));
    const json = (await res.json().catch(() => null)) as Record<string, unknown> | null;
    if (!res.ok || !json || typeof json.access_token !== "string") {
      const code = typeof json?.error === "string" ? json.error : "";
      const revoked = code === "invalid_grant" || code === "invalid_token" || code === "unauthorized_client";
      return {
        error: revoked ? "Your Zoom connection was removed or expired. Connect Zoom again." : `Zoom sign in failed (${res.status}).`,
        revoked,
      };
    }
    return {
      accessToken: json.access_token,
      refreshToken: typeof json.refresh_token === "string" ? json.refresh_token : "",
      expiresIn: typeof json.expires_in === "number" ? json.expires_in : 3600,
    };
  } catch {
    return { error: "Could not reach Zoom.", revoked: false };
  }
}

export function exchangeZoomCode(code: string): Promise<ZoomTokenResult> {
  return tokenRequest({ grant_type: "authorization_code", code, redirect_uri: zoomRedirectUri() });
}

export function refreshZoomToken(refreshToken: string): Promise<ZoomTokenResult> {
  return tokenRequest({ grant_type: "refresh_token", refresh_token: refreshToken });
}

/** The connected Zoom account's email (shown as "Connected as ..."). */
export async function zoomEmailFor(accessToken: string): Promise<string> {
  try {
    const res = await fetch(`${ZOOM_API_BASE}/users/me`, { headers: { Authorization: `Bearer ${accessToken}` } });
    if (!res.ok) return "";
    const out = (await res.json().catch(() => null)) as { email?: unknown } | null;
    return typeof out?.email === "string" ? out.email : "";
  } catch {
    return "";
  }
}

export interface ZoomAuthProfile {
  id: string;
  zoomRefreshToken: string;
}

export interface ZoomTokenStore {
  /** Zoom rotates the refresh token on every refresh: keep the new one. */
  saveRefreshToken(profileId: string, previous: string, next: string): Promise<void>;
  /** Zoom refused the refresh token: the connection is gone. */
  markRevoked(profileId: string, previous: string): Promise<void>;
}

// Only replaces the token it refreshed, so a reconnect that happened in the
// meantime is never overwritten by an older flow.
export const dbZoomTokenStore: ZoomTokenStore = {
  async saveRefreshToken(profileId, previous, next) {
    await db.studioProfile.updateMany({ where: { id: profileId, zoomRefreshToken: previous }, data: { zoomRefreshToken: next } });
  },
  async markRevoked(profileId, previous) {
    await db.studioProfile.updateMany({ where: { id: profileId, zoomRefreshToken: previous }, data: { zoomRefreshToken: "" } });
  },
};

interface CachedToken {
  accessToken: string;
  refreshToken: string; // the refresh token stored after this refresh
  expiresAt: number;
}

const globalForZoom = globalThis as unknown as {
  pixoraZoomTokens?: Map<string, CachedToken>;
  pixoraZoomInflight?: Map<string, Promise<{ token: string } | { error: string; revoked: boolean }>>;
};
const tokenCache = (globalForZoom.pixoraZoomTokens ??= new Map<string, CachedToken>());
const inflight = (globalForZoom.pixoraZoomInflight ??= new Map());

/** Test hook and disconnect helper: forget cached access tokens. */
export function forgetZoomTokens(profileId?: string) {
  if (profileId) {
    tokenCache.delete(profileId);
    inflight.delete(profileId);
  } else {
    tokenCache.clear();
    inflight.clear();
  }
}

/** After connecting, keep the access token Zoom just gave so the first meeting needs no refresh. */
export function rememberZoomTokens(profileId: string, tokens: ZoomTokens, now: () => number = Date.now) {
  tokenCache.set(profileId, { accessToken: tokens.accessToken, refreshToken: tokens.refreshToken, expiresAt: now() + tokens.expiresIn * 1000 });
}

/**
 * A valid access token for the photographer. Reuses the cached one until a
 * minute before it expires; otherwise refreshes once (parallel callers share
 * the same refresh) and stores the rotated refresh token.
 */
export async function zoomAccessToken(
  profile: ZoomAuthProfile,
  store: ZoomTokenStore = dbZoomTokenStore,
  now: () => number = Date.now
): Promise<{ token: string } | { error: string; revoked: boolean }> {
  if (!profile.zoomRefreshToken) return { error: "Zoom is not connected.", revoked: true };
  const cached = tokenCache.get(profile.id);
  if (cached && cached.refreshToken === profile.zoomRefreshToken && cached.expiresAt - 60_000 > now()) {
    return { token: cached.accessToken };
  }
  const running = inflight.get(profile.id);
  if (running) return running;
  const job = (async () => {
    const out = await refreshZoomToken(profile.zoomRefreshToken);
    if ("error" in out) {
      tokenCache.delete(profile.id);
      if (out.revoked) await store.markRevoked(profile.id, profile.zoomRefreshToken).catch(() => undefined);
      return { error: out.error, revoked: out.revoked };
    }
    const nextRefresh = out.refreshToken || profile.zoomRefreshToken;
    if (nextRefresh !== profile.zoomRefreshToken) {
      await store.saveRefreshToken(profile.id, profile.zoomRefreshToken, nextRefresh).catch(() => undefined);
    }
    tokenCache.set(profile.id, { accessToken: out.accessToken, refreshToken: nextRefresh, expiresAt: now() + out.expiresIn * 1000 });
    return { token: out.accessToken };
  })();
  inflight.set(profile.id, job);
  try {
    return await job;
  } finally {
    inflight.delete(profile.id);
  }
}

// ---------------------------------------------------------------- meetings

export interface ZoomMeetingInput {
  topic: string;
  startsAt: Date;
  endsAt: Date;
  timezone: string;
  agenda?: string;
}

/** "Session name with Client name", the way the photographer sees it in Zoom. */
export function zoomMeetingTopic(sessionName: string, clientName?: string | null): string {
  const base = (sessionName || "Session").trim();
  const who = (clientName ?? "").trim();
  return (who ? `${base} with ${who}` : base).slice(0, 200);
}

/** Zoom wants start_time as yyyy-MM-ddTHH:mm:ssZ (no milliseconds). */
export function zoomStartTime(d: Date): string {
  return d.toISOString().replace(/\.\d{3}Z$/, "Z");
}

function validTimezone(tz: string): string {
  try {
    if (tz) {
      new Intl.DateTimeFormat("en-US", { timeZone: tz });
      return tz;
    }
  } catch {
    /* fall through */
  }
  return "UTC";
}

/**
 * The JSON body for creating (or, with forUpdate, patching) a meeting.
 * Create sets privacy-friendly defaults: a waiting room so only the
 * photographer lets people in, and no joining before the host. A patch only
 * moves the time and title, so settings the photographer changed in Zoom stay.
 */
export function buildZoomMeetingBody(input: ZoomMeetingInput, forUpdate = false): Record<string, unknown> {
  const duration = Math.max(1, Math.round((input.endsAt.getTime() - input.startsAt.getTime()) / 60_000));
  const base: Record<string, unknown> = {
    topic: input.topic.slice(0, 200),
    start_time: zoomStartTime(input.startsAt),
    duration,
    timezone: validTimezone(input.timezone),
  };
  if (input.agenda) base.agenda = input.agenda.slice(0, 2000);
  if (forUpdate) return base;
  return {
    ...base,
    type: 2, // scheduled meeting
    settings: {
      join_before_host: false,
      waiting_room: true,
      host_video: true,
      participant_video: true,
      mute_upon_entry: false,
      approval_type: 2, // no registration needed
    },
  };
}

type ApiResult = { ok: boolean; status: number; json: Record<string, unknown> | null };

async function zoomApi(token: string, path: string, method: string, body?: Record<string, unknown>): Promise<ApiResult> {
  try {
    const res = await fetch(`${ZOOM_API_BASE}${path}`, {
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
 * Runs one Zoom API call with a fresh token; when Zoom answers 401 (token
 * revoked or expired early) it refreshes once and tries again.
 */
async function withToken(
  profile: ZoomAuthProfile,
  store: ZoomTokenStore,
  call: (token: string) => Promise<ApiResult>
): Promise<ApiResult | { error: string; revoked: boolean }> {
  const first = await zoomAccessToken(profile, store);
  if ("error" in first) return first;
  const out = await call(first.token);
  if (out.status !== 401) return out;
  forgetZoomTokens(profile.id);
  const again = await zoomAccessToken(profile, store);
  if ("error" in again) return again;
  return call(again.token);
}

function apiError(what: string, out: ApiResult): string {
  const msg = typeof out.json?.message === "string" ? `: ${out.json.message}` : "";
  return out.status === 0 ? `Could not reach Zoom to ${what}.` : `Zoom could not ${what} (${out.status}${msg}).`;
}

export type ZoomMeetingResult = { meetingId: string; joinUrl: string } | { error: string; status: number; revoked?: boolean };

export async function createZoomMeeting(
  profile: ZoomAuthProfile,
  input: ZoomMeetingInput,
  store: ZoomTokenStore = dbZoomTokenStore
): Promise<ZoomMeetingResult> {
  const out = await withToken(profile, store, (t) => zoomApi(t, "/users/me/meetings", "POST", buildZoomMeetingBody(input)));
  if ("error" in out) return { error: out.error, status: 0, revoked: out.revoked };
  const id = out.json?.id;
  const joinUrl = out.json?.join_url;
  if (!out.ok || (typeof id !== "number" && typeof id !== "string") || typeof joinUrl !== "string") {
    return { error: apiError("create the meeting", out), status: out.status };
  }
  return { meetingId: String(id), joinUrl };
}

export async function updateZoomMeeting(
  profile: ZoomAuthProfile,
  meetingId: string,
  input: ZoomMeetingInput,
  store: ZoomTokenStore = dbZoomTokenStore
): Promise<{ ok: true } | { error: string; status: number; revoked?: boolean }> {
  const out = await withToken(profile, store, (t) =>
    zoomApi(t, `/meetings/${encodeURIComponent(meetingId)}`, "PATCH", buildZoomMeetingBody(input, true))
  );
  if ("error" in out) return { error: out.error, status: 0, revoked: out.revoked };
  if (out.ok) return { ok: true };
  return { error: apiError("move the meeting", out), status: out.status };
}

/** Deleting a meeting that is already gone counts as done. */
export async function deleteZoomMeeting(
  profile: ZoomAuthProfile,
  meetingId: string,
  store: ZoomTokenStore = dbZoomTokenStore
): Promise<{ ok: true } | { error: string; status: number; revoked?: boolean }> {
  const out = await withToken(profile, store, (t) => zoomApi(t, `/meetings/${encodeURIComponent(meetingId)}`, "DELETE"));
  if ("error" in out) return { error: out.error, status: 0, revoked: out.revoked };
  if (out.ok || out.status === 404) return { ok: true };
  return { error: apiError("delete the meeting", out), status: out.status };
}

/** Disconnect: tell Zoom to drop Pixora's access too (best effort). */
export async function revokeZoomToken(refreshToken: string): Promise<boolean> {
  if (!refreshToken || !zoomConfigured()) return false;
  try {
    const res = await fetch(`${ZOOM_OAUTH_BASE}/revoke`, zoomTokenRequestInit({ token: refreshToken }));
    return res.ok;
  } catch {
    return false;
  }
}
