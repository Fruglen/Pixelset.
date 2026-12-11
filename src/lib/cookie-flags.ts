// One rule for the Secure flag on every cookie the app sets.
// In production the app is only served over HTTPS (Render and custom domains
// get certificates), so cookies are marked Secure and never travel over plain
// HTTP. Set COOKIE_INSECURE=1 only for a local production build on http://.
const appUrl = process.env.NEXT_PUBLIC_APP_URL || "";

export const SECURE_COOKIES =
  process.env.NODE_ENV === "production" &&
  process.env.COOKIE_INSECURE !== "1" &&
  !appUrl.startsWith("http://");
