// Native-ready backend checks (D12 push alerts). No database needed.
// Run: node --import tsx --test tests/unit-native.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import {
  b64url,
  fromB64url,
  generateVapidKeys,
  validVapidKeys,
  vapidAuthorization,
  encryptPayload,
  decryptPayload,
  allowedPushEndpoint,
} from "../src/lib/web-push";
import { apnsBody, fcmBody, type NativeMessage } from "../src/lib/native-push";
import { pushKeyForKind, wantsPush, pushText, safeHref, parseRegister, labelFromUserAgent } from "../src/lib/push";
import { PUSH_NOTIFICATIONS } from "../src/lib/account-prefs";

test("encryption follows RFC 8291 when checked with Node's own HKDF", () => {
  // An independent receiver built on crypto.hkdfSync (not the HMAC steps in web-push.ts).
  const browser = crypto.createECDH("prime256v1");
  browser.generateKeys();
  const auth = crypto.randomBytes(16);
  const text = "When I grow up, I want to be a watermelon";
  const msg = encryptPayload(Buffer.from(text), b64url(browser.getPublicKey()), b64url(auth));
  const salt = msg.subarray(0, 16);
  assert.equal(msg.readUInt32BE(16), 4096);
  const idlen = msg[20];
  assert.equal(idlen, 65);
  const asPublic = msg.subarray(21, 21 + idlen);
  const body = msg.subarray(21 + idlen);
  const secret = browser.computeSecret(asPublic);
  const keyInfo = Buffer.concat([Buffer.from("WebPush: info\0"), browser.getPublicKey(), asPublic]);
  const ikm = Buffer.from(crypto.hkdfSync("sha256", secret, auth, keyInfo, 32));
  const cek = Buffer.from(crypto.hkdfSync("sha256", ikm, salt, Buffer.from("Content-Encoding: aes128gcm\0"), 16));
  const nonce = Buffer.from(crypto.hkdfSync("sha256", ikm, salt, Buffer.from("Content-Encoding: nonce\0"), 12));
  const d = crypto.createDecipheriv("aes-128-gcm", cek, nonce);
  d.setAuthTag(body.subarray(body.length - 16));
  const plain = Buffer.concat([d.update(body.subarray(0, body.length - 16)), d.final()]);
  assert.equal(plain[plain.length - 1], 2, "last record ends with the 0x02 delimiter");
  assert.equal(plain.subarray(0, plain.length - 1).toString(), text);
});

test("a browser can read what the server encrypts", () => {
  const browser = crypto.createECDH("prime256v1");
  browser.generateKeys();
  const auth = crypto.randomBytes(16);
  const msg = JSON.stringify({ title: "New booking", body: "Ana booked Saturday 10 AM", href: "/bookings" });
  const sealed = encryptPayload(Buffer.from(msg), b64url(browser.getPublicKey()), b64url(auth));
  assert.equal(decryptPayload(sealed, browser, auth).toString(), msg);
  assert.throws(() => encryptPayload(Buffer.from("x"), "short", b64url(auth)));
});

test("VAPID header is a valid ES256 token for the push service's origin", () => {
  const keys = generateVapidKeys();
  assert.ok(validVapidKeys(keys));
  assert.ok(!validVapidKeys({ publicKey: "abc", privateKey: "def" }));
  const now = 1_800_000_000;
  const header = vapidAuthorization("https://fcm.googleapis.com/fcm/send/abc123", keys, "https://mypixora.com", now);
  const m = /^vapid t=([^.]+)\.([^.]+)\.([^,]+), k=(.+)$/.exec(header);
  assert.ok(m);
  const claims = JSON.parse(fromB64url(m[2]).toString());
  assert.equal(claims.aud, "https://fcm.googleapis.com");
  assert.equal(claims.sub, "https://mypixora.com");
  assert.ok(claims.exp > now && claims.exp <= now + 24 * 3600);
  assert.equal(m[4], keys.publicKey);
  const pub = fromB64url(keys.publicKey);
  const jwk = { kty: "EC", crv: "P-256", x: b64url(pub.subarray(1, 33)), y: b64url(pub.subarray(33, 65)) };
  const ok = crypto.verify("sha256", Buffer.from(`${m[1]}.${m[2]}`), { key: crypto.createPublicKey({ key: jwk, format: "jwk" }), dsaEncoding: "ieee-p1363" }, fromB64url(m[3]));
  assert.ok(ok);
});

test("only real browser push services are accepted", () => {
  for (const ok of [
    "https://fcm.googleapis.com/fcm/send/abc",
    "https://updates.push.services.mozilla.com/wpush/v2/abc",
    "https://web.push.apple.com/QGx",
    "https://wns2-par02p.notify.windows.com/w/?token=abc",
  ])
    assert.ok(allowedPushEndpoint(ok), ok);
  for (const bad of [
    "http://fcm.googleapis.com/fcm/send/abc",
    "https://fcm.googleapis.com:8443/x",
    "https://evil.example.com/push",
    "https://fcm.googleapis.com.evil.com/x",
    "https://127.0.0.1/x",
    "not a url",
  ])
    assert.ok(!allowedPushEndpoint(bad), bad);
});

test("every alert kind maps to a toggle on the settings screen", () => {
  const keys = new Set(PUSH_NOTIFICATIONS.map((n) => n.key));
  for (const kind of ["BOOKING", "QUOTE_ACCEPTED", "INVOICE_PAID", "CONTRACT_SIGNED", "QUESTIONNAIRE_COMPLETED", "LIST_SUBMITTED", "ORDER", "FORM_SUBMISSION", "MESSAGE", "SYSTEM", "SOMETHING_NEW"])
    assert.ok(keys.has(pushKeyForKind(kind)), kind);
  assert.equal(pushKeyForKind("INVOICE_PAID"), "payments");
  assert.equal(pushKeyForKind("CONTRACT_SIGNED"), "documents");
  assert.equal(wantsPush(null, "BOOKING"), true);
  assert.equal(wantsPush({ push: { bookings: false } }, "BOOKING"), false);
  assert.equal(wantsPush({ push: { bookings: false } }, "ORDER"), true);
});

test("alert text is trimmed for a lock screen and links stay inside Pixora", () => {
  const t = pushText("x".repeat(300), "  many   spaces\nhere ");
  assert.ok(t.title.length <= 110);
  assert.equal(t.body, "many spaces here");
  assert.equal(pushText("", "").title, "Pixora");
  assert.equal(safeHref("/bookings/1"), "/bookings/1");
  assert.equal(safeHref("//evil.com"), "/");
  assert.equal(safeHref("https://evil.com"), "/");
});

test("register calls from a browser and from the phone apps are read correctly", () => {
  const p256dh = b64url(crypto.createECDH("prime256v1").generateKeys());
  const auth = b64url(crypto.randomBytes(16));
  const web = parseRegister({ endpoint: "https://fcm.googleapis.com/fcm/send/abc", keys: { p256dh, auth } }, "Mozilla/5.0 (iPhone) Version/17 Safari/605");
  assert.ok(!("error" in web));
  if (!("error" in web)) {
    assert.equal(web.platform, "WEB");
    assert.equal(web.label, "Safari on iPhone");
  }
  assert.ok("error" in parseRegister({ endpoint: "https://evil.example.com/x", keys: { p256dh, auth } }));
  assert.ok("error" in parseRegister({ endpoint: "https://fcm.googleapis.com/fcm/send/abc", keys: { p256dh: "x", auth } }));

  const ios = parseRegister({ platform: "ios", token: "AB".repeat(32), appId: "app.pixora.studio", sandbox: true });
  assert.ok(!("error" in ios));
  if (!("error" in ios)) {
    assert.equal(ios.platform, "IOS");
    assert.equal(ios.endpoint, "ab".repeat(32));
    assert.equal(ios.sandbox, true);
  }
  assert.ok("error" in parseRegister({ platform: "ios", token: "not-hex" }));
  const android = parseRegister({ platform: "android", token: "fcmToken:APA91b" + "x".repeat(40) });
  assert.ok(!("error" in android) && android.platform === "ANDROID");
  assert.equal(labelFromUserAgent("Mozilla/5.0 (Windows NT 10.0) Chrome/120 Safari/537", "WEB"), "Chrome on Windows");
});

test("Apple and Google payloads carry the link the app should open", () => {
  const msg: NativeMessage = { title: "Invoice paid", body: "Ana paid $350", href: "/invoices/9", kind: "INVOICE_PAID", tag: "t1" };
  const a = apnsBody(msg);
  assert.equal(a.aps.alert.title, "Invoice paid");
  assert.equal(a.href, "/invoices/9");
  const f = fcmBody("tok", msg);
  assert.equal(f.message.token, "tok");
  assert.equal(f.message.data.href, "/invoices/9");
  assert.equal(f.message.notification.body, "Ana paid $350");
});

test("Lightroom plugin download holds every file with this Pixora's address", async () => {
  const JSZip = (await import("jszip")).default;
  const { buildLightroomPlugin, PLUGIN_FILES } = await import("../src/lib/lightroom-plugin");
  const zip = await JSZip.loadAsync(await buildLightroomPlugin("https://studio.mypixora.com/"));
  for (const name of PLUGIN_FILES) assert.ok(zip.file(`Pixora.lrplugin/${name}`), name);
  assert.ok(zip.file("How to install.txt"));
  const config = await zip.file("Pixora.lrplugin/PixoraConfig.lua")!.async("string");
  assert.match(config, /serverUrl = "https:\/\/studio\.mypixora\.com"/);
  const info = await zip.file("Pixora.lrplugin/Info.lua")!.async("string");
  assert.match(info, /LrExportServiceProvider/);
  const provider = await zip.file("Pixora.lrplugin/PixoraPublishServiceProvider.lua")!.async("string");
  for (const fn of ["processRenderedPhotos", "deletePhotosFromPublishedCollection", "renamePublishedCollection", "deletePublishedCollection", "getCollectionBehaviorInfo"])
    assert.match(provider, new RegExp(`function provider\\.${fn}\\(`), fn);
  assert.ok(!/pixieset/i.test(provider + info + config));
});

test("only a plain address is written into the plugin's settings file", async () => {
  const { pluginServerUrl, pluginConfig } = await import("../src/lib/lightroom-plugin");
  assert.equal(pluginServerUrl("https://mypixora.com/"), "https://mypixora.com");
  assert.equal(pluginServerUrl("http://localhost:3000"), "http://localhost:3000");
  assert.equal(pluginServerUrl('https://x.com" } os.execute("rm") --'), "");
  assert.equal(pluginServerUrl("javascript:alert(1)"), "");
  assert.match(pluginConfig('https://a.com"'), /serverUrl = ""/);
});

test("the plugin's Lua endpoints match the API routes that exist", async () => {
  const { readFileSync, existsSync } = await import("node:fs");
  const lua = readFileSync("integrations/lightroom/Pixora.lrplugin/PixoraAPI.lua", "utf8");
  const routes: [RegExp, string][] = [
    [/"\/me"/, "src/app/api/v1/me/route.ts"],
    [/"\/collections"/, "src/app/api/v1/collections/route.ts"],
    [/"\/collections\/" \.\. id\b/, "src/app/api/v1/collections/[id]/route.ts"],
    [/\/sets", \{ name/, "src/app/api/v1/collections/[id]/sets/route.ts"],
    [/"\/sets\/" \.\. setId/, "src/app/api/v1/sets/[id]/route.ts"],
    [/\/photos", content/, "src/app/api/v1/collections/[id]/photos/route.ts"],
    [/"\/photos\/" \.\. photoId \.\. "\/file"/, "src/app/api/v1/photos/[id]/file/route.ts"],
    [/"\/photos\/" \.\. photoId\)/, "src/app/api/v1/photos/[id]/route.ts"],
  ];
  for (const [re, file] of routes) {
    assert.match(lua, re, file);
    assert.ok(existsSync(file), file);
  }
});
