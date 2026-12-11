// Galleries this phone has opened, kept in the phone's secure storage.
import * as SecureStore from "expo-secure-store";
import { parseSaved, removeSaved, upsertSaved, type SavedGallery } from "./logic";

const KEY = "pixora.gallery.saved.v1";

export async function loadSaved(): Promise<SavedGallery[]> {
  try {
    return parseSaved(await SecureStore.getItemAsync(KEY));
  } catch {
    return [];
  }
}

async function write(list: SavedGallery[]) {
  try {
    await SecureStore.setItemAsync(KEY, JSON.stringify(list));
  } catch {
    // Storage full or locked: the gallery still opens, it just isn't remembered.
  }
}

export async function rememberGallery(g: Omit<SavedGallery, "lastOpened">): Promise<SavedGallery[]> {
  const next = upsertSaved(await loadSaved(), g);
  await write(next);
  return next;
}

export async function forgetGallery(slug: string): Promise<SavedGallery[]> {
  const next = removeSaved(await loadSaved(), slug);
  await write(next);
  return next;
}
