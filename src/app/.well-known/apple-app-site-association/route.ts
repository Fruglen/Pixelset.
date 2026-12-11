import { NextResponse } from "next/server";
import { appleAppSiteAssociation } from "@/lib/app-links";

// Lets gallery links open in the Pixora Gallery iPhone app (see src/lib/app-links.ts).
export const dynamic = "force-dynamic";

export function GET() {
  const body = appleAppSiteAssociation();
  if (!body) return new NextResponse("Not found", { status: 404 });
  return NextResponse.json(body, { headers: { "Cache-Control": "public, max-age=3600" } });
}
