import type { Metadata } from "next";
import "./globals.css";
import { PIXORA_LOGO } from "@/lib/brand-logo";

// Pixora's own faces (Inter Tight + IBM Plex Mono, the Contact Sheet look) are
// self-hosted: woff2 files in /public/fonts, @font-face rules in globals.css.
// The stylesheet below only carries the extra faces photographers can pick for
// their own gallery and website templates (Nunito Sans, EB Garamond, Bodoni
// Moda, Dancing Script).
const FONTS_HREF =
  "https://fonts.googleapis.com/css2?family=Nunito+Sans:opsz,wght@6..12,400;6..12,600;6..12,700;6..12,800&family=EB+Garamond:ital,wght@0,400;0,500;0,600;1,400;1,500&family=Bodoni+Moda:opsz,wght@6..96,400;6..96,500;6..96,600;6..96,700&family=Dancing+Script:wght@400;600;700&display=swap";

export const metadata: Metadata = {
  title: "Pixora",
  description: "Client galleries, websites and studio tools for photographers.",
  icons: {
    icon: [
      { url: PIXORA_LOGO.favicon, sizes: "any" },
      { url: PIXORA_LOGO.icon192, type: "image/png", sizes: "192x192" },
    ],
    apple: PIXORA_LOGO.appleTouch,
  },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <head>
        <link rel="preload" href="/fonts/InterTight-Variable-latin.woff2" as="font" type="font/woff2" crossOrigin="anonymous" />
        <link rel="preload" href="/fonts/IBMPlexMono-400-latin.woff2" as="font" type="font/woff2" crossOrigin="anonymous" />
        <meta name="theme-color" content="#ffffff" />
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
        <link href={FONTS_HREF} rel="stylesheet" />
      </head>
      <body>{children}</body>
    </html>
  );
}
