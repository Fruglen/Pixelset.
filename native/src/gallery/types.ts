import type { NativeStackScreenProps } from "@react-navigation/native-stack";

export type GalleryStack = {
  Home: undefined;
  Gallery: { slug: string };
  Viewer: { slug: string; setId: string; index: number };
  Favorites: { slug: string; share?: string };
  Downloads: { slug: string; listId?: string };
  /** Name and email, then the emailed code when the server asks for it. */
  Identify: { slug: string; why: "favorites" | "download"; start?: "email" | "verify"; photoId?: string };
};

export type ScreenProps<K extends keyof GalleryStack> = NativeStackScreenProps<GalleryStack, K>;
