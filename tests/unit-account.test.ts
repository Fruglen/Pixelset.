// Account build checks: P14 new-login alert, P12 one-click domains. (P13 two-step sign-in and P21
// account deletion are covered in tests/unit-plans.test.ts and
// tests/e2e-plans.test.ts.) No database needed.
// Run: node --import tsx --test tests/unit-account.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { deviceLabel, isNewDevice, alertText } from "../src/lib/login-alert";

test("P14 device labels and when a sign-in is new", () => {
  assert.equal(deviceLabel("Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Version/18.0 Mobile/15E148 Safari/604.1"), "Safari on iPhone");
  assert.equal(deviceLabel("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0 Safari/537.36 Edg/131.0"), "Edge on Windows");
  assert.equal(deviceLabel("Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0) AppleWebKit/537.36 Chrome/131.0 Safari/537.36"), "Chrome on Mac");
  assert.equal(deviceLabel(""), "an unknown browser");
  // No recorded devices yet (logins from before this build): stay quiet.
  assert.equal(isNewDevice([], "Chrome on Mac"), false);
  assert.equal(isNewDevice([{ device: "" }], "Chrome on Mac"), false);
  assert.equal(isNewDevice([{ device: "Chrome on Mac" }], "Chrome on Mac"), false);
  assert.equal(isNewDevice([{ device: "Chrome on Mac" }], "Safari on iPhone"), true);
  const mail = alertText({ name: "Glen", device: "Safari on iPhone", ip: "203.0.113.9", at: "Dec 11", link: "https://x/settings/security" });
  assert.match(mail.subject, /Safari on iPhone/);
  assert.match(mail.text, /203\.0\.113\.9/);
  assert.match(mail.text, /settings\/security/);
  assert.ok(!/\n\n\n/.test(mail.text));
});

test("P12 one-click domain records, purchase address, close event and token", async () => {
  const { connectRecords, purchaseRecords, addressForPurchased, parseEntriClose, entriToken, entriReady } = await import("../src/lib/entri");
  delete process.env.SITE_A_RECORD;
  process.env.SITE_CNAME_TARGET = "sites.mypixora.com";
  // A subdomain gets a CNAME on its own name plus the proof record beside it.
  assert.deepEqual(connectRecords("www.janestudio.com", "abc123"), [
    { type: "CNAME", host: "www", value: "sites.mypixora.com", ttl: 300 },
    { type: "TXT", host: "_pixora.www", value: "pixora-verify=abc123", ttl: 300 },
  ]);
  // A bought domain goes on www unless the server has an A record for the bare name.
  assert.deepEqual(purchaseRecords("tok", "", "sites.mypixora.com").map((r) => `${r.type} ${r.host}`), ["CNAME www", "TXT _pixora.www"]);
  assert.deepEqual(purchaseRecords("tok", "203.0.113.7", "sites.mypixora.com").map((r) => `${r.type} ${r.host}`), ["CNAME www", "A @", "TXT _pixora"]);
  assert.equal(addressForPurchased("JaneStudio.com", ""), "www.janestudio.com");
  assert.equal(addressForPurchased("janestudio.com,janestudio.net", "203.0.113.7"), "janestudio.com");
  assert.equal(addressForPurchased("not a domain", ""), "");
  // Only known fields, with the right types, come through from the browser.
  assert.deepEqual(parseEntriClose({ success: "yes", domain: 5, provider: "GoDaddy", setupType: "automatic", extra: 1 }), {
    success: false, domain: "", provider: "GoDaddy", setupType: "automatic", lastStatus: "",
  });
  // Token: hidden without keys, minted on the server with them.
  delete process.env.ENTRI_APPLICATION_ID;
  delete process.env.ENTRI_SECRET;
  assert.equal(entriReady(), false);
  await assert.rejects(entriToken());
  process.env.ENTRI_APPLICATION_ID = "app_1";
  process.env.ENTRI_SECRET = "sec_1";
  assert.equal(entriReady(), true);
  let sent: { url: string; body: string } | null = null;
  const fake = (async (url: string, init: RequestInit) => {
    sent = { url, body: String(init.body) };
    return new Response(JSON.stringify({ auth_token: "jwt.here" }), { status: 200 });
  }) as unknown as typeof fetch;
  assert.equal(await entriToken(fake), "jwt.here");
  assert.equal(sent!.url, "https://api.goentri.com/token");
  assert.deepEqual(JSON.parse(sent!.body), { applicationId: "app_1", secret: "sec_1" });
  const bad = (async () => new Response("no", { status: 401 })) as unknown as typeof fetch;
  await assert.rejects(entriToken(bad), /401/);
  delete process.env.ENTRI_APPLICATION_ID;
  delete process.env.ENTRI_SECRET;
});

test("P14 the alert is raised on the one path every sign-in ends on", () => {
  const src = readFileSync("src/lib/sign-in.ts", "utf8");
  assert.equal((src.match(/await openSession\(user\)/g) || []).length, 2, "password-only and two-step sign-ins both open the session through openSession");
  assert.match(src, /maybeAlertNewLogin\(user\.id, session\.id, session\.device, session\.ip\)/);
});
