import type { Config } from "tailwindcss";

// Pixora "Contact Sheet" theme (Dec 2026). Bright white paper, crisp black
// type, frame numbers like a printed proof sheet, and one red that marks picks
// the way a grease pencil does. Everything here is a token: screens use the
// token classes (bg-paper, text-ink, border-rule, brand-*, neutral-*, ok-*,
// font-sans, font-mono) and pick the look up automatically.
// Full guide: docs/design-system.md.

// Cool neutral grays that read as black on white. 500 and darker pass WCAG AA
// for small text on white; 400 passes AA too (4.5:1), so muted labels stay legible.
const neutral = {
  50: "#fafafa",
  100: "#f4f4f4",
  200: "#e2e2e2", // the hairline rule in the designs
  300: "#cfcfcf",
  400: "#767676",
  500: "#555555", // secondary text in the designs
  600: "#444444",
  700: "#333333",
  800: "#222222",
  900: "#111111", // ink
  950: "#0a0a0a",
};

// Grease pencil red. 500 is the brand red (#D7261E): fine for large text, icons,
// rules and fills. Use 600 or darker for small red text on white.
const brand = {
  50: "#fdf2f1",
  100: "#fbe1df",
  200: "#f6c3c0",
  300: "#ee9691",
  400: "#e3564f",
  500: "#d7261e",
  600: "#bd1f18",
  700: "#9c1a14",
  800: "#7c1611",
  900: "#62130f",
  950: "#390806",
};

// "ok" is the one quiet green for success states (paid, saved, connected).
const ok = {
  50: "#eff7f1",
  100: "#dcefe0",
  200: "#b9dcc0",
  300: "#8cc299",
  400: "#55a069",
  500: "#2f8547",
  600: "#1f7438",
  700: "#18602d",
  800: "#124b23",
  900: "#0e3b1c",
  950: "#06220f",
};

const config: Config = {
  content: ["./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        ink: "#111111",
        paper: "#ffffff",
        accent: "#d7261e",
        rule: "#e2e2e2",
        neutral,
        brand,
        ok,
        // Old palette names kept as aliases, so a stray class written from
        // habit still lands on the theme instead of a foreign colour.
        stone: neutral,
        gray: neutral,
        zinc: neutral,
        slate: neutral,
        emerald: ok,
        green: ok,
      },
      fontFamily: {
        sans: ["'Inter Tight'", "'Helvetica Neue'", "Helvetica", "Arial", "system-ui", "sans-serif"],
        display: ["'Inter Tight'", "'Helvetica Neue'", "Helvetica", "Arial", "system-ui", "sans-serif"],
        // font-serif is only for photographers' own templates (phone app, sites);
        // Pixora's own screens never use it.
        serif: ["'EB Garamond'", "Georgia", "serif"],
        mono: ["'IBM Plex Mono'", "ui-monospace", "SFMono-Regular", "Menlo", "Consolas", "monospace"],
      },
      // Square-ish corners. rounded-full stays for avatars, switches and dots.
      borderRadius: {
        none: "0",
        sm: "1px",
        DEFAULT: "2px",
        md: "2px",
        lg: "3px",
        xl: "4px",
        "2xl": "4px",
        "3xl": "6px",
      },
      // No heavy shadows: surfaces are separated by rules. Only things that
      // float above the page (menus, dialogs, toasts) get one crisp shadow.
      boxShadow: {
        sm: "none",
        DEFAULT: "none",
        soft: "none",
        md: "0 6px 16px -10px rgba(17,17,17,0.28)",
        lift: "0 10px 28px -14px rgba(17,17,17,0.32)",
        lg: "0 10px 28px -14px rgba(17,17,17,0.32)",
        xl: "0 16px 40px -18px rgba(17,17,17,0.36)",
        "2xl": "0 20px 48px -20px rgba(17,17,17,0.4)",
      },
      letterSpacing: {
        frame: "0.06em", // mono labels and frame numbers
      },
    },
  },
  plugins: [],
};
export default config;
