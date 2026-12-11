import Constants from "expo-constants";

export type Variant = "studio" | "gallery";

const extra = (Constants.expoConfig?.extra ?? {}) as { variant?: string; apiBase?: string };

export const variant: Variant = extra.variant === "gallery" ? "gallery" : "studio";
export const apiBase: string = (extra.apiBase || "https://pixelset.onrender.com").replace(/\/+$/, "");
