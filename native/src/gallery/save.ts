// Save a downloaded photo or film to the phone: into Photos when allowed,
// otherwise through the share sheet ("Save Image", Files, AirDrop...).
// The file is fetched with the gallery cookie (see api.fetchFile), because the
// download rules (password, email, PIN) are checked on every request.
//
// On iPhone the file is written straight to disk as it arrives, so a big film
// never has to fit in memory: the system download shares the cookie store with
// the app's other requests. Android's system download keeps no cookies, so
// there the file is fetched first and then written.
import { Directory, File, Paths } from "expo-file-system";
import { Platform } from "react-native";
import { Asset, requestPermissionsAsync } from "expo-media-library";
import * as Sharing from "expo-sharing";
import { PHONE_AGENT } from "../api/gallery";
import { api } from "./api";
import { contentTypeFor } from "./logic";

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

/** Fetch the file and keep it in the app's cache. */
export async function fetchToCache(url: string, fallbackName: string): Promise<{ file: File; contentType: string }> {
  if (Platform.OS === "ios") {
    try {
      const file = await File.downloadFileAsync(url, downloadsDir(), { headers: { "User-Agent": PHONE_AGENT }, idempotent: true });
      const type = contentTypeFor(file.name);
      return { file, contentType: type === "application/octet-stream" ? contentTypeFor(fallbackName) : type };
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
