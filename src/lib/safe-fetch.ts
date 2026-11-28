import dns from "dns";
import https from "https";
import type { IncomingMessage } from "http";
import net from "net";

// GLE-124 (M7): the only way server code may fetch a user-supplied URL.
// HTTPS on port 443 to public addresses only. The address check runs inside
// the socket's DNS lookup, so the IP that was validated is the IP connected
// to (no DNS-rebinding window), and every redirect hop is validated again.

/** Matches the JPEG/PNG upload limit in uploadLimitBytes (src/lib/media.ts). */
export const EXTERNAL_MAX_BYTES = 100 * 1024 * 1024;
const DEFAULT_TIMEOUT_MS = 30_000;
const MAX_REDIRECTS = 5;
const DNS_CHECK_TIMEOUT_MS = 3_000;

const blockedV4 = new net.BlockList();
for (const [addr, prefix] of [
  ["0.0.0.0", 8],
  ["10.0.0.0", 8],
  ["100.64.0.0", 10],
  ["127.0.0.0", 8],
  ["169.254.0.0", 16], // link-local, includes the 169.254.169.254 cloud metadata address
  ["172.16.0.0", 12],
  ["192.0.0.0", 24],
  ["192.0.2.0", 24],
  ["192.88.99.0", 24],
  ["192.168.0.0", 16],
  ["198.18.0.0", 15],
  ["198.51.100.0", 24],
  ["203.0.113.0", 24],
  ["224.0.0.0", 4],
  ["240.0.0.0", 4],
] as const) {
  blockedV4.addSubnet(addr, prefix, "ipv4");
}

// IPv6 is allow-listed: only global unicast passes. That also rejects loopback,
// link-local, unique-local, multicast, NAT64 and IPv4-mapped addresses.
const globalV6 = new net.BlockList();
globalV6.addSubnet("2000::", 3, "ipv6");
const blockedV6 = new net.BlockList();
blockedV6.addSubnet("2001::", 23, "ipv6"); // protocol assignments, includes Teredo
blockedV6.addSubnet("2001:db8::", 32, "ipv6");
blockedV6.addSubnet("2002::", 16, "ipv6"); // 6to4 can embed a private IPv4
blockedV6.addSubnet("3fff::", 20, "ipv6");

export function isBlockedIp(ip: string): boolean {
  const family = net.isIP(ip);
  if (family === 4) return blockedV4.check(ip, "ipv4");
  if (family === 6) return !globalV6.check(ip, "ipv6") || blockedV6.check(ip, "ipv6");
  return true;
}

function bareHost(url: URL): string {
  return url.hostname.replace(/^\[|\]$/g, "").replace(/\.$/, "").toLowerCase();
}

/** Parse and apply every check that needs no network. Null when not allowed. */
export function parseExternalUrl(raw: string): URL | null {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return null;
  }
  if (url.protocol !== "https:" || url.username || url.password) return null;
  if (url.port && url.port !== "443") return null;
  const host = bareHost(url);
  if (!host || host === "localhost" || /\.(localhost|local|internal)$/.test(host)) return null;
  if (net.isIP(host) && isBlockedIp(host)) return null;
  return url;
}

const safeLookup: net.LookupFunction = (hostname, options, callback) => {
  dns.lookup(hostname, { ...options, all: true } as dns.LookupAllOptions, (err, addresses) => {
    if (err) return callback(err, "", 0);
    if (!addresses.length || addresses.some((a) => isBlockedIp(a.address))) {
      return callback(new Error("This address is not allowed"), "", 0);
    }
    if (options.all) return callback(null, addresses);
    callback(null, addresses[0].address, addresses[0].family);
  });
};

async function hostResolvesPrivate(host: string): Promise<boolean> {
  if (net.isIP(host)) return isBlockedIp(host);
  let timer: NodeJS.Timeout | undefined;
  try {
    const addresses = await Promise.race([
      dns.promises.lookup(host, { all: true }),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error("dns timeout")), DNS_CHECK_TIMEOUT_MS);
      }),
    ]);
    return addresses.some((a) => isBlockedIp(a.address));
  } catch {
    // Unresolvable right now: nothing to block, and every fetch re-checks.
    return false;
  } finally {
    clearTimeout(timer);
  }
}

/** Add-time filter: keeps only URLs that pass the checks, in their original order. */
export async function filterPublicUrls(urls: string[]): Promise<string[]> {
  const parsed = urls.map((raw) => ({ raw, url: parseExternalUrl(raw) }));
  const hosts = Array.from(new Set(parsed.flatMap((p) => (p.url ? [bareHost(p.url)] : []))));
  const privateHosts = new Set<string>();
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(8, hosts.length) }, async () => {
      while (next < hosts.length) {
        const host = hosts[next++];
        if (await hostResolvesPrivate(host)) privateHosts.add(host);
      }
    })
  );
  return parsed.filter((p) => p.url && !privateHosts.has(bareHost(p.url))).map((p) => p.raw);
}

export interface SafeFetchResult {
  ok: boolean;
  status: number;
  contentType: string;
  bytes: Buffer;
}

function requestOnce(
  url: URL,
  headers: Record<string, string>,
  signal: AbortSignal
): Promise<IncomingMessage> {
  return new Promise((resolve, reject) => {
    const req = https.request(url, { method: "GET", headers, lookup: safeLookup, agent: false, signal }, resolve);
    req.on("error", reject);
    req.end();
  });
}

function readCapped(res: IncomingMessage, maxBytes: number): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const declared = Number(res.headers["content-length"]);
    if (Number.isFinite(declared) && declared > maxBytes) {
      res.destroy();
      return reject(new Error("The file is too large"));
    }
    const chunks: Buffer[] = [];
    let total = 0;
    res.on("data", (c: Buffer) => {
      total += c.length;
      if (total > maxBytes) {
        res.destroy();
        return reject(new Error("The file is too large"));
      }
      chunks.push(c);
    });
    res.on("end", () => resolve(Buffer.concat(chunks)));
    res.on("error", reject);
    res.on("aborted", () => reject(new Error("The connection was closed")));
  });
}

/** Fetch a user-supplied URL under the rules above. Throws when blocked or unreachable. */
export async function safeFetch(
  raw: string,
  opts: { maxBytes?: number; timeoutMs?: number; headers?: Record<string, string> } = {}
): Promise<SafeFetchResult> {
  const maxBytes = opts.maxBytes ?? EXTERNAL_MAX_BYTES;
  const signal = AbortSignal.timeout(opts.timeoutMs ?? DEFAULT_TIMEOUT_MS);
  const headers = { "User-Agent": "Pixora/1.0", ...opts.headers };
  let current = raw;
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    const url = parseExternalUrl(current);
    if (!url) throw new Error("This URL is not allowed");
    const res = await requestOnce(url, headers, signal);
    const status = res.statusCode ?? 0;
    if ([301, 302, 303, 307, 308].includes(status) && res.headers.location) {
      res.destroy();
      current = new URL(res.headers.location, url).toString();
      continue;
    }
    const contentType = String(res.headers["content-type"] ?? "");
    if (status < 200 || status >= 300) {
      res.destroy();
      return { ok: false, status, contentType, bytes: Buffer.alloc(0) };
    }
    return { ok: true, status, contentType, bytes: await readCapped(res, maxBytes) };
  }
  throw new Error("Too many redirects");
}

/** Bytes of a user-supplied URL, or null for any failure or blocked address. */
export async function safeFetchBytes(raw: string): Promise<Buffer | null> {
  try {
    const res = await safeFetch(raw);
    return res.ok ? res.bytes : null;
  } catch {
    return null;
  }
}
