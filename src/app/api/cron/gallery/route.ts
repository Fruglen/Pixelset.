import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { sendDueCampaigns } from "@/lib/campaigns";
import { processExpiryReminders } from "@/lib/expiry-reminders";
import { processSalesEmails } from "@/lib/sales-emails";

// Gallery build 2026-12-11: scheduler entry point for the gallery side.
// Sends scheduled email campaigns when their time comes (G107) and gallery
// expiry reminders (G36, G37). Call it every 15 minutes with
//   Authorization: Bearer $CRON_SECRET
// Without CRON_SECRET it reports "Not connected"; the same work still runs
// whenever the photographer opens their collections or marketing pages.
export async function GET(req: NextRequest) {
  const secret = process.env.CRON_SECRET;
  if (!secret) return NextResponse.json({ ok: false, status: "Not connected", reason: "CRON_SECRET is not set" }, { status: 503 });
  if (req.headers.get("authorization") !== `Bearer ${secret}`) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const campaigns = await sendDueCampaigns().catch(() => []);
  const owners = await db.collection.findMany({ where: { expiresAt: { gt: new Date() } }, distinct: ["userId"], select: { userId: true } });
  let reminders = 0;
  for (const o of owners) reminders += (await processExpiryReminders(o.userId).catch(() => [])).length;
  // Complaint fix 1: automatic sales emails after delivery.
  const sellers = await db.collection.findMany({ where: { salesEmails: true, status: "PUBLISHED", publishedAt: { gt: new Date(Date.now() - 90 * 24 * 3600 * 1000) } }, distinct: ["userId"], select: { userId: true } });
  let salesEmails = 0;
  for (const o of sellers) salesEmails += (await processSalesEmails(o.userId).catch(() => [])).length;
  return NextResponse.json({ ok: true, campaigns, expiryReminders: reminders, salesEmails });
}

export const POST = GET;
