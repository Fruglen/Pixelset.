// Save a downloaded photo or film to the phone: into Photos when allowed,
// otherwise through the share sheet ("Save Image", Files, AirDrop...).
// The file is fetched with the gallery cookie (see api.fetchFile), because the
// download rules (password, email, PIN) are checked on every request.
//
// The file is written straight to disk by the system download as it arrives,
// so a big film never has to fit in memory. The system download carries no
// gallery cookie on Android, so every download asks the server for a ten minute
// ticket first and adds it to the address. If that fails, the ordinary fetch
// (with the cookie) runs instead, which also shows the server's own reason.
import { Directory, File, Paths } from "expo-file-system";
import { Asset, requestPermissionsAsync } from "expo-media-library";
import * as Sharing from "expo-sharing";
import { PHONE_AGENT, withTicket, type DownloadTicket } from "../api/gallery";
import { api } from "./api";
import { contentTypeFor, downloadErrorStatus, ticketFresh } from "./logic";

export type SaveResult = "saved" | "shared" | "needs-permission";

function downloadsDir(): Directory {
  const dir = new Directory(Paths.cache, "pixora-downloads");
  if (!dir.exists) dir.create({ idempotent: true, intermediates: true });
  return dir;
}

function cacheFile(name: string): File {
  const dir = downloadsDir();
  const file = new File(dir, name);
  if (file.exists) file.delete();
  return file;
}

const tickets = new Map<string, DownloadTicket>();

async function ticketFor(slug: string, fresh = false): Promise<string> {
  const have = tickets.get(slug);
  if (!fresh && ticketFresh(have)) return have!.ticket;
  const t = await api.downloadTicket(slug);
  tickets.set(slug, t);
  return t.ticket;
}

async function systemDownload(url: string, fallbackName: string): Promise<{ file: File; contentType: string }> {
  const file = await File.downloadFileAsync(url, downloadsDir(), { headers: { "User-Agent": PHONE_AGENT }, idempotent: true });
  const type = contentTypeFor(file.name);
  return { file, contentType: type === "application/octet-stream" ? contentTypeFor(fallbackName) : type };
}

/** Download the file straight into the app's cache. */
export async function fetchToCache(url: string, fallbackName: string, slug?: string): Promise<{ file: File; contentType: string }> {
  if (slug) {
    try {
      try {
        return await systemDownload(withTicket(url, await ticketFor(slug)), fallbackName);
      } catch (e) {
        // An expired ticket: ask for a new one once.
        if (downloadErrorStatus(e) !== 401) throw e;
        return await systemDownload(withTicket(url, await ticketFor(slug, true)), fallbackName);
      }
    } catch {
      // A refused download (PIN, email, size) lands here without the server's
      // words. Asking again the ordinary way shows the visitor the real reason.
    }
  }
  const got = await api.fetchFile(url, fallbackName);
  const file = cacheFile(got.filename);
  await file.write(new Uint8Array(got.bytes));
  return { file, contentType: got.contentType };
}

/** Put a cached file into Photos, asking for permission first. */
export async function saveToPhotos(file: File): Promise<SaveResult> {
  const perm = await requestPermissionsAsync(true);
  if (!perm.granted) return "needs-permission";
  await Asset.create(file.uri);
  return "saved";
}

/** Hand a cached file to the share sheet. */
export async function shareFile(file: File, contentType: string): Promise<SaveResult> {
  if (!(await Sharing.isAvailableAsync())) throw new Error("Sharing isn't available on this phone.");
  await Sharing.shareAsync(file.uri, { mimeType: contentType });
  return "shared";
}

export const canGoToPhotos = (contentType: string) => /^(image|video)\//i.test(contentType);

/** A ZIP address for the browser, with a ticket so it works without the app's cookie. */
export async function browserZipUrl(slug: string, url: string): Promise<string> {
  return withTicket(url, await ticketFor(slug));
}
