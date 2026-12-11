import { useEffect } from "react";
import { View } from "react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { StatusBar } from "expo-status-bar";
import * as SplashScreen from "expo-splash-screen";
import { useFonts, InterTight_500Medium, InterTight_700Bold, InterTight_800ExtraBold } from "@expo-google-fonts/inter-tight";
import { IBMPlexMono_400Regular, IBMPlexMono_500Medium } from "@expo-google-fonts/ibm-plex-mono";
import { variant } from "./lib/config";
import { color } from "./theme";
import StudioApp from "./studio/StudioApp";
import GalleryApp from "./gallery/GalleryApp";

SplashScreen.preventAutoHideAsync().catch(() => undefined);

export default function App() {
  const [loaded, error] = useFonts({ InterTight_500Medium, InterTight_700Bold, InterTight_800ExtraBold, IBMPlexMono_400Regular, IBMPlexMono_500Medium });
  const ready = loaded || !!error; // a font failure falls back to the system font, never a blank app
  useEffect(() => {
    if (ready) SplashScreen.hideAsync().catch(() => undefined);
  }, [ready]);
  if (!ready) return <View style={{ flex: 1, backgroundColor: color.paper }} />;
  return (
    <SafeAreaProvider>
      <StatusBar style="dark" />
      {variant === "gallery" ? <GalleryApp /> : <StudioApp />}
    </SafeAreaProvider>
  );
}
