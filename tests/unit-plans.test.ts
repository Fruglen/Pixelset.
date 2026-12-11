// Plans build: unit tests that need no database. Apple's servers are a local
// stand-in on localhost; nothing here calls a real service.
// Run: node --import tsx --test tests/unit-plans.test.ts
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { createSign, createVerify, generateKeyPairSync } from "node:crypto";
import type { AddressInfo } from "node:net";

process.env.SESSION_SECRET = process.env.SESSION_SECRET || "localtest-abcdef123456";
const ec = generateKeyPairSync("ec", { namedCurve: "P-256" });
const rsa = generateKeyPairSync("rsa", { modulusLength: 2048 });
process.env.APPLE_CLIENT_ID = "com.example.pixora.web";
process.env.APPLE_TEAM_ID = "TEAM123456";
process.env.APPLE_KEY_ID = "KEY1234567";
process.env.APPLE_PRIVATE_KEY = (ec.privateKey.export({ type: "pkcs8", format: "pem" }) as string).replace(/\n/g, "\\n");

const b64 = (v: string | Buffer) => Buffer.from(v).toString("base64url");
function idToken(claims: Record<string, unknown>, kid = "applekey1", key = rsa.privateKey): string {
  const head = b64(JSON.stringify({ alg: "RS256", kid }));
  const body = b64(JSON.stringify(claims));
  const s = createSign("RSA-SHA256");
  s.update(`${head}.${body}`);
  return `${head}.${body}.${b64(s.sign(key))}`;
}

let server: http.Server;
let lastTokenRequest = "";
let nextIdToken = "";
before(async () => {
  server = http.createServer((req, res) => {
    let buf = "";
    req.on("data", (c) => (buf += c));
    req.on("end", () => {
      res.setHeader("Content-Type", "application/json");
      if (req.url === "/auth/keys") {
        const jwk = rsa.publicKey.export({ format: "jwk" }) as { n: string; e: string; kty: string };
        return res.end(JSON.stringify({ keys: [{ ...jwk, kid: "applekey1", alg: "RS256" }] }));
      }
      if (req.url === "/auth/token") {
        lastTokenRequest = buf;
        const q = new URLSearchParams(buf);
        if (q.get("code") !== "good-code") {
          res.statusCode = 400;
          return res.end(JSON.stringify({ error: "invalid_grant" }));
        }
        return res.end(JSON.stringify({ id_token: nextIdToken }));
      }
      res.statusCode = 404;
      res.end("{}");
    });
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  process.env.APPLE_API_BASE = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
after(() => server.close());

test("P13 codes match the published test values for the standard", async () => {
  const { base32Encode, base32Decode, totpCode, matchTotp, stepAt, otpauthUri, newRecoveryCodes, newTotpSecret } = await import("../src/lib/totp");
  const secret = base32Encode(Buffer.from("12345678901234567890"));
  assert.equal(base32Decode(secret).toString(), "12345678901234567890");
  // RFC 6238 appendix B (SHA-1), last six digits of each eight digit value.
  assert.equal(totpCode(secret, stepAt(59_000)), "287082");
  assert.equal(totpCode(secret, stepAt(1111111109_000)), "081804");
  assert.equal(totpCode(secret, stepAt(1234567890_000)), "005924");
  assert.equal(totpCode(secret, stepAt(20000000000_000)), "353130");
  // One step of clock drift is fine, two is not.
  const now = 1234567890_000;
  assert.equal(matchTotp(secret, "005 924", now), stepAt(now));
  assert.equal(matchTotp(secret, "005924", now + 30_000), stepAt(now));
  assert.equal(matchTotp(secret, "005924", now + 61_000), -1);
  // A code cannot be used twice.
  assert.equal(matchTotp(secret, "005924", now, stepAt(now)), -1);
  assert.equal(matchTotp(secret, "12345", now), -1);
  assert.equal(matchTotp("", "005924", now), -1);
  const uri = otpauthUri(secret, "ann@example.com");
  assert.ok(uri.startsWith("otpauth://totp/Pixora") && /ann(@|%40)example\.com/.test(uri));
  assert.ok(uri.includes(`secret=${secret}`) && uri.includes("issuer=Pixora"));
  const codes = newRecoveryCodes();
  assert.equal(codes.length, 10);
  assert.equal(new Set(codes).size, 10);
  assert.ok(newTotpSecret().length >= 32);
});

test("P15 state is signed, carries the referral and refuses tampering", async () => {
  const { makeAppleState, readAppleState, appleAuthorizeUrl, appleReady } = await import("../src/lib/apple-auth");
  assert.equal(appleReady(), true);
  const { state, nonce } = makeAppleState({ ref: "ANNA20", next: "/settings/security" });
  const read = readAppleState(state);
  assert.equal(read?.nonce, nonce);
  assert.equal(read?.ref, "ANNA20");
  assert.equal(read?.next, "/settings/security");
  assert.equal(readAppleState(state.slice(0, -2) + "xx"), null);
  const [body, sig] = state.split(".");
  const forged = b64(JSON.stringify({ ...JSON.parse(Buffer.from(body, "base64url").toString()), link: "someone-else" }));
  assert.equal(readAppleState(`${forged}.${sig}`), null);
  // An outside address is never kept as the place to go next.
  assert.equal(readAppleState(makeAppleState({ next: "//evil.example" }).state)?.next, "");
  const url = new URL(appleAuthorizeUrl("https://app.example", state, nonce));
  assert.equal(url.searchParams.get("client_id"), "com.example.pixora.web");
  assert.equal(url.searchParams.get("response_mode"), "form_post");
  assert.equal(url.searchParams.get("redirect_uri"), "https://app.example/api/auth/apple/callback");
});

test("P15 the request to Apple is signed with the private key", async () => {
  const { appleClientSecret } = await import("../src/lib/apple-auth");
  const [h, c, s] = appleClientSecret(1_800_000_000).split(".");
  assert.deepEqual(JSON.parse(Buffer.from(h, "base64url").toString()), { alg: "ES256", kid: "KEY1234567" });
  const claims = JSON.parse(Buffer.from(c, "base64url").toString());
  assert.equal(claims.iss, "TEAM123456");
  assert.equal(claims.sub, "com.example.pixora.web");
  assert.equal(claims.aud, "https://appleid.apple.com");
  assert.equal(claims.exp - claims.iat, 300);
  const v = createVerify("SHA256");
  v.update(`${h}.${c}`);
  assert.ok(v.verify({ key: ec.publicKey, dsaEncoding: "ieee-p1363" }, Buffer.from(s, "base64url")));
});

test("P15 the code is swapped for an identity and every claim is checked", async () => {
  const { appleExchange, verifyAppleIdToken } = await import("../src/lib/apple-auth");
  const exp = Math.floor(Date.now() / 1000) + 600;
  const good = { iss: "https://appleid.apple.com", aud: "com.example.pixora.web", exp, sub: "001.abc", email: "Ann@Example.com", email_verified: "true", nonce: "n1" };
  nextIdToken = idToken(good);
  const who = await appleExchange("good-code", "https://app.example", "n1");
  assert.deepEqual(who, { sub: "001.abc", email: "ann@example.com", emailVerified: true });
  const sent = new URLSearchParams(lastTokenRequest);
  assert.equal(sent.get("grant_type"), "authorization_code");
  assert.equal(sent.get("client_secret")?.split(".").length, 3);
  await assert.rejects(appleExchange("bad-code", "https://app.example", "n1"), /invalid_grant/);
  await assert.rejects(verifyAppleIdToken(idToken(good), "other-nonce"), /Nonce/);
  await assert.rejects(verifyAppleIdToken(idToken({ ...good, aud: "com.someone.else" }), "n1"), /different app/);
  await assert.rejects(verifyAppleIdToken(idToken({ ...good, iss: "https://evil.example" }), "n1"), /issuer/);
  await assert.rejects(verifyAppleIdToken(idToken({ ...good, exp: 1000 }), "n1"), /expired/);
  // Signed by somebody who is not Apple.
  const other = generateKeyPairSync("rsa", { modulusLength: 2048 });
  await assert.rejects(verifyAppleIdToken(idToken(good, "applekey1", other.privateKey), "n1"), /Signature/);
  await assert.rejects(verifyAppleIdToken(idToken(good, "nobody"), "n1"), /Unknown signing key/);
  // An unsigned token is refused outright.
  const none = `${b64(JSON.stringify({ alg: "none" }))}.${b64(JSON.stringify(good))}.x`;
  await assert.rejects(verifyAppleIdToken(none, "n1"), /signing method/);
});

test("P18 policies are cleaned and the agree tick needs something to agree to", async () => {
  const { parsePolicies, policySections, hasPolicies, starterPolicies, POLICY_MAX } = await import("../src/lib/gallery-policies");
  assert.deepEqual(parsePolicies(null), { terms: "", privacy: "", refunds: "", requireAccept: false });
  assert.equal(parsePolicies({ requireAccept: true }).requireAccept, false);
  const p = parsePolicies({ terms: "  Personal use only.\r\nNo resale.  ", refunds: "x".repeat(POLICY_MAX + 50), requireAccept: true, extra: "ignored" });
  assert.equal(p.terms, "Personal use only.\nNo resale.");
  assert.equal(p.refunds.length, POLICY_MAX);
  assert.equal(p.requireAccept, true);
  assert.deepEqual(policySections(p), ["terms", "refunds"]);
  assert.equal(hasPolicies(parsePolicies('{"privacy":"We keep your email."}')), true);
  assert.ok(starterPolicies("Emma Studio").terms.includes("Emma Studio"));
});

test("P12 the connect helper names the domain company and the right records", async () => {
  const { hostFromNameservers, recordsFor } = await import("../src/lib/domain-helper");
  assert.equal(hostFromNameservers(["ns41.domaincontrol.com."])?.name, "GoDaddy");
  assert.equal(hostFromNameservers(["anna.ns.cloudflare.com"])?.name, "Cloudflare");
  assert.equal(hostFromNameservers(["dns1.registrar-servers.com"])?.name, "Namecheap");
  assert.equal(hostFromNameservers(["ns1.unknown-host.example"]), null);
  const sub = recordsFor("Gallery.EmmaStudio.com", "tok123");
  assert.equal(sub[0].type, "CNAME");
  assert.equal(sub[0].name, "gallery");
  assert.deepEqual([sub[1].type, sub[1].name, sub[1].value], ["TXT", "_pixora.gallery", "pixora-verify=tok123"]);
  const apex = recordsFor("emmastudio.com");
  assert.equal(apex.length, 1);
  assert.ok(apex[0].type === "A" ? apex[0].name === "@" : apex[0].name === "www");
});

test("P16 French covers every dashboard line and keeps its placeholders", async () => {
  const { DASHBOARD_LANGUAGES, dashboardDict, dashT, navLabels, resolveDashLang } = await import("../src/lib/dashboard-i18n");
  assert.ok(DASHBOARD_LANGUAGES.some((l) => l.id === "fr" && l.label === "Français"));
  const en = dashboardDict("en") as Record<string, string>;
  for (const lang of ["es", "pt", "fr"]) {
    const d = dashboardDict(lang) as Record<string, string>;
    for (const key of Object.keys(en)) {
      assert.ok(d[key], `${lang} is missing ${key}`);
      assert.deepEqual((d[key].match(/\{\w+\}/g) ?? []).sort(), (en[key].match(/\{\w+\}/g) ?? []).sort(), `${lang}.${key} placeholders`);
    }
  }
  const fr = dashT("fr");
  assert.equal(fr.t("welcome", { name: "Emma" }), "Bon retour, Emma");
  assert.equal(fr.nav("Orders"), "Commandes");
  assert.equal(fr.nav("Price Sheets"), "Grilles de prix");
  assert.equal(Object.keys(navLabels("fr")).length >= Object.keys(navLabels("es")).length, true);
  assert.equal(resolveDashLang("auto", "fr-CA,fr;q=0.9,en;q=0.8"), "fr");
  assert.equal(resolveDashLang("fr", "en-US"), "fr");
  assert.equal(resolveDashLang("auto", "de-DE"), "en");
});
