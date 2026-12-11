import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { refreshLabOrder, releaseDueLabOrders } from "@/lib/lab";

// Store build 2026-12-11: timed store jobs. Call every 10 to 30 minutes with
//   Authorization: Bearer $CRON_SECRET
// 1. Sends paid lab orders whose review hold has ended.
// 2. Asks the lab about orders that have been quiet for 6 hours, in case a
//    progress message was missed.
// Without CRON_SECRET the route says "Not connected"; the same release also
// runs whenever a photographer opens their orders.
export async function GET(req: NextRequest) {
  const secret = process.env.CRON_SECRET;
  if (!secret) return NextResponse.json({ ok: false, status: "Not connected", reason: "CRON_SECRET is not set" }, { status: 503 });
  if (req.headers.get("authorization") !== `Bearer ${secret}`) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const released = await releaseDueLabOrders().catch(() => []);
  const quiet = await db.labOrder.findMany({
    where: { status: { in: ["SENT", "IN_PRODUCTION", "SHIPPED"] }, labReference: { not: "" }, provider: { in: ["whcc", "prodigi"] }, OR: [{ checkedAt: null }, { checkedAt: { lt: new Date(Date.now() - 6 * 3600 * 1000) } }] },
    select: { id: true },
    take: 40,
  });
  let checked = 0;
  for (const lo of quiet) {
    const r = await refreshLabOrder(lo.id).catch(() => null);
    if (r?.ok) checked += 1;
  }
  return NextResponse.json({ ok: true, released: released.length, sent: released.filter((r) => r.sent).length, checked });
}

export const POST = GET;
