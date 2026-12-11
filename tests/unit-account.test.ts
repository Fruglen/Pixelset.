// Account build checks (P14 new-login alert). No database needed.
// Run: node --import tsx --test tests/unit-account.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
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
