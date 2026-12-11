import { NextRequest, NextResponse } from "next/server";
import { promises as dns } from "dns";
import { db } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth";
import { appBaseUrl } from "@/lib/mailer";
import { cnameTargetFromBase, dnsRecordFor } from "@/lib/mobile-app-design";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

async function safe<T>(fn: () => Promise<T>, fallback: T): Promise<T> {
  try {
    return await fn();
  } catch {
    return fallback;
  }
}

// A11: live DNS check for an app's custom domain. Passes when the domain's
// CNAME points at the Pixora host, or (for providers that flatten CNAMEs) it
// resolves to the same addresses as the Pixora host.
export async function GET(_req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const app = await db.mobileApp.findFirst({ where: { id: params.id, userId: user.id }, select: { customDomain: true } });
  if (!app) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const domain = app.customDomain;
  const target = cnameTargetFromBase(appBaseUrl());
  if (!domain) return NextResponse.json({ connected: false, note: "No domain saved yet." });
  const record = dnsRecordFor(domain, target);
  const [cname, a, targetA] = await Promise.all([
    safe(() => dns.resolveCname(domain), [] as string[]),
    safe(() => dns.resolve4(domain), [] as string[]),
    safe(() => dns.resolve4(target), [] as string[]),
  ]);
  const cnameOk = cname.some((c) => c.toLowerCase().replace(/\.$/, "") === target);
  const aOk = a.length > 0 && targetA.length > 0 && a.every((ip) => targetA.includes(ip));
  if (cnameOk || aOk) return NextResponse.json({ connected: true, record, note: `Connected: ${domain} points at ${target}.` });
  const note = cname.length
    ? `${domain} points at ${cname.join(", ")}, not ${target}.`
    : a.length
      ? `${domain} resolves, but not to Pixora. Add the CNAME record below.`
      : "No DNS record found yet. Changes can take up to 48 hours to spread.";
  return NextResponse.json({ connected: false, record, note });
}
