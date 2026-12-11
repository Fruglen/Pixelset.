// The client gallery calls, typed from the server code (not guessed):
//   GET  /api/v1/galleries/{slug}            src/app/api/v1/galleries/[slug]/route.ts
//   GET  /api/v1/galleries/{slug}/favorites  src/app/api/v1/galleries/[slug]/favorites/route.ts
//   GET  /api/v1/galleries/{slug}/downloads  src/app/api/v1/galleries/[slug]/downloads/route.ts
//   POST /api/gallery/{slug}/unlock          src/app/api/gallery/[slug]/unlock/route.ts
//   POST /api/gallery/{slug}/favorites       src/app/api/gallery/[slug]/favorites/route.ts
//   POST /api/gallery/lists/{id}/toggle      src/app/api/gallery/lists/[id]/toggle/route.ts
//   GET  /api/download                       src/app/api/download/route.ts
// A visitor is held in the signed gallery cookie, which the phone keeps, so
// every call sends credentials (see http.ts). No React Native imports here.

import { ApiError, buildUrl, createClient, type FetchLike } from "./http";

/** IMAGE | VIDEO | RAW from upload, EMBED for a linked YouTube or Vimeo film. */
export type MediaType = "IMAGE" | "VIDEO" | "RAW" | "EMBED" | (string & {});

export type GalleryInfo = {
  name: string;
  slug: string;
  studio: string;
  /** "2026-06-14", a calendar day with no time zone. */
  eventDate: string | null;
  expiresAt: string | null;
  favoritesEnabled: boolean;
  downloadEnabled: boolean;
  /** The email this visitor identified with, or null. */
  signedInAs: string | null;
};

export type GallerySet = { id: string; name: string; description: string };

export type GalleryPhoto = {
  id: string;
  setId: string;
  /** null when the photographer hides filenames. */
  filename: string | null;
  mediaType: MediaType;
  width: number | null;
  height: number | null;
  durationSec: number | null;
  /** Relative to the server ("/api/preview/{id}?w=640"); a film's poster, or null. */
  thumbUrl: string | null;
  previewUrl: string | null;
  /** Only for EMBED films. */
  embedUrl: string | null;
};

export type GalleryPage = { gallery: GalleryInfo; sets: GallerySet[]; photos: GalleryPhoto[]; nextCursor: string | null };

export type FavoritePhoto = { id: string; filename: string | null; note: string; thumbUrl: string | null };
export type FavoriteList = {
  id: string;
  name: string;
  instructions: string;
  selectionLimit: number | null;
  submittedAt: string | null;
  shared: boolean;
  photos: FavoritePhoto[];
};
export type FavoritesResponse = { lists: FavoriteList[] };

export type DownloadSize = { id: string; label: string; longEdgePx: number | null };
export type DownloadsInfo = {
  enabled: boolean;
  singlePhoto: boolean;
  wholeGallery: boolean;
  films: boolean;
  sizes: DownloadSize[];
  pin: { forWholeGallery: boolean; forSinglePhoto: boolean };
  emailNeeded: { forSinglePhoto: boolean; forWholeGallery: boolean; invitedClientsOnly: boolean };
  signedInAs: string | null;
  setsWithDownloadsOff: string[];
  how: { singlePhoto: string; wholeGallery: string; favoriteList: string };
};

export type IdentifyResult = { ok: true; needsVerification: boolean };
export type VerifyRequestResult = { ok: true; required: boolean };
export type NewList = { id: string; name: string; instructions: string; selectionLimit: number | null; existing?: boolean };
export type ToggleResult = { favorited: boolean };
export type ZipManifest = { total: number; parts: { part: number; files: number }[] };
export type EmailedZip = { ok: true; queued: true; token: string; link: string; email: string };
export type DownloadedFile = { bytes: ArrayBuffer; filename: string; contentType: string };

/**
 * Why a gallery, list or download can't be opened yet, from the server's
 * `reason` field or its needsEmail / needsVerification flags.
 * "verify" means the email has to be confirmed with an emailed code.
 */
export type GateReason = "password" | "email" | "verify" | "prerelease" | "expired";

export function gateReason(e: unknown): GateReason | null {
  if (!(e instanceof ApiError)) return null;
  const r = e.reason;
  if (r === "password" || r === "email" || r === "verify" || r === "prerelease" || r === "expired") return r;
  if (e.data.needsVerification === true) return "verify";
  if (e.data.needsEmail === true) return "email";
  return null;
}

/** The server's address for a path it returned ("/api/preview/x?w=640"). */
export function absUrl(base: string, path: string | null | undefined): string | null {
  if (!path) return null;
  if (/^https?:\/\//i.test(path)) return path;
  return `${base.replace(/\/+$/, "")}${path.startsWith("/") ? path : `/${path}`}`;
}

/** Fill the downloads `how` pattern: {photoId} {sizeId} {pin} {listId}. */
export function fillTemplate(tpl: string, vars: Record<string, string | undefined>): string {
  return tpl.replace(/\{(\w+)\}/g, (_, k: string) => encodeURIComponent(vars[k] ?? ""));
}

/** "attachment; filename=\"IMG_1.jpg\"" -> "IMG_1.jpg"; a safe fallback otherwise. */
export function filenameFromDisposition(header: string | null | undefined, fallback: string): string {
  const star = header?.match(/filename\*=(?:UTF-8'')?([^;]+)/i);
  let name = "";
  if (star) {
    try {
      name = decodeURIComponent(star[1].trim().replace(/^"|"$/g, ""));
    } catch {
      name = "";
    }
  }
  if (!name) name = header?.match(/filename="?([^";]+)"?/i)?.[1]?.trim() ?? "";
  name = name.replace(/[\\/:*?"<>|\u0000-\u001f]/g, "_").trim();
  return name || fallback;
}

const FRIENDLY_DOWNLOAD: Record<number, string> = {
  401: "Please enter your details to download.",
  403: "This download isn't allowed.",
  404: "That photo isn't there any more.",
  429: "Too many tries. Please wait a few minutes.",
  502: "The photo couldn't be prepared. Please try again.",
};

/** A short-lived pass for /api/download, so a download needs no cookie (Android, the browser). */
export type DownloadTicket = { ticket: string; expiresAt: string; ttlSeconds: number };

/** Add a download ticket to an /api/download address. */
export function withTicket(url: string, ticket: string | null | undefined): string {
  if (!ticket) return url;
  const clean = url.replace(/([?&])t=[^&#]*(&)?/, (_m, a: string, b?: string) => (b ? a : "")).replace(/[?&]$/, "");
  return `${clean}${clean.includes("?") ? "&" : "?"}t=${encodeURIComponent(ticket)}`;
}

/** Sent on the download checks so the server knows this is a phone (desktop-only ZIP rule). */
export const PHONE_AGENT = "PixoraGallery/1.0 (Mobile)";

export type GalleryApi = ReturnType<typeof createGalleryApi>;

export function createGalleryApi(base: string, fetcher: FetchLike = (i, init) => fetch(i, init)) {
  const client = createClient(base, fetcher);
  const g = (slug: string) => `/api/v1/galleries/${encodeURIComponent(slug)}`;
  const unlock = (slug: string) => `/api/gallery/${encodeURIComponent(slug)}/unlock`;

  /** Pattern from the downloads info, or the documented one if the server left it out. */
  function pattern(info: Pick<DownloadsInfo, "how"> | null, slug: string, kind: keyof DownloadsInfo["how"]): string {
    const s = encodeURIComponent(slug);
    const fallback = {
      singlePhoto: `/api/download?slug=${s}&photo={photoId}&size={sizeId}&pin={pin}`,
      wholeGallery: `/api/download?slug=${s}&all=1&size={sizeId}&pin={pin}`,
      favoriteList: `/api/download?slug=${s}&list={listId}&size={sizeId}&pin={pin}`,
    }[kind];
    return info?.how?.[kind] || fallback;
  }

  function zipPath(slug: string, info: Pick<DownloadsInfo, "how"> | null, o: { size: string; pin?: string; listId?: string }): string {
    return o.listId
      ? fillTemplate(pattern(info, slug, "favoriteList"), { listId: o.listId, sizeId: o.size, pin: o.pin })
      : fillTemplate(pattern(info, slug, "wholeGallery"), { sizeId: o.size, pin: o.pin });
  }

  return {
    base,

    /**
     * Read a gallery page. Pass `password` once, when the visitor types it:
     * the server checks it and remembers it in the gallery cookie.
     */
    read(slug: string, o: { setId?: string; cursor?: string | null; limit?: number; password?: string } = {}): Promise<GalleryPage> {
      const headers: Record<string, string> = {};
      if (o.password) headers["X-Gallery-Password"] = o.password;
      return client.get<GalleryPage>(g(slug), { setId: o.setId, limit: o.limit, cursor: o.cursor }, headers);
    },

    /** The visitor's own lists, or one shared list by its token. */
    favorites(slug: string, o: { share?: string } = {}): Promise<FavoritesResponse> {
      return client.get<FavoritesResponse>(`${g(slug)}/favorites`, { share: o.share });
    },

    downloads(slug: string): Promise<DownloadsInfo> {
      return client.get<DownloadsInfo>(`${g(slug)}/downloads`);
    },

    /** Name and email: opens an email-gated gallery and is needed for favorites. */
    identify(slug: string, email: string, name: string): Promise<IdentifyResult> {
      return client.send<IdentifyResult>("POST", unlock(slug), { mode: "identify", email: email.trim(), name: name.trim() });
    },

    /** Ask to hear when a gallery that isn't open yet opens. */
    notifyWhenOpen(slug: string, email: string, name: string): Promise<{ ok: true }> {
      return client.send<{ ok: true }>("POST", unlock(slug), { mode: "prerelease", email: email.trim(), name: name.trim() });
    },

    /** Email a one-time code to the address the visitor identified with. */
    requestCode(slug: string): Promise<VerifyRequestResult> {
      return client.send<VerifyRequestResult>("POST", unlock(slug), { mode: "verify-request" });
    },

    confirmCode(slug: string, code: string): Promise<{ ok: true }> {
      return client.send<{ ok: true }>("POST", unlock(slug), { mode: "verify-confirm", code: code.trim() });
    },

    /** Start a favorites list. The server names it "My Favorites" when no name is given. */
    async createList(slug: string, name?: string): Promise<NewList> {
      try {
        return await client.send<NewList>("POST", `/api/gallery/${encodeURIComponent(slug)}/favorites`, name ? { name } : {});
      } catch (e) {
        // This route answers 401 with no reason when the visitor hasn't given an email.
        if (e instanceof ApiError && e.status === 401 && !e.reason) throw new ApiError(e.message, 401, { ...e.data, reason: "email" });
        throw e;
      }
    },

    /** Add a photo to a list, or take it out if it's there. */
    toggle(listId: string, photoId: string): Promise<ToggleResult> {
      return client.send<ToggleResult>("POST", `/api/gallery/lists/${encodeURIComponent(listId)}/toggle`, { photoId });
    },

    singlePhotoUrl(slug: string, info: Pick<DownloadsInfo, "how"> | null, o: { photoId: string; size: string; pin?: string }): string {
      return absUrl(base, fillTemplate(pattern(info, slug, "singlePhoto"), { photoId: o.photoId, sizeId: o.size, pin: o.pin }))!;
    },

    /**
     * A ten minute download ticket for this gallery. Ask while the app holds the
     * gallery cookie; the PIN and download rules are still checked per file.
     */
    downloadTicket(slug: string): Promise<DownloadTicket> {
      return client.send<DownloadTicket>("POST", `${g(slug)}/download-ticket`, undefined, { "User-Agent": PHONE_AGENT });
    },

    /** Address of one ZIP (or one part of a split ZIP) to open in the browser. */
    zipUrl(slug: string, info: Pick<DownloadsInfo, "how"> | null, o: { size: string; pin?: string; listId?: string; part?: number }): string {
      const path = zipPath(slug, info, o) + (o.part ? `&part=${o.part}` : "");
      return absUrl(base, path)!;
    },

    /**
     * Check a ZIP without making it: runs every download rule (PIN, email,
     * phone-only) and says how many files and parts there are.
     */
    zipManifest(slug: string, info: Pick<DownloadsInfo, "how"> | null, o: { size: string; pin?: string; listId?: string }): Promise<ZipManifest> {
      return client.get<ZipManifest>(`${zipPath(slug, info, o)}&manifest=1`, undefined, { "User-Agent": PHONE_AGENT });
    },

    /** Have the server build the ZIP and email a download link: the phone friendly way. */
    emailZip(slug: string, info: Pick<DownloadsInfo, "how"> | null, o: { size: string; pin?: string; listId?: string; to: string }): Promise<EmailedZip> {
      return client.get<EmailedZip>(`${zipPath(slug, info, o)}&email=1&to=${encodeURIComponent(o.to.trim())}`, undefined, { "User-Agent": PHONE_AGENT });
    },

    /** Fetch one file from /api/download with the gallery cookie. */
    async fetchFile(url: string, fallbackName: string, timeoutMs = 5 * 60 * 1000): Promise<DownloadedFile> {
      const ctrl = typeof AbortController !== "undefined" ? new AbortController() : null;
      const timer = ctrl ? setTimeout(() => ctrl.abort(), timeoutMs) : null;
      let res: Response;
      try {
        res = await fetcher(url, { method: "GET", credentials: "include", headers: { "User-Agent": PHONE_AGENT }, signal: ctrl?.signal });
      } catch {
        if (timer) clearTimeout(timer);
        throw new ApiError("Can't reach Pixora. Check your connection and try again.", 0);
      }
      try {
        if (!res.ok) {
          let data: Record<string, unknown> = {};
          try {
            data = JSON.parse(await res.text());
          } catch {
            data = {};
          }
          const msg = typeof data.error === "string" && data.error ? data.error : FRIENDLY_DOWNLOAD[res.status] ?? `The download didn't work (${res.status}).`;
          throw new ApiError(msg, res.status, data);
        }
        const bytes = await res.arrayBuffer();
        return {
          bytes,
          filename: filenameFromDisposition(res.headers.get("content-disposition"), fallbackName),
          contentType: res.headers.get("content-type") || "application/octet-stream",
        };
      } catch (e) {
        if (e instanceof ApiError) throw e;
        throw new ApiError("The download was interrupted. Please try again.", 0);
      } finally {
        if (timer) clearTimeout(timer);
      }
    },

    /** The web gallery address, to share or to open in the browser. */
    webUrl(slug: string): string {
      return buildUrl(base, `/g/${encodeURIComponent(slug)}`);
    },
  };
}
