import { NextRequest, NextResponse } from "next/server";
import { timingSafeEqual } from "crypto";
import { releaseDueDeliveries } from "@/lib/editor/server";

export const runtime = "nodejs";

// Photo editor scheduler entry point: publishes scheduled deliveries whose
// time has come (photos become visible in the client gallery, the client gets
// a short email when a notify address was given). Call it every 15 minutes with
//   Authorization: Bearer $CRON_SECRET
// Without CRON_SECRET it reports "Not connected"; due deliveries are still
// released whenever the photographer opens the editor (GET /api/editor/state).
function secretMatches(header: string | null, secret: string): boolean {
  const want = Buffer.from(`Bearer ${secret}`);
  const got = Buffer.from(header ?? "");
  return got.length === want.length && timingSafeEqual(got, want);
}

export async function GET(req: NextRequest) {
  const secret = process.env.CRON_SECRET;
  if (!secret) return NextResponse.json({ ok: false, status: "Not connected", reason: "CRON_SECRET is not set" }, { status: 503 });
  if (!secretMatches(req.headers.get("authorization"), secret)) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const result = await releaseDueDeliveries();
  return NextResponse.json({ ok: true, ...result });
}

export const POST = GET;
