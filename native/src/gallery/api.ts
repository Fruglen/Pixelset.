// The app's one gallery API client and the hooks screens use to read a gallery's shared state.
import { useSyncExternalStore } from "react";
import { createGalleryApi, absUrl } from "../api/gallery";
import { apiBase } from "../lib/config";
import { storeFor, type GalleryState, type GalleryStore } from "./store";

export const api = createGalleryApi(apiBase);

/** A server path ("/api/preview/x?w=640") as a full address for expo-image. */
export const media = (path: string | null | undefined) => absUrl(apiBase, path);

export function useStore(slug: string): GalleryStore {
  return storeFor(api, slug);
}

export function useGallery(slug: string): [GalleryState, GalleryStore] {
  const store = storeFor(api, slug);
  const state = useSyncExternalStore(store.subscribe, store.get, store.get);
  return [state, store];
}
