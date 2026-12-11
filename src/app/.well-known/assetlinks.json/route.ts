import { NextResponse } from "next/server";
import { androidAssetLinks } from "@/lib/app-links";

// Lets gallery links open in the Pixora Gallery Android app (see src/lib/app-links.ts).
export const dynamic = "force-dynamic";

export function GET() {
  const body = androidAssetLinks();
  if (!body) return new NextResponse("Not found", { status: 404 });
  return NextResponse.json(body, { headers: { "Cache-Control": "public, max-age=3600" } });
}
