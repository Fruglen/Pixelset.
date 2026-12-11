import { NextRequest, NextResponse } from "next/server";
import { mobileAppForDomain } from "@/lib/mobile-app";

export const dynamic = "force-dynamic";

// A11: internal lookup for src/middleware.ts (edge middleware cannot use
// Prisma). A request for "/" on a mobile app's custom domain is served by
// that app (/app/<slug>); every other answer is "none".
export async function GET(req: NextRequest) {
  const app = await mobileAppForDomain(req.nextUrl.searchParams.get("host") || "");
  if (!app) return NextResponse.json({ action: "none" });
  return NextResponse.json({ action: "rewrite", path: `/app/${app.slug}` });
}
