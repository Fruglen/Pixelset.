import { promises as dns } from "dns";
import { aRecordTarget, cnameTarget, isApex, isValidDomain, normalizeDomain } from "./site-domains";

// Plans build 2026-12-11 (P12): work out where a domain's DNS is managed and
// give the exact records and the exact screen to add them on, so connecting a
// domain is copy and paste instead of guesswork. Reads public DNS only.

export interface DnsHost {
  id: string;
  name: string;
  /** Where the DNS records screen is, in that company's own menu words. */
  where: string;
}

const HOSTS: { match: RegExp; host: DnsHost }[] = [
  { match: /cloudflare\.com$/, host: { id: "cloudflare", name: "Cloudflare", where: "Open the domain, then DNS, then Records, then Add record. Set Proxy status to DNS only (grey cloud)." } },
  { match: /domaincontrol\.com$/, host: { id: "godaddy", name: "GoDaddy", where: "My Products, then DNS next to the domain, then Add New Record." } },
  { match: /registrar-servers\.com$/, host: { id: "namecheap", name: "Namecheap", where: "Domain List, then Manage, then Advanced DNS, then Add New Record." } },
  { match: /(googledomains\.com|squarespacedns\.com|squarespace-dns\.com)$/, host: { id: "squarespace", name: "Squarespace Domains", where: "Domains, pick the domain, then DNS, then DNS Settings, then Add record." } },
  { match: /ui-dns\.(com|org|de|biz)$/, host: { id: "ionos", name: "IONOS", where: "Domains and SSL, the cog next to the domain, then DNS, then Add record." } },
  { match: /wixdns\.net$/, host: { id: "wix", name: "Wix", where: "Domains, the three dots next to the domain, then Manage DNS Records." } },
  { match: /awsdns/, host: { id: "route53", name: "Amazon Route 53", where: "Hosted zones, pick the domain, then Create record." } },
  { match: /hover\.com$/, host: { id: "hover", name: "Hover", where: "Pick the domain, then the DNS tab, then Add a record." } },
  { match: /porkbun\.com$/, host: { id: "porkbun", name: "Porkbun", where: "Domain Management, then DNS next to the domain." } },
  { match: /name\.com$/, host: { id: "namecom", name: "Name.com", where: "My Domains, pick the domain, then Manage DNS Records." } },
  { match: /gandi\.net$/, host: { id: "gandi", name: "Gandi", where: "Domain, pick the domain, then DNS Records, then Add record." } },
  { match: /ovh\.(net|com|ca)$/, host: { id: "ovh", name: "OVHcloud", where: "Web Cloud, Domain names, pick the domain, then DNS zone, then Add an entry." } },
  { match: /bluehost\.com$/, host: { id: "bluehost", name: "Bluehost", where: "Domains, then Manage next to the domain, then DNS." } },
  { match: /dreamhost\.com$/, host: { id: "dreamhost", name: "DreamHost", where: "Websites, Manage Websites, then DNS Settings." } },
  { match: /dns-parking\.com$/, host: { id: "hostinger", name: "Hostinger", where: "Domains, pick the domain, then DNS / Nameservers." } },
  { match: /digitalocean\.com$/, host: { id: "digitalocean", name: "DigitalOcean", where: "Networking, Domains, pick the domain, then create a record." } },
  { match: /vercel-dns\.com$/, host: { id: "vercel", name: "Vercel", where: "Domains, pick the domain, then DNS Records." } },
  { match: /netlify\.com$|nsone\.net$/, host: { id: "netlify", name: "Netlify", where: "Domains, pick the domain, then DNS settings, then Add new record." } },
  { match: /wordpress\.com$/, host: { id: "wordpress", name: "WordPress.com", where: "Upgrades, Domains, pick the domain, then DNS records." } },
  { match: /shopify\.com$/, host: { id: "shopify", name: "Shopify", where: "Settings, Domains, pick the domain, then DNS settings." } },
];

export function hostFromNameservers(ns: string[]): DnsHost | null {
  for (const raw of ns) {
    const n = raw.toLowerCase().replace(/\.$/, "");
    const hit = HOSTS.find((h) => h.match.test(n));
    if (hit) return hit.host;
  }
  return null;
}

export interface DnsRecordStep {
  type: "CNAME" | "A" | "TXT";
  name: string;
  value: string;
  why: string;
}

/** The records to add for a domain. A root domain cannot take a CNAME at most companies, so it gets the A record when one is set. */
export function recordsFor(domainRaw: string, token = ""): DnsRecordStep[] {
  const domain = normalizeDomain(domainRaw);
  const apex = isApex(domain);
  const sub = apex ? "@" : domain.split(".").slice(0, -2).join(".");
  const out: DnsRecordStep[] = [];
  const a = aRecordTarget();
  if (apex && a) out.push({ type: "A", name: "@", value: a, why: "Points the bare domain at Pixora." });
  else out.push({ type: "CNAME", name: apex ? "www" : sub, value: cnameTarget(), why: apex ? "Points www at Pixora. Then forward the bare domain to www at your domain company." : "Points this address at Pixora." });
  if (token) out.push({ type: "TXT", name: apex ? "_pixora" : `_pixora.${sub}`, value: `pixora-verify=${token}`, why: "Proves the domain is yours. Optional once the first record is live." });
  return out;
}

export interface DomainHelp {
  ok: boolean;
  error?: string;
  domain: string;
  registered: boolean;
  host: DnsHost | null;
  nameservers: string[];
  records: DnsRecordStep[];
}

export async function domainHelp(input: string, token = ""): Promise<DomainHelp> {
  const domain = normalizeDomain(input);
  if (!isValidDomain(domain)) return { ok: false, error: "That does not look like a domain. Try something like yourstudio.com.", domain, registered: false, host: null, nameservers: [], records: [] };
  const root = domain.split(".").slice(-2).join(".");
  let ns: string[] = [];
  try {
    ns = await dns.resolveNs(root);
  } catch {
    ns = [];
  }
  return { ok: true, domain, registered: ns.length > 0, host: hostFromNameservers(ns), nameservers: ns.slice(0, 4), records: recordsFor(domain, token) };
}
