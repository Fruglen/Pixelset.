import { recordsFor } from "./domain-helper";
import { isValidDomain, normalizeDomain } from "./site-domains";

// Account build 2026-12-11 (P12): one-click domain connect and buying a new
// domain without leaving Pixora, through Entri. Entri signs in to the
// photographer's domain company for them (GoDaddy, Namecheap, Cloudflare and
// most others) and adds our records, or sells a new domain with the records
// already set. Needs ENTRI_APPLICATION_ID and ENTRI_SECRET on the server;
// without them the buttons stay hidden and the copy-and-paste steps remain.

export type DomainTarget = "SITE" | "GALLERY";
export type DomainFlow = "CONNECT" | "PURCHASE";

export interface EntriRecord {
  type: "A" | "CNAME" | "TXT";
  host: string;
  value: string;
  ttl: number;
}

export function entriReady(): boolean {
  return !!(process.env.ENTRI_APPLICATION_ID && process.env.ENTRI_SECRET);
}

function apiBase(): string {
  // Overridable so tests can stand in a local fake.
  return (process.env.ENTRI_API_URL || "https://api.goentri.com").replace(/\/$/, "");
}

/** The records Entri adds for a domain the photographer already owns. Same records as the copy-and-paste steps. */
export function connectRecords(domainRaw: string, verifyToken: string): EntriRecord[] {
  return recordsFor(domainRaw, verifyToken).map((r) => ({ type: r.type, host: r.name, value: r.value, ttl: 300 }));
}

/**
 * The records for a domain bought inside Pixora. The name isn't known until
 * the purchase is done, so the site goes on www (works at every registrar)
 * and the bare domain gets the A record when the server has one.
 */
export function purchaseRecords(verifyToken: string, aRecord: string, cname: string): EntriRecord[] {
  const out: EntriRecord[] = [{ type: "CNAME", host: "www", value: cname, ttl: 300 }];
  if (aRecord) out.push({ type: "A", host: "@", value: aRecord, ttl: 300 });
  // The proof record sits next to the address that gets connected (see addressForPurchased).
  if (verifyToken) out.push({ type: "TXT", host: aRecord ? "_pixora" : "_pixora.www", value: `pixora-verify=${verifyToken}`, ttl: 300 });
  return out;
}

/** After a purchase: the address that gets connected. www when the server has no A record for the bare domain. */
export function addressForPurchased(domainRaw: string, aRecord: string): string {
  const d = normalizeDomain(String(domainRaw).split(",")[0] || "");
  if (!isValidDomain(d)) return "";
  const bare = d.replace(/^www\./, "");
  return aRecord ? bare : `www.${bare}`;
}

/** A short-lived Entri token (Entri says 60 minutes), minted on the server so the secret never reaches a browser. */
export async function entriToken(fetchImpl: typeof fetch = fetch): Promise<string> {
  const applicationId = process.env.ENTRI_APPLICATION_ID || "";
  const secret = process.env.ENTRI_SECRET || "";
  if (!applicationId || !secret) throw new Error("Entri is not set up on the server.");
  const res = await fetchImpl(`${apiBase()}/token`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ applicationId, secret }),
  });
  if (!res.ok) throw new Error(`Entri token request failed (${res.status}).`);
  const data = (await res.json().catch(() => ({}))) as { auth_token?: string };
  if (!data.auth_token) throw new Error("Entri did not return a token.");
  return data.auth_token;
}

/** What the browser reports when the Entri window closes. Only used as a hint: Pixora's own DNS check decides if a domain is live. */
export interface EntriClose {
  success: boolean;
  domain: string;
  provider: string;
  setupType: string;
  lastStatus: string;
}

export function parseEntriClose(raw: unknown): EntriClose {
  const o = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const str = (v: unknown, max = 120) => (typeof v === "string" ? v.slice(0, max) : "");
  return {
    success: o.success === true,
    domain: str(o.domain, 255),
    provider: str(o.provider, 60),
    setupType: str(o.setupType, 30),
    lastStatus: str(o.lastStatus, 60),
  };
}
