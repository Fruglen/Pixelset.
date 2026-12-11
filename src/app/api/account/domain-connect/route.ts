import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth";
import { permissionError } from "@/lib/team";
import { GALLERY_LIMITS, WEBSITE_LIMITS, planFor, tierLabel } from "@/lib/plans";
import { aRecordTarget, checkDomainDns, cnameTarget, isValidDomain, newDomainToken, normalizeDomain } from "@/lib/site-domains";
import { galleryDomainToken } from "@/lib/gallery-domain";
import { rateLimitKey, recordFailure, retryAfterSeconds, tooManyAttempts } from "@/lib/rate-limit";
import {
  addressForPurchased,
  connectRecords,
  entriReady,
  entriToken,
  parseEntriClose,
  purchaseRecords,
  type DomainFlow,
  type DomainTarget,
} from "@/lib/entri";

// Account build 2026-12-11 (P12): one-click domain connect and buying a
// domain inside Pixora. "start" saves the domain, mints a short Entri token on
// the server and returns the window config; "finish" records how the window
// closed and runs Pixora's own DNS check, which alone decides "Connected".

export async function GET() {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  return NextResponse.json({ ready: entriReady() });
}

type User = NonNullable<Awaited<ReturnType<typeof getCurrentUser>>>;

async function planError(user: User, target: DomainTarget): Promise<string | null> {
  const plan = await planFor(user.id);
  if (target === "SITE" && !WEBSITE_LIMITS[plan.website].customDomain) {
    return `A custom domain needs the Website Plus plan or higher (your plan is ${tierLabel("website", plan.website)}). Upgrade in Settings > Plan.`;
  }
  if (target === "GALLERY" && !GALLERY_LIMITS[plan.gallery].customDomain) {
    return `A gallery custom domain needs Client Gallery Basic or higher (your plan is ${tierLabel("gallery", plan.gallery)}). Upgrade in Settings > Plan.`;
  }
  return null;
}

async function taken(domain: string, user: User, target: DomainTarget, websiteId?: string): Promise<boolean> {
  const site = await db.website.findFirst({ where: { customDomain: domain, ...(target === "SITE" && websiteId ? { id: { not: websiteId } } : {}) } });
  const gallery = await db.user.findFirst({ where: { galleryDomain: domain, ...(target === "GALLERY" ? { NOT: { id: user.id } } : {}) } });
  return !!(site || gallery);
}

/** Save the domain on the site or gallery (as "Waiting for DNS") and return the verify token. */
async function attach(user: User, target: DomainTarget, domain: string): Promise<{ token: string } | { error: string; status: number }> {
  if (target === "SITE") {
    const site = await db.website.findUnique({ where: { userId: user.id } });
    if (!site) return { error: "Set up your website first.", status: 404 };
    if (domain && (await taken(domain, user, target, site.id))) return { error: "That domain is connected to another site.", status: 409 };
    const token = site.domainToken && (!domain || site.customDomain === domain) ? site.domainToken : newDomainToken();
    await db.website.update({
      where: { id: site.id },
      data: domain
        ? { customDomain: domain, domainToken: token, domainStatus: site.customDomain === domain && site.domainStatus === "VERIFIED" ? "VERIFIED" : "PENDING" }
        : { domainToken: token },
    });
    return { token };
  }
  if (domain) {
    if (await taken(domain, user, target)) return { error: "That domain is already connected elsewhere.", status: 409 };
    await db.user.update({
      where: { id: user.id },
      data: { galleryDomain: domain, galleryDomainStatus: user.galleryDomain === domain && user.galleryDomainStatus === "VERIFIED" ? "VERIFIED" : "PENDING" },
    });
  }
  return { token: galleryDomainToken(user.id) };
}

/** Pixora's own DNS check on the saved domain. */
async function recheck(user: User, target: DomainTarget): Promise<{ domain: string; status: string; note: string }> {
  if (target === "SITE") {
    const site = await db.website.findUnique({ where: { userId: user.id } });
    if (!site?.customDomain) return { domain: "", status: "NONE", note: "" };
    const check = await checkDomainDns(site.customDomain, site.domainToken);
    const status = check.verified ? "VERIFIED" : "PENDING";
    await db.website.update({ where: { id: site.id }, data: { domainStatus: status, domainCheckedAt: new Date(), domainNote: check.note } });
    return { domain: site.customDomain, status, note: check.note };
  }
  const fresh = await db.user.findUnique({ where: { id: user.id }, select: { galleryDomain: true } });
  if (!fresh?.galleryDomain) return { domain: "", status: "NONE", note: "" };
  const check = await checkDomainDns(fresh.galleryDomain, galleryDomainToken(user.id));
  const status = check.verified ? "VERIFIED" : "PENDING";
  await db.user.update({ where: { id: user.id }, data: { galleryDomainStatus: status, galleryDomainNote: check.note } });
  return { domain: fresh.galleryDomain, status, note: check.note };
}

export async function POST(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const denied = await permissionError("settings");
  if (denied) return NextResponse.json({ error: denied }, { status: 403 });
  const body = await req.json().catch(() => ({}));
  const target: DomainTarget = body.target === "GALLERY" ? "GALLERY" : "SITE";

  if (body.action === "start") {
    if (!entriReady()) {
      return NextResponse.json({ error: "One-click connect is not switched on yet. Use the steps below instead.", needsKey: "ENTRI_APPLICATION_ID, ENTRI_SECRET" }, { status: 503 });
    }
    const key = rateLimitKey("domain-connect", req.headers, user.id);
    const wait = retryAfterSeconds(key);
    if (wait > 0) return tooManyAttempts(wait);
    recordFailure(key); // counts every start: Entri tokens are not free to mint

    const flow: DomainFlow = body.flow === "PURCHASE" ? "PURCHASE" : "CONNECT";
    const blocked = await planError(user, target);
    if (blocked) return NextResponse.json({ error: blocked }, { status: 403 });

    let domain = "";
    if (flow === "CONNECT") {
      domain = normalizeDomain(String(body.domain ?? ""));
      if (!isValidDomain(domain)) return NextResponse.json({ error: "Enter a domain like www.yourstudio.com" }, { status: 400 });
    }
    const attached = await attach(user, target, domain);
    if ("error" in attached) return NextResponse.json({ error: attached.error }, { status: attached.status });

    const order = await db.domainOrder.create({ data: { userId: user.id, domain, kind: flow, target, provider: "entri" } });
    let token: string;
    try {
      token = await entriToken();
    } catch (e) {
      await db.domainOrder.update({ where: { id: order.id }, data: { status: "FAILED", note: (e as Error).message.slice(0, 200) } });
      return NextResponse.json({ error: "Could not open one-click connect just now. The steps below still work." }, { status: 502 });
    }
    const dnsRecords = flow === "CONNECT" ? connectRecords(domain, attached.token) : purchaseRecords(attached.token, aRecordTarget(), cnameTarget());
    return NextResponse.json({
      orderId: order.id,
      flow,
      config: {
        applicationId: process.env.ENTRI_APPLICATION_ID,
        token,
        dnsRecords,
        userId: order.id,
        ...(flow === "CONNECT" ? { prefilledDomain: domain } : {}),
      },
    });
  }

  if (body.action === "finish") {
    const order = await db.domainOrder.findFirst({ where: { id: String(body.orderId ?? ""), userId: user.id } });
    if (!order) return NextResponse.json({ error: "Not found" }, { status: 404 });
    const orderTarget: DomainTarget = order.target === "GALLERY" ? "GALLERY" : "SITE";
    const result = parseEntriClose(body.result);
    if (order.status !== "STARTED") {
      return NextResponse.json({ ok: true, ...(await recheck(user, orderTarget)) });
    }
    let domain = order.domain;
    if (order.kind === "PURCHASE" && result.success) {
      domain = addressForPurchased(result.domain, aRecordTarget());
      if (domain) {
        const attached = await attach(user, orderTarget, domain);
        if ("error" in attached) {
          await db.domainOrder.update({ where: { id: order.id }, data: { status: "FAILED", domain, note: attached.error } });
          return NextResponse.json({ error: `Your new domain ${domain} is bought, but ${attached.error.charAt(0).toLowerCase()}${attached.error.slice(1)}` }, { status: attached.status });
        }
      }
    }
    const how = [result.provider && `at ${result.provider}`, result.setupType && `(${result.setupType})`].filter(Boolean).join(" ");
    await db.domainOrder.update({
      where: { id: order.id },
      data: {
        status: result.success ? "DONE" : "FAILED",
        domain,
        provider: result.provider || order.provider,
        note: result.success ? `Finished ${how}`.trim() : `Closed before finishing${result.lastStatus ? ` (${result.lastStatus})` : ""}`,
      },
    });
    const now = await recheck(user, orderTarget);
    return NextResponse.json({ ok: true, finished: result.success, ...now });
  }

  return NextResponse.json({ error: "Unknown action" }, { status: 400 });
}
