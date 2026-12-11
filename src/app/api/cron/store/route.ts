import { NextRequest, NextResponse } from "next/server";
import { sweepHeldLabOrders } from "@/lib/lab";

// Store build (labs builder), Dec 11: scheduler entry point for the store.
// Sends lab orders that were held for the store's order delay once their time
// has come, and retries lab orders that hit a passing problem. Call it every
// 15 minutes with
//   Authorization: Bearer $CRON_SECRET
// Without CRON_SECRET it reports "Not connected"; held orders can still be
// sent by hand with "Send now" on the order page.
export async function GET(req: NextRequest) {
  const secret = process.env.CRON_SECRET;
  if (!secret) return NextResponse.json({ ok: false, status: "Not connected", reason: "CRON_SECRET is not set" }, { status: 503 });
  if (req.headers.get("authorization") !== `Bearer ${secret}`) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const results = await sweepHeldLabOrders(new Date());
  return NextResponse.json({ ok: true, labOrders: results.length, sent: results.filter((r) => r.sent).length, results });
}

export const POST = GET;
