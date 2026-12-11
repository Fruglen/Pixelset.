import { NextRequest, NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { appBaseUrl } from "@/lib/mailer";
import { buildLightroomPlugin } from "@/lib/lightroom-plugin";

// D01: download the Lightroom Classic publish plugin from Client Gallery > Tools.
export const dynamic = "force-dynamic";
export async function GET(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  // APP_URL is the public address; without it, use the address this page was opened on.
  const host = req.headers.get("x-forwarded-host") || req.headers.get("host") || "";
  const proto = req.headers.get("x-forwarded-proto") || "https";
  const configured = process.env.APP_URL ? appBaseUrl() : process.env.NEXT_PUBLIC_APP_URL || "";
  const zip = await buildLightroomPlugin(configured || (host ? `${proto}://${host}` : appBaseUrl()));
  return new Response(new Uint8Array(zip), {
    headers: {
      "Content-Type": "application/zip",
      "Content-Disposition": 'attachment; filename="Pixora-Lightroom-plugin.zip"',
      "Cache-Control": "no-store",
    },
  });
}
