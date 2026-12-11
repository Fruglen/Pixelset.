// Account build checks (P13 two-step sign-in, P14 new-login alert, P21
// account deletion). No database needed.
// Run: node --import tsx --test tests/unit-account.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  base32Encode,
  base32Decode,
  hotp,
  matchTotp,
  totpCode,
  newTotpSecret,
  otpauthUrl,
  newRecoveryCodes,
  hashRecoveryCode,
  useRecoveryCode,
} from "../src/lib/totp";
import { makeLoginTicket, readLoginTicket, spendLoginTicket } from "../src/lib/two-step";
import { deviceLabel, isNewDevice, alertText } from "../src/lib/login-alert";
import { deletionBlocker, looseUserModels } from "../src/lib/account-delete";

const RFC_KEY = Buffer.from("12345678901234567890", "ascii");

test("P13 base32 round trip and RFC 6238 SHA-1 test vectors", () => {
  const b32 = base32Encode(RFC_KEY);
  assert.equal(b32, "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ");
  assert.deepEqual(base32Decode(b32.toLowerCase()), RFC_KEY);
  // RFC 6238 appendix B, last 6 of the 8 digit values.
  assert.equal(totpCode(b32, 59 * 1000), "287082");
  assert.equal(totpCode(b32, 1111111109 * 1000), "081804");
  assert.equal(totpCode(b32, 1234567890 * 1000), "005924");
  assert.equal(totpCode(b32, 2000000000 * 1000), "279037");
  // RFC 4226 appendix D HOTP values.
  assert.equal(hotp(RFC_KEY, 0), "755224");
  assert.equal(hotp(RFC_KEY, 9), "520489");
});

test("P13 codes match one step either side, not two", () => {
  const secret = newTotpSecret();
  assert.equal(base32Decode(secret).length, 20);
  const now = 1_800_000_000_000;
  const step = Math.floor(now / 30000);
  assert.equal(matchTotp(secret, totpCode(secret, now), now), step);
  assert.equal(matchTotp(secret, totpCode(secret, now - 30000), now), step - 1);
  assert.equal(matchTotp(secret, totpCode(secret, now + 30000), now), step + 1);
  assert.equal(matchTotp(secret, totpCode(secret, now - 90000), now), null);
  assert.equal(matchTotp(secret, "12345", now), null);
  assert.equal(matchTotp(secret, "abcdef", now), null);
  assert.match(otpauthUrl(secret, "a@b.com"), /^otpauth:\/\/totp\/Pixora%3Aa%40b\.com\?secret=[A-Z2-7]+&issuer=Pixora/);
});

test("P13 recovery codes work once and only as hashes", () => {
  const codes = newRecoveryCodes();
  assert.equal(codes.length, 10);
  assert.equal(new Set(codes).size, 10);
  for (const c of codes) assert.match(c, /^[a-z2-9]{5}-[a-z2-9]{5}$/);
  const stored = JSON.stringify(codes.map(hashRecoveryCode));
  assert.ok(!stored.includes(codes[0]));
  const left = useRecoveryCode(stored, codes[3].toUpperCase().replace("-", " "));
  assert.ok(left);
  assert.equal(left!.length, 9);
  assert.equal(useRecoveryCode(JSON.stringify(left), codes[3]), null);
  assert.equal(useRecoveryCode(stored, "zzzzz-zzzzz"), null);
});

test("P13 sign-in tickets: signed, expire, and work once", () => {
  const now = Date.now();
  const t = makeLoginTicket("user_1", now);
  assert.equal(readLoginTicket(t, now), "user_1");
  const parts = t.split(".");
  assert.equal(readLoginTicket(["user_2", ...parts.slice(1)].join("."), now), null);
  assert.equal(readLoginTicket(t, now + 6 * 60 * 1000), null);
  spendLoginTicket(t, now);
  assert.equal(readLoginTicket(t, now), null);
  assert.equal(readLoginTicket("junk", now), null);
});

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

test("P21 deletion waits for a renewing paid plan, and finds loose tables", () => {
  assert.equal(deletionBlocker([]), "");
  assert.equal(deletionBlocker([{ status: "ACTIVE", stripeSubscriptionId: "", cancelAtPeriodEnd: false }]), "");
  assert.equal(deletionBlocker([{ status: "ACTIVE", stripeSubscriptionId: "sub_1", cancelAtPeriodEnd: true }]), "");
  assert.equal(deletionBlocker([{ status: "CANCELLED", stripeSubscriptionId: "sub_1", cancelAtPeriodEnd: false }]), "");
  assert.match(deletionBlocker([{ status: "ACTIVE", stripeSubscriptionId: "sub_1", cancelAtPeriodEnd: false }]), /Settings > Plan/);
  const loose = looseUserModels();
  assert.ok(loose.includes("SiteMedia"));
  assert.ok(loose.includes("DomainOrder"));
  assert.ok(!loose.includes("Collection"));
});
