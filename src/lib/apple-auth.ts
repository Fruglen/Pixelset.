import { createHash, createHmac, createPublicKey, createSign, createVerify, randomBytes } from "crypto";
import { SESSION_SECRET, safeEqual } from "./session-secret";

// Plans build 2026-12-11 (P15): Sign in with Apple, the full web flow.
//
// Needs four values from an Apple Developer account (see docs/keys-setup.md):
//   APPLE_CLIENT_ID    the Services ID, for example com.yourstudio.pixora.web
//   APPLE_TEAM_ID      the 10 character team id
//   APPLE_KEY_ID       the id of the "Sign in with Apple" key
//   APPLE_PRIVATE_KEY  the contents of the .p8 key file
// Without all four the button is not shown and the routes answer "not set up".
//
// Flow: /api/auth/apple/start sends the browser to Apple with a signed state
// and a nonce. Apple posts back a one-time code. Pixora swaps the code for an
// identity token (signing the request with the private key), checks Apple's
// signature on that token against Apple's published keys, and then signs the
// person in. APPLE_API_BASE points tests at a local stand-in.

export function appleReady(): boolean {
  return !!(process.env.APPLE_CLIENT_ID && process.env.APPLE_TEAM_ID && process.env.APPLE_KEY_ID && process.env.APPLE_PRIVATE_KEY);
}

export function appleMissing(): string[] {
  return ["APPLE_CLIENT_ID", "APPLE_TEAM_ID", "APPLE_KEY_ID", "APPLE_PRIVATE_KEY"].filter((k) => !process.env[k]);
}

const APPLE_ISSUER = "https://appleid.apple.com";
const base = () => (process.env.APPLE_API_BASE || APPLE_ISSUER).replace(/\/$/, "");
const b64 = (v: Buffer | string) => Buffer.from(v).toString("base64url");

export function appleRedirectUri(origin: string): string {
  return process.env.APPLE_REDIRECT_URI || `${(process.env.NEXT_PUBLIC_APP_URL || origin).replace(/\/$/, "")}/api/auth/apple/callback`;
}

// ---------------------------------------------------------------- state

export interface AppleState {
  nonce: string;
  ref: string; // referral code carried through sign-up
  link: string; // user id when an existing account is adding Apple
  next: string;
  exp: number;
}

const signState = (body: string) => createHmac("sha256", SESSION_SECRET).update(`apple-state:${body}`).digest("base64url");

export function makeAppleState(input: { ref?: string; link?: string; next?: string }): { state: string; nonce: string } {
  const nonce = randomBytes(16).toString("hex");
  const payload: AppleState = { nonce, ref: (input.ref ?? "").slice(0, 40), link: input.link ?? "", next: /^\/(?!\/)/.test(input.next ?? "") ? (input.next as string).slice(0, 200) : "", exp: Date.now() + 10 * 60000 };
  const body = b64(JSON.stringify(payload));
  return { state: `${body}.${signState(body)}`, nonce };
}

export function readAppleState(state: string): AppleState | null {
  const [body, sig] = (state || "").split(".");
  if (!body || !sig || !safeEqual(sig, signState(body))) return null;
  try {
    const v = JSON.parse(Buffer.from(body, "base64url").toString("utf8")) as AppleState;
    return v.exp > Date.now() ? v : null;
  } catch {
    return null;
  }
}

export function appleAuthorizeUrl(origin: string, state: string, nonce: string): string {
  const q = new URLSearchParams({
    response_type: "code",
    response_mode: "form_post", // Apple requires this when a name or email is asked for
    client_id: process.env.APPLE_CLIENT_ID || "",
    redirect_uri: appleRedirectUri(origin),
    scope: "name email",
    state,
    nonce,
  });
  return `${base()}/auth/authorize?${q}`;
}

// ---------------------------------------------------------------- client secret

/** The short-lived signed note that proves to Apple this request comes from Pixora. */
export function appleClientSecret(nowSeconds = Math.floor(Date.now() / 1000)): string {
  const header = b64(JSON.stringify({ alg: "ES256", kid: process.env.APPLE_KEY_ID }));
  const claims = b64(JSON.stringify({ iss: process.env.APPLE_TEAM_ID, iat: nowSeconds, exp: nowSeconds + 300, aud: APPLE_ISSUER, sub: process.env.APPLE_CLIENT_ID }));
  // The key is often pasted into a settings screen with "\n" typed out.
  const key = (process.env.APPLE_PRIVATE_KEY || "").replace(/\\n/g, "\n");
  const signer = createSign("SHA256");
  signer.update(`${header}.${claims}`);
  const sig = signer.sign({ key, dsaEncoding: "ieee-p1363" });
  return `${header}.${claims}.${b64(sig)}`;
}

// ---------------------------------------------------------------- token

export interface AppleIdentity {
  sub: string;
  email: string;
  emailVerified: boolean;
}

type Jwk = { kid: string; kty: string; n: string; e: string; alg?: string };
let keyCache: { at: number; keys: Jwk[] } | null = null;

async function appleKeys(force = false): Promise<Jwk[]> {
  if (!force && keyCache && Date.now() - keyCache.at < 6 * 3600e3) return keyCache.keys;
  const res = await fetch(`${base()}/auth/keys`, { cache: "no-store" });
  if (!res.ok) throw new Error("Apple's keys could not be read");
  const data = (await res.json()) as { keys?: Jwk[] };
  keyCache = { at: Date.now(), keys: data.keys ?? [] };
  return keyCache.keys;
}

/** Check Apple's signature and the claims of an identity token. Throws when anything is off. */
export async function verifyAppleIdToken(idToken: string, nonce: string): Promise<AppleIdentity> {
  const [h, p, s] = idToken.split(".");
  if (!h || !p || !s) throw new Error("Malformed identity token");
  const header = JSON.parse(Buffer.from(h, "base64url").toString("utf8")) as { kid?: string; alg?: string };
  if (header.alg !== "RS256") throw new Error("Unexpected signing method");
  let jwk = (await appleKeys()).find((k) => k.kid === header.kid);
  if (!jwk) jwk = (await appleKeys(true)).find((k) => k.kid === header.kid); // Apple rotated its keys
  if (!jwk) throw new Error("Unknown signing key");
  const verifier = createVerify("RSA-SHA256");
  verifier.update(`${h}.${p}`);
  const good = verifier.verify(createPublicKey({ key: { kty: jwk.kty, n: jwk.n, e: jwk.e }, format: "jwk" }), Buffer.from(s, "base64url"));
  if (!good) throw new Error("Signature does not match");
  const c = JSON.parse(Buffer.from(p, "base64url").toString("utf8")) as Record<string, unknown>;
  if (c.iss !== APPLE_ISSUER) throw new Error("Wrong issuer");
  const aud = Array.isArray(c.aud) ? c.aud : [c.aud];
  if (!aud.includes(process.env.APPLE_CLIENT_ID)) throw new Error("Token is for a different app");
  if (typeof c.exp !== "number" || c.exp * 1000 < Date.now()) throw new Error("Token has expired");
  // Apple returns the nonce as sent, or its SHA-256 on some native flows.
  const hashed = createHash("sha256").update(nonce).digest("hex");
  if (typeof c.nonce !== "string" || !(safeEqual(c.nonce, nonce) || safeEqual(c.nonce, hashed))) throw new Error("Nonce does not match");
  if (typeof c.sub !== "string" || !c.sub) throw new Error("No subject");
  return { sub: c.sub, email: typeof c.email === "string" ? c.email.toLowerCase().trim() : "", emailVerified: c.email_verified === true || c.email_verified === "true" };
}

/** Swap the one-time code for an identity token and check it. */
export async function appleExchange(code: string, origin: string, nonce: string): Promise<AppleIdentity> {
  const res = await fetch(`${base()}/auth/token`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ client_id: process.env.APPLE_CLIENT_ID || "", client_secret: appleClientSecret(), code, grant_type: "authorization_code", redirect_uri: appleRedirectUri(origin) }),
    cache: "no-store",
  });
  const data = (await res.json().catch(() => ({}))) as { id_token?: string; error?: string };
  if (!res.ok || !data.id_token) throw new Error(data.error || "Apple did not accept the sign-in code");
  return verifyAppleIdToken(data.id_token, nonce);
}
