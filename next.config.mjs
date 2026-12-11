/** @type {import('next').NextConfig} */

// Browser security settings sent with every response.
const baseHeaders = [
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), interest-cohort=()" },
  ...(process.env.NODE_ENV === "production" && process.env.COOKIE_INSECURE !== "1"
    ? [{ key: "Strict-Transport-Security", value: "max-age=31536000; includeSubDomains" }]
    : []),
];

// The photographer's dashboard and sign-in pages must never load inside another
// site's frame (clickjacking). Client-facing pages (galleries, websites, booking
// embeds) stay embeddable because photographers put them on their own sites.
const noFrame = [
  { key: "X-Frame-Options", value: "SAMEORIGIN" },
  { key: "Content-Security-Policy", value: "frame-ancestors 'self'" },
];
const dashboardPaths = [
  "/login", "/signup", "/dashboard/:path*", "/collections/:path*", "/studio/:path*", "/store/:path*",
  "/website/:path*", "/settings/:path*", "/editor/:path*", "/mobile-app/:path*", "/reports/:path*",
  "/help/:path*", "/welcome/:path*", "/support-inbox/:path*", "/team/:path*", "/pay/:path*", "/sign/:path*",
];

const nextConfig = {
  // Parallel dev servers can isolate their build output (default stays .next).
  distDir: process.env.NEXT_DIST_DIR || ".next",
  eslint: { ignoreDuringBuilds: true },
  images: { unoptimized: true },
  poweredByHeader: false,
  serverExternalPackages: ["sharp"],
  // Next 15 loads every page's code when the server starts, which more than
  // doubled memory on the 512 MB Render instance. Load each page when it is
  // first asked for instead, as Next 14 did.
  experimental: { preloadEntriesOnStart: false },
  async headers() {
    return [
      { source: "/:path*", headers: baseHeaders },
      ...dashboardPaths.map((source) => ({ source, headers: noFrame })),
    ];
  },
};

export default nextConfig;
