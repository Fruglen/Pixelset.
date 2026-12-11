import { NextResponse } from "next/server";
import { resolveMobileApp } from "@/lib/mobile-app";
import { parseTheme, THEME_TOKENS } from "@/lib/mobile-app-design";

// Per-collection web-app manifest, makes /app/[slug] installable with the
// collection cover as the app icon.
export async function GET(_req: Request, props: { params: Promise<{ slug: string }> }) {
  const params = await props.params;
  const resolved = await resolveMobileApp(params.slug);
  const app = resolved?.app;
  if (!app || !app.enabled) return NextResponse.json({ error: "Not found" }, { status: 404 });

  return NextResponse.json(
    {
      name: app.appName,
      short_name: app.appName.length > 12 ? app.appName.slice(0, 12).trimEnd() : app.appName,
      // Phase 5B: per client installs open their own personalised page
      id: `/app/${params.slug}`,
      start_url: `/app/${params.slug}`,
      scope: `/`,
      display: "standalone",
      // A05: the splash screen uses the app's colour theme
      background_color: THEME_TOKENS[parseTheme(app.theme)].manifestBg,
      theme_color: app.accentColor,
      icons: [
        { src: `/api/app-icon/${app.slug}?size=192`, sizes: "192x192", type: "image/png" },
        { src: `/api/app-icon/${app.slug}?size=512`, sizes: "512x512", type: "image/png" },
      ],
    },
    { headers: { "Content-Type": "application/manifest+json" } }
  );
}
