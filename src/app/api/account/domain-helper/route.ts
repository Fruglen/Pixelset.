import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth";
import { domainHelp } from "@/lib/domain-helper";
import { rateLimitKey, recordFailure, retryAfterSeconds, tooManyAttempts } from "@/lib/rate-limit";

// Plans build 2026-12-11 (P12): tailored connect steps for a domain.
export async function GET(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const key = rateLimitKey("domain-helper", req.headers, user.id);
  const wait = retryAfterSeconds(key);
  if (wait > 0) return tooManyAttempts(wait);
  const help = await domainHelp(req.nextUrl.searchParams.get("domain") || "");
  if (!help.ok) {
    recordFailure(key);
    return NextResponse.json({ error: help.error }, { status: 400 });
  }
  // Keep a light trail of what was looked up, so support can see where someone got stuck.
  const existing = await db.domainOrder.findFirst({ where: { userId: user.id, domain: help.domain, kind: "CONNECT" } });
  if (existing) await db.domainOrder.update({ where: { id: existing.id }, data: { provider: help.host?.id ?? "", note: help.registered ? "" : "No nameservers found" } });
  else await db.domainOrder.create({ data: { userId: user.id, domain: help.domain, kind: "CONNECT", provider: help.host?.id ?? "", note: help.registered ? "" : "No nameservers found" } });
  return NextResponse.json(help);
}
