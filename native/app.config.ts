import type { ExpoConfig } from "expo/config";

// One code base, two store apps. Build the studio app with APP_VARIANT=studio
// (the default) and the client gallery app with APP_VARIANT=gallery.
// PIXORA_API_BASE points the app at a Pixora server; it defaults to the live one.
const variant = process.env.APP_VARIANT === "gallery" ? "gallery" : "studio";
const apiBase = (process.env.PIXORA_API_BASE || "https://pixelset.onrender.com").replace(/\/+$/, "");

const studio = variant === "studio";
const name = studio ? "Pixora Studio" : "Pixora Gallery";
// Bundle ids are placeholders until Glen picks the final ones in App Store Connect and Play Console.
const bundleId = process.env.PIXORA_BUNDLE_ID || (studio ? "com.pixora.studio" : "com.pixora.gallery");

const plugins: ExpoConfig["plugins"] = [
  "expo-secure-store",
  "expo-font",
  "expo-image",
  "expo-sharing",
  ["expo-splash-screen", { image: `./assets/${variant}-splash.png`, imageWidth: 200, backgroundColor: "#FFFFFF" }],
  ["expo-media-library", { photosPermission: "Pixora saves the photos you download to your library.", savePhotosPermission: "Pixora saves the photos you download to your library.", isAccessMediaLocationEnabled: false }],
];
if (studio) {
  plugins.push(["expo-notifications", { icon: "./assets/notification-icon.png", color: "#1FA58A" }]);
  plugins.push([
    "@stripe/stripe-terminal-react-native",
    {
      tapToPayCheck: true,
      locationWhenInUsePermission: "Pixora uses your location to take card payments with Tap to Pay, as card networks require.",
      bluetoothAlwaysUsagePermission: "Pixora uses Bluetooth to connect to a card reader.",
      bluetoothPeripheralPermission: "Pixora uses Bluetooth to connect to a card reader.",
    },
  ]);
}

const config: ExpoConfig = {
  name,
  slug: studio ? "pixora-studio" : "pixora-gallery",
  scheme: studio ? "pixora-studio" : "pixora-gallery",
  version: "1.0.0",
  orientation: "portrait",
  icon: `./assets/${variant}-icon.png`,
  userInterfaceStyle: "light",
  backgroundColor: "#FFFFFF",
  ios: {
    supportsTablet: true,
    bundleIdentifier: bundleId,
    // Apple grants the Tap to Pay entitlement on request; switch it on once granted.
    entitlements: studio && process.env.PIXORA_TAP_TO_PAY_ENTITLEMENT === "1" ? { "com.apple.developer.proximity-reader.payment.acceptance": true } : {},
  },
  android: {
    package: bundleId,
    adaptiveIcon: { backgroundColor: "#1B1A1D", foregroundImage: `./assets/${variant}-icon-foreground.png` },
    predictiveBackGestureEnabled: false,
  },
  web: { favicon: `./assets/${variant}-icon.png` },
  plugins,
  extra: { variant, apiBase },
};

export default config;
