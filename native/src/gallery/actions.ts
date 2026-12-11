// Things several gallery screens do: heart a photo, open a film, share the link.
import { useCallback, useState } from "react";
import { AccessibilityInfo, Alert, Platform, Share } from "react-native";
import * as Linking from "expo-linking";
import type { NativeStackNavigationProp } from "@react-navigation/native-stack";
import type { GalleryPhoto } from "../api/gallery";
import { api, useStore } from "./api";
import type { GalleryStack } from "./types";

export type Note = { text: string; tone?: "ink" | "pick"; action?: string; onAction?: () => void } | null;

/** Heart a photo; sends the visitor to the name-and-email step when the server needs it. */
export function useHeart(slug: string, navigation: NativeStackNavigationProp<GalleryStack>) {
  const store = useStore(slug);
  const [note, setNote] = useState<Note>(null);
  const heart = useCallback(
    async (photo: GalleryPhoto) => {
      const r = await store.toggle(photo);
      if (r.ok) {
        AccessibilityInfo.announceForAccessibility(r.on ? "Added to your favorites" : "Removed from your favorites");
        return;
      }
      if ("need" in r) {
        navigation.navigate("Identify", { slug, why: "favorites", start: r.need, photoId: photo.id });
        return;
      }
      setNote({ text: r.error, tone: "pick" });
    },
    [store, slug, navigation]
  );
  const clear = useCallback(() => setNote(null), []);
  return { heart, note, setNote, clear };
}

/** Films play in the browser: a linked film at its own address, an uploaded one in the web gallery. */
export function openFilm(slug: string, photo: GalleryPhoto, onError: (msg: string) => void) {
  const fail = () => onError("Your phone couldn't open the film. Please try again.");
  if (photo.mediaType === "EMBED" && photo.embedUrl && /^https?:\/\//i.test(photo.embedUrl)) {
    Linking.openURL(photo.embedUrl).catch(fail);
    return;
  }
  Alert.alert(
    "Watch in your browser",
    "Films play in the web gallery. If the gallery has a password, your browser will ask for it once.",
    [
      { text: "Not now", style: "cancel" },
      { text: "Open browser", onPress: () => Linking.openURL(api.webUrl(slug)).catch(fail) },
    ]
  );
}

export async function shareGallery(slug: string, name: string) {
  const url = api.webUrl(slug);
  try {
    await Share.share(Platform.OS === "ios" ? { url, message: name } : { message: `${name}\n${url}`, title: name });
  } catch {
    // The share sheet was closed or isn't available; nothing to do.
  }
}
