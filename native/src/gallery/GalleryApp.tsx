// Pixora Gallery: the phone app a photographer's clients use to see, pick and
// download their photos. A native stack: your galleries, a gallery, the photo
// viewer, favorites, downloads, and the name-and-email step.
import { useCallback, useEffect, useRef } from "react";
import { NavigationContainer, DefaultTheme, createNavigationContainerRef } from "@react-navigation/native";
import { createNativeStackNavigator } from "@react-navigation/native-stack";
import * as Linking from "expo-linking";
import { color } from "../theme";
import { linkTarget } from "./logic";
import type { GalleryStack } from "./types";
import HomeScreen from "./HomeScreen";
import GalleryScreen from "./GalleryScreen";
import ViewerScreen from "./ViewerScreen";
import FavoritesScreen from "./FavoritesScreen";
import DownloadsScreen from "./DownloadsScreen";
import IdentifyScreen from "./IdentifyScreen";

const Stack = createNativeStackNavigator<GalleryStack>();
const nav = createNavigationContainerRef<GalleryStack>();

const theme = {
  ...DefaultTheme,
  colors: { ...DefaultTheme.colors, background: color.paper, card: color.paper, text: color.ink, border: color.rule, primary: color.ink, notification: color.pick },
};

export default function GalleryApp() {
  // pixora-gallery://g/<slug> and https://<host>/g/<slug> open straight into the gallery.
  const url = Linking.useURL();
  const pending = useRef<string | null>(null);
  const handled = useRef<string | null>(null);

  const go = useCallback((u: string | null) => {
    const t = linkTarget(u);
    if (!t || !u || handled.current === u) return;
    if (!nav.isReady()) {
      pending.current = u;
      return;
    }
    handled.current = u;
    pending.current = null;
    nav.navigate("Gallery", { slug: t.slug });
    if (t.share) nav.navigate("Favorites", { slug: t.slug, share: t.share });
  }, []);

  useEffect(() => {
    go(url);
  }, [url, go]);

  return (
    <NavigationContainer ref={nav} theme={theme} onReady={() => go(pending.current)}>
      <Stack.Navigator screenOptions={{ headerShown: false, contentStyle: { backgroundColor: color.paper } }}>
        <Stack.Screen name="Home" component={HomeScreen} />
        <Stack.Screen name="Gallery" component={GalleryScreen} getId={({ params }) => params.slug} />
        <Stack.Screen name="Viewer" component={ViewerScreen} options={{ animation: "fade" }} />
        <Stack.Screen name="Favorites" component={FavoritesScreen} />
        <Stack.Screen name="Downloads" component={DownloadsScreen} />
        <Stack.Screen name="Identify" component={IdentifyScreen} options={{ presentation: "modal" }} />
      </Stack.Navigator>
    </NavigationContainer>
  );
}
