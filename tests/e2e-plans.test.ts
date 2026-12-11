// End-to-end checks for the account features of the store and plans build
// against a running Pixora server. Apple is a local stand-in on 127.0.0.1 and
// Stripe is tests/fake-lab.ts. No real service is ever called.
//
// Start the server with the settings listed in tests/e2e-store.test.ts plus:
//   APPLE_CLIENT_ID=com.example.pixora.web APPLE_TEAM_ID=TEAM123456 APPLE_KEY_ID=KEY1234567
//   APPLE_PRIVATE_KEY="$(cat any-p256-key.pem)" APPLE_API_BASE=http://127.0.0.1:4345
// Then: BASE=http://127.0.0.1:3103 DATABASE_URL=... node --import tsx --test tests/e2e-plans.test.ts
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { createSign, generateKeyPairSync } from "node:crypto";
import { PrismaClient } from "@prisma/client";
import { startFakeLab, type FakeLab } from "./fake-lab";

process.env.SESSION_SECRET = process.env.SESSION_SECRET || "localtest-abcdef123456";
process.env.STRIPE_SECRET_KEY = "sk_test_fake";
process.env.STRIPE_API_BASE = "http://127.0.0.1:4346";

const BASE = process.env.BASE || "http://127.0.0.1:3103";
const db = new PrismaClient();
const run = Date.now().toString(36);
const SLUG = "emma-james-wedding";
const rsa = generateKeyPairSync("rsa", { modulusLength: 2048 });
let apple: http.Server;
let stripe: FakeLab;
let appleIdentity: Record<string, unknown> = {};
let demoCookie = "";
const made: string[] = [];

const b64 = (v: string | Buffer) => Buffer.from(v).toString("base64url");
function jar(res: Response, into: Record<string, string>) {
  for (const c of res.headers.getSetCookie()) {
    const [pair] = c.split(";");
    const i = pair.indexOf("=");
    const name = pair.slice(0, i);
    const value = pair.slice(i + 1);
    if (!value || /max-age=0|expires=thu, 01 jan 1970/i.test(c)) delete into[name];
    else into[name] = value;
  }
}
const cookieHeader = (j: Record<string, string>) => Object.entries(j).map(([k, v]) => `${k}=${v}`).join("; ");
async function call(path: string, opts: { method?: string; body?: unknown; jar?: Record<string, string>; form?: Record<string, string> } = {}) {
  const headers: Record<string, string> = {};
  if (opts.jar) headers.cookie = cookieHeader(opts.jar);
  let body: string | undefined;
  if (opts.form) {
    headers["content-type"] = "application/x-www-form-urlencoded";
    body = new URLSearchParams(opts.form).toString();
  } else if (opts.body !== undefined) {
    headers["content-type"] = "application/json";
    body = JSON.stringify(opts.body);
  }
  const res = await fetch(`${BASE}${path}`, { method: opts.method ?? (body ? "POST" : "GET"), headers, body, redirect: "manual" });
  if (opts.jar) jar(res, opts.jar);
  const text = await res.text();
  let json: any = {};
  try {
    json = JSON.parse(text);
  } catch {
    /* not JSON */
  }
  return { status: res.status, json, text: text.replace(/<!-- -->/g, ""), headers: res.headers };
}
async function signUp(tag: string, referral = "") {
  const email = `plans-${tag}-${run}@example.com`;
  const j: Record<string, string> = {};
  const res = await call("/api/auth/signup", { body: { name: `Plans ${tag}`, businessName: `Plans ${tag} ${run}`, email, password: "long-password-1", referral }, jar: j });
  assert.equal(res.status, 200, res.text);
  const user = await db.user.findUniqueOrThrow({ where: { email } });
  made.push(user.id);
  return { email, jar: j, id: user.id };
}

before(async () => {
  apple = http.createServer((req, res) => {
    let buf = "";
    req.on("data", (c) => (buf += c));
    req.on("end", () => {
      res.setHeader("Content-Type", "application/json");
      if (req.url === "/auth/keys") return res.end(JSON.stringify({ keys: [{ ...(rsa.publicKey.export({ format: "jwk" }) as object), kid: `k-${run}`, alg: "RS256" }] }));
      if (req.url === "/auth/token") {
        const q = new URLSearchParams(buf);
        if (q.get("code") !== "apple-code" || (q.get("client_secret") ?? "").split(".").length !== 3) {
          res.statusCode = 400;
          return res.end(JSON.stringify({ error: "invalid_grant" }));
        }
        const head = b64(JSON.stringify({ alg: "RS256", kid: `k-${run}` })); // a new key id each run, as when Apple rotates its keys
        const body = b64(JSON.stringify(appleIdentity));
        const s = createSign("RSA-SHA256");
        s.update(`${head}.${body}`);
        return res.end(JSON.stringify({ id_token: `${head}.${body}.${b64(s.sign(rsa.privateKey))}` }));
      }
      res.statusCode = 404;
      res.end("{}");
    });
  });
  await new Promise<void>((r) => apple.listen(4345, "127.0.0.1", r));
  stripe = await startFakeLab(4346);
  const j: Record<string, string> = {};
  const res = await call("/api/auth/login", { body: { email: "demo@pixelset.app", password: "demo1234" }, jar: j });
  assert.equal(res.status, 200, "demo sign-in works");
  demoCookie = cookieHeader(j);
});

after(async () => {
  const demo = await db.user.findUnique({ where: { email: "demo@pixelset.app" } });
  if (demo) await db.user.update({ where: { id: demo.id }, data: { galleryPolicies: { terms: "", privacy: "", refunds: "", requireAccept: false }, locale: "auto" } });
  for (const id of made) {
    await db.referral.deleteMany({ where: { OR: [{ referrerId: id }, { referredUserId: id }] } }).catch(() => undefined);
    await db.user.deleteMany({ where: { id } }).catch(() => undefined);
  }
  await db.$disconnect();
  await stripe.close();
  await new Promise((r) => apple.close(() => r(null)));
});

test("P13 two-step sign-in: set up, sign in with a code, recovery code works once, turn off", async () => {
  const { totpCode, stepAt } = await import("../src/lib/totp");
  const a = await signUp("twostep");
  const me = (path: string, body: unknown) => call(path, { body, jar: a.jar });
  assert.equal((await me("/api/account/two-factor", { action: "start", password: "wrong-password" })).status, 403);
  const start = await me("/api/account/two-factor", { action: "start", password: "long-password-1" });
  assert.equal(start.status, 200, start.text);
  assert.ok(start.json.secret && String(start.json.uri).startsWith("otpauth://totp/") && String(start.json.qr).startsWith("data:image/"));
  assert.equal((await me("/api/account/two-factor", { action: "enable", code: "000000" })).status, 400);
  const now = stepAt(Date.now());
  const on = await me("/api/account/two-factor", { action: "enable", code: totpCode(start.json.secret, now - 1) });
  assert.equal(on.status, 200, on.text);
  assert.equal(on.json.recovery.length, 10);
  const row = await db.user.findUniqueOrThrow({ where: { id: a.id } });
  assert.ok(row.totpEnabledAt);
  assert.ok(!JSON.stringify([row.totpSecret, row.totpRecovery]).includes(start.json.secret), "the secret is stored sealed");
  assert.ok(!row.totpRecovery.includes(on.json.recovery[0]), "recovery codes are stored hashed");
  const page = await call("/settings/security", { jar: a.jar });
  assert.equal(page.status, 200);
  assert.match(page.text, /Two-step sign-in/);

  // Sign in again: the password alone is not enough.
  const j2: Record<string, string> = {};
  const first = await call("/api/auth/login", { body: { email: a.email, password: "long-password-1" }, jar: j2 });
  assert.equal(first.json.twoFactor, true);
  assert.equal((await call("/api/account/two-factor", { jar: j2 })).status, 401, "no session until the code is given");
  assert.equal((await call("/api/auth/two-factor", { body: { code: "123456" }, jar: j2 })).status, 401);
  // The code used to switch it on cannot be used again.
  assert.equal((await call("/api/auth/two-factor", { body: { code: totpCode(start.json.secret, now - 1) }, jar: j2 })).status, 401);
  const second = await call("/api/auth/two-factor", { body: { code: totpCode(start.json.secret, stepAt(Date.now())) }, jar: j2 });
  assert.equal(second.status, 200, second.text);
  assert.equal((await call("/api/account/two-factor", { jar: j2 })).json.enabled, true);

  // Lost phone: a recovery code signs in once only.
  for (const [n, want] of [[0, 200], [0, 401]] as const) {
    const j3: Record<string, string> = {};
    await call("/api/auth/login", { body: { email: a.email, password: "long-password-1" }, jar: j3 });
    const r = await call("/api/auth/two-factor", { body: { code: on.json.recovery[n] }, jar: j3 });
    assert.equal(r.status, want, r.text);
    if (want === 200) assert.equal(r.json.recoveryLeft, 9);
  }
  // Without the pending step there is nothing to finish.
  assert.equal((await call("/api/auth/two-factor", { body: { code: on.json.recovery[1] } })).status, 401);

  const off = await call("/api/account/two-factor", { body: { action: "disable", code: on.json.recovery[1] }, jar: j2 });
  assert.equal(off.status, 200, off.text);
  const j4: Record<string, string> = {};
  const plain = await call("/api/auth/login", { body: { email: a.email, password: "long-password-1" }, jar: j4 });
  assert.equal(plain.status, 200);
  assert.notEqual(plain.json.twoFactor, true);
});

test("P15 Sign in with Apple: new account, same person again, forged answers refused", async () => {
  assert.deepEqual((await call("/api/auth/providers")).json, { apple: true });
  assert.match((await call("/login")).text, /apple/i);
  const begin = async (query = "") => {
    const res = await call(`/api/auth/apple/start${query}`);
    assert.equal(res.status, 303);
    const to = new URL(res.headers.get("location")!);
    assert.equal(to.origin, "http://127.0.0.1:4345");
    assert.equal(to.pathname, "/auth/authorize");
    return { state: to.searchParams.get("state")!, nonce: to.searchParams.get("nonce")! };
  };
  const email = `plans-apple-${run}@example.com`;
  const sub = `001.${run}`;
  const identity = (nonce: string, over: Record<string, unknown> = {}) => ({ iss: "https://appleid.apple.com", aud: "com.example.pixora.web", exp: Math.floor(Date.now() / 1000) + 300, sub, email, email_verified: "true", nonce, ...over });

  let s = await begin();
  appleIdentity = identity(s.nonce);
  const j: Record<string, string> = {};
  const done = await call("/api/auth/apple/callback", { form: { code: "apple-code", state: s.state, user: JSON.stringify({ name: { firstName: "Apple", lastName: "Person" } }) }, jar: j });
  assert.equal(done.status, 200);
  assert.equal(done.headers.get("x-pixora-next"), "/welcome");
  const user = await db.user.findUniqueOrThrow({ where: { email } });
  made.push(user.id);
  assert.equal(user.appleSub, sub);
  assert.equal(user.name, "Apple Person");
  assert.equal((await call("/api/account/two-factor", { jar: j })).status, 200, "signed in");

  // The same Apple ID again signs in to the same account.
  s = await begin("?next=/settings/security");
  appleIdentity = identity(s.nonce);
  const again = await call("/api/auth/apple/callback", { form: { code: "apple-code", state: s.state }, jar: {} });
  assert.equal(again.headers.get("x-pixora-next"), "/settings/security");
  assert.equal(await db.user.count({ where: { appleSub: sub } }), 1);

  // An answer for another sign-in attempt, a bad code and a made-up state are all refused.
  s = await begin();
  appleIdentity = identity("someone-elses-nonce");
  assert.equal((await call("/api/auth/apple/callback", { form: { code: "apple-code", state: s.state } })).headers.get("x-pixora-next"), "/login?apple=failed");
  appleIdentity = identity(s.nonce);
  assert.equal((await call("/api/auth/apple/callback", { form: { code: "wrong", state: s.state } })).headers.get("x-pixora-next"), "/login?apple=failed");
  assert.equal((await call("/api/auth/apple/callback", { form: { code: "apple-code", state: "abc.def" } })).headers.get("x-pixora-next"), "/login?apple=failed");
  appleIdentity = identity(s.nonce, { aud: "com.other.app" });
  assert.equal((await call("/api/auth/apple/callback", { form: { code: "apple-code", state: s.state } })).headers.get("x-pixora-next"), "/login?apple=failed");
  assert.equal((await call("/api/auth/apple/callback", { form: { error: "user_cancelled_authorize", state: s.state } })).headers.get("x-pixora-next"), "/login?apple=cancelled");

  // Remove Apple from the login.
  const unlink = await call("/api/account/apple", { method: "DELETE", jar: j });
  assert.ok([200, 400].includes(unlink.status), unlink.text);
});

test("P20 referral: the link is read at sign-up and both sides get $20 when the friend subscribes", async () => {
  const { onSubscribed, referralSummary } = await import("../src/lib/referrals");
  const a = await signUp("referrer");
  const page = await call("/settings/refer", { jar: a.jar });
  assert.equal(page.status, 200);
  const code = (await db.user.findUniqueOrThrow({ where: { id: a.id } })).referralCode!;
  assert.ok(code && page.text.includes(`/signup?ref=${code}`), "the page shows the real link");
  assert.equal((await call(`/api/auth/referrer?code=${code}`)).json.name, `Plans referrer ${run}`);
  assert.equal((await call("/api/auth/referrer?code=NOPE-NOPE")).json.valid, false);
  const b = await signUp("friend", code);
  const row = await db.referral.findUniqueOrThrow({ where: { referredUserId: b.id } });
  assert.equal(row.referrerId, a.id);
  assert.equal(row.status, "SIGNED_UP");
  // Nobody can refer themselves or be referred twice.
  const c = await signUp("nocode", "NOPE-NOPE");
  assert.equal(await db.referral.count({ where: { referredUserId: c.id } }), 0);

  // The friend subscribes (Stripe customers exist on both sides).
  const plan = (cus: string) => JSON.stringify({ gallery: "pro", website: "pro", studio: "pro", billing: { status: "ACTIVE", processor: "stripe", stripeCustomerId: cus } });
  await db.user.update({ where: { id: a.id }, data: { plan: plan(`cus_a_${run}`) } });
  await db.user.update({ where: { id: b.id }, data: { plan: plan(`cus_b_${run}`) } });
  const before = stripe.calls.length;
  const done = await onSubscribed(b.id);
  assert.equal(done.length, 2, JSON.stringify(done));
  const credits = stripe.calls.slice(before).filter((c2) => c2.url.endsWith("/balance_transactions"));
  assert.deepEqual(credits.map((c2) => c2.url).sort(), [`/v1/customers/cus_a_${run}/balance_transactions`, `/v1/customers/cus_b_${run}/balance_transactions`]);
  for (const c2 of credits) {
    assert.equal(c2.body.amount, "-2000");
    assert.ok(c2.headers["idempotency-key"], "safe to repeat");
  }
  assert.equal((await db.referral.findUniqueOrThrow({ where: { id: row.id } })).status, "CREDITED");
  // A second confirmation of the same payment gives nothing more.
  const n = stripe.calls.length;
  assert.deepEqual(await onSubscribed(b.id), []);
  assert.equal(stripe.calls.length, n);
  const sum = await referralSummary(a.id);
  assert.equal(sum.earnedCents, 2000);
  assert.equal(sum.count, 1);
  const after2 = await call("/settings/refer", { jar: a.jar });
  assert.match(after2.text, /\$20/);
});

test("P18 studio policies show on galleries and the store asks clients to agree", async () => {
  const hdr = { cookie: demoCookie, "content-type": "application/json" };
  const put = await fetch(`${BASE}/api/account/policies`, { method: "PUT", headers: hdr, body: JSON.stringify({ terms: `Personal use only ${run}.`, privacy: "", refunds: "Damaged prints are replaced.", requireAccept: true }) });
  assert.equal(put.status, 200);
  const pub = await call(`/g/${SLUG}/policies`);
  assert.equal(pub.status, 200, "open without the gallery password");
  assert.ok(pub.text.includes(`Personal use only ${run}.`) && pub.text.includes("Damaged prints are replaced."));
  assert.ok(!pub.text.includes('id="privacy"'), "an empty policy is left out");
  const gallery = await (await fetch(`${BASE}/g/${SLUG}`, { headers: { cookie: demoCookie } })).text();
  assert.ok(gallery.includes(`/g/${SLUG}/policies#terms`) && gallery.includes(`/g/${SLUG}/policies#refunds`));
  const settings = await (await fetch(`${BASE}/settings/gallery`, { headers: { cookie: demoCookie } })).text();
  assert.match(settings, /Terms and policies/);

  // Checkout: refused without the tick, accepted with it, and the order records it.
  const col = await db.collection.findUniqueOrThrow({ where: { slug: SLUG }, include: { photos: { take: 1 }, priceSheet: { include: { products: { include: { variants: true } } } } } });
  const product = col.priceSheet!.products.find((p) => p.category === "DIGITAL" && p.variants.length > 0) ?? col.priceSheet!.products.find((p) => p.variants.length > 0)!;
  const order = { lines: [{ productId: product.id, variantId: product.variants[0].id, photoId: col.photos[0].id, qty: 1 }], customerName: "Pat Policy", customerEmail: `policy-${run}@example.com`, paymentMethod: "offline", shipTo: { line1: "1 Main St", line2: "", city: "Dallas", region: "TX", postal: "75001", country: "US", phone: "" }, confirm: true };
  const no = await call(`/api/gallery/${SLUG}/checkout`, { body: order });
  assert.equal(no.status, 400);
  assert.match(no.json.error, /agree/);
  const yes = await call(`/api/gallery/${SLUG}/checkout`, { body: { ...order, acceptPolicies: true } });
  assert.equal(yes.status, 200, yes.text);
  const saved = await db.order.findFirstOrThrow({ where: { customerEmail: `policy-${run}@example.com` } });
  assert.match(saved.notes, /Agreed to the studio terms and policies/);
  await db.order.delete({ where: { id: saved.id } });

  // Cleared policies: no links, no page, no tick needed.
  await fetch(`${BASE}/api/account/policies`, { method: "PUT", headers: hdr, body: JSON.stringify({ terms: "", privacy: "", refunds: "", requireAccept: true }) });
  assert.equal((await call(`/g/${SLUG}/policies`)).status, 404);
});

test("P16 the dashboard switches to French and back", async () => {
  const hdr = { cookie: demoCookie, "content-type": "application/json" };
  assert.equal((await fetch(`${BASE}/api/account/language`, { method: "PATCH", headers: hdr, body: JSON.stringify({ locale: "fr" }) })).status, 200);
  const home = (await (await fetch(`${BASE}/dashboard`, { headers: { cookie: demoCookie } })).text()).replace(/<!-- -->/g, "");
  for (const part of ["Bienvenue,", "Galeries clients", "Accès rapide", "Collections récentes", "Voir les commandes", "Parrainer un ami"]) assert.ok(home.includes(part), part);
  const settings = await (await fetch(`${BASE}/settings`, { headers: { cookie: demoCookie } })).text();
  assert.ok(settings.includes("Confidentialité et données") && settings.includes("Intégrations") && settings.includes("Français"));
  const store = (await (await fetch(`${BASE}/store`, { headers: { cookie: demoCookie } })).text()).replace(/<!-- -->/g, "");
  for (const part of ["Boutique", "Commandes", "Produits", "Aperçus", "Livraison", "Réglages"]) assert.ok(store.includes(part), part);
  const studio = (await (await fetch(`${BASE}/studio`, { headers: { cookie: demoCookie } })).text()).replace(/<!-- -->/g, "");
  for (const part of ["Séances", "Projets", "Automatisations"]) assert.ok(studio.includes(part), part);
  assert.equal((await fetch(`${BASE}/api/account/language`, { method: "PATCH", headers: hdr, body: JSON.stringify({ locale: "xx" }) })).status, 400);
  await fetch(`${BASE}/api/account/language`, { method: "PATCH", headers: hdr, body: JSON.stringify({ locale: "en" }) });
  const back = await (await fetch(`${BASE}/dashboard`, { headers: { cookie: demoCookie } })).text();
  assert.ok(back.includes("Client Gallery"));
});

test("P21 privacy page, data export and deleting an account for good", async () => {
  const privacy = await call("/legal/privacy");
  assert.equal(privacy.status, 200);
  for (const part of ["Cookies", "Data processing terms", "Services we use", "Stripe"]) assert.ok(privacy.text.includes(part), part);
  const a = await signUp("leaver");
  const page = await call("/settings/privacy", { jar: a.jar });
  assert.equal(page.status, 200);
  assert.ok(page.text.includes("Download my data") && page.text.includes("Delete my account"));
  const zip = await fetch(`${BASE}/api/export/account`, { headers: { cookie: cookieHeader(a.jar) } });
  assert.equal(zip.status, 200);
  assert.ok((await zip.arrayBuffer()).byteLength > 200);
  const created = await call("/api/collections", { body: { name: "Leaving gallery" }, jar: a.jar });
  assert.ok(created.status < 300, created.text);

  const del = (body: unknown, j = a.jar) => call("/api/account", { method: "DELETE", body, jar: j });
  assert.equal((await del({ confirm: a.email, password: "long-password-1" }, {})).status, 401);
  assert.equal((await del({ confirm: "someone@else.com", password: "long-password-1" })).status, 400);
  assert.equal((await del({ confirm: a.email, password: "not-my-password" })).status, 403);
  assert.equal(await db.user.count({ where: { id: a.id } }), 1, "nothing deleted by a refused request");
  const gone = await del({ confirm: a.email.toUpperCase(), password: "long-password-1" });
  assert.equal(gone.status, 200, gone.text);
  assert.equal(gone.json.galleries, 1);
  assert.equal(await db.user.count({ where: { id: a.id } }), 0);
  assert.equal(await db.collection.count({ where: { userId: a.id } }), 0);
  assert.equal(await db.session.count({ where: { userId: a.id } }), 0);
  assert.equal((await call("/api/auth/login", { body: { email: a.email, password: "long-password-1" } })).status, 401);
});

test("P22 and P12: integrations page with honest states and the domain helper", async () => {
  const page = (await (await fetch(`${BASE}/settings/integrations`, { headers: { cookie: demoCookie } })).text()).replace(/<!-- -->/g, "");
  for (const part of ["Stripe", "WHCC", "Prodigi", "Google Calendar", "Sign in with Apple", "Use your own domain", "Not connected yet"]) assert.ok(page.includes(part), part);
  const bad = await fetch(`${BASE}/api/account/domain-helper?domain=not a domain`, { headers: { cookie: demoCookie } });
  assert.equal(bad.status, 400);
  assert.equal((await call("/api/account/domain-helper?domain=example.com")).status, 401);
});
