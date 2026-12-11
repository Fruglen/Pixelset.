import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { isBot, recordView, referrerHost } from "@/lib/site-analytics";
import { siteRootDomain } from "@/lib/site-domains";

export const runtime = "nodejs";

// Website batch 2 (W55): the cookie free page view beacon from public sites.
export async function POST(req: NextRequest, props: { params: Promise<{ slug: string }> }) {
  const params = await props.params;
  const ua = req.headers.get("user-agent") ?? "";
  if (isBot(ua) || req.headers.get("dnt") === "1" || req.headers.get("sec-gpc") === "1") return new NextResponse(null, { status: 204 });
  const website = await db.website.findUnique({ where: { slug: params.slug }, select: { id: true, slug: true, customDomain: true, publishedAt: true } });
  if (!website || !website.publishedAt) return new NextResponse(null, { status: 204 });
  let body: Record<string, unknown> = {};
  try {
    body = JSON.parse(await req.text());
  } catch {
    body = {};
  }
  const ip = (req.headers.get("x-forwarded-for") ?? "").split(",")[0].trim() || req.headers.get("x-real-ip") || "0.0.0.0";
  const ownHosts = [req.nextUrl.hostname, website.customDomain, `${website.slug}.${siteRootDomain()}`];
  await recordView({
    websiteId: website.id,
    path: typeof body.path === "string" ? body.path : "/",
    referrer: referrerHost(body.ref, ownHosts),
    ip,
    ua,
    width: body.w,
  }).catch(() => undefined);
  return new NextResponse(null, { status: 204 });
}
