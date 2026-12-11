// Gallery build checks. No database needed (the film test needs ffmpeg).
// Run: node --import tsx --test tests/unit-gal.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { storageRefusal, storageLimitBytes, formatStorage, kbFor, clampFileSize, type StorageUsage } from "../src/lib/storage-meter";
import { PLAN_STORAGE_BYTES, FREE_STORAGE_BYTES, STORAGE_ADDON_BLOCK_BYTES } from "../src/lib/pricing";
import { sortPhotoIds } from "../src/lib/photo-sort";
import { parseVideoEmbed, planVideoLongEdge, transcodeToLongEdge, probeVideoSize, makeVideoPosterAt } from "../src/lib/media";
import { sealForOwner, openForOwner } from "../src/lib/secret-vault";
import { validEmail } from "../src/lib/subscribers";

process.env.SESSION_SECRET ||= "unit-test-secret-abcdef";

const usage = (over: Partial<StorageUsage> = {}): StorageUsage => ({
  usedBytes: 0,
  limitBytes: PLAN_STORAGE_BYTES,
  rawBytes: 0,
  rawLimitBytes: PLAN_STORAGE_BYTES,
  videoBytes: 0,
  photoBytes: 0,
  percent: 0,
  free: false,
  ...over,
});

test("storage: the plan limit comes from one constant, plus add-on blocks", () => {
  const paid = { gallery: "PRO", website: "FREE", studio: "FREE", billing: { status: "active", addOns: {} } } as never;
  assert.equal(storageLimitBytes(paid), PLAN_STORAGE_BYTES);
  const withBlocks = { gallery: "PRO", website: "FREE", studio: "FREE", billing: { status: "active", addOns: { extraStorageBlocks: 2 } } } as never;
  assert.equal(storageLimitBytes(withBlocks), PLAN_STORAGE_BYTES + 2 * STORAGE_ADDON_BLOCK_BYTES);
  assert.ok(FREE_STORAGE_BYTES < PLAN_STORAGE_BYTES);
});

test("storage: an upload that fits is allowed, one that goes over is refused with a clear message", () => {
  assert.equal(storageRefusal({ name: "a.jpg", size: 5_000_000, mediaType: "IMAGE", usage: usage({ usedBytes: 10 }) }), null);
  const full = usage({ usedBytes: PLAN_STORAGE_BYTES - 1000 });
  const msg = storageRefusal({ name: "big.jpg", size: 5_000_000, mediaType: "IMAGE", usage: full });
  assert.ok(msg && /storage/i.test(msg) && msg.includes("big.jpg"), String(msg));
});

test("storage: sizes are counted in KB and shown in plain units", () => {
  assert.equal(kbFor(1), 1);
  assert.equal(kbFor(2048), 2);
  assert.equal(clampFileSize(4 * 1024 ** 3), 2147483647);
  assert.equal(formatStorage(1024 ** 4), "1 TB");
  assert.equal(formatStorage(1.5 * 1024 ** 3), "1.5 GB");
});

test("photo sorting: name, capture time and reverse", () => {
  const rows = [
    { id: "b", filename: "IMG_10.jpg", capturedAt: new Date("2026-01-02"), createdAt: new Date("2026-02-01"), order: 0 },
    { id: "a", filename: "IMG_2.jpg", capturedAt: new Date("2026-01-03"), createdAt: new Date("2026-02-02"), order: 1 },
    { id: "c", filename: "IMG_1.jpg", capturedAt: new Date("2026-01-01"), createdAt: new Date("2026-02-03"), order: 2 },
  ];
  assert.deepEqual(sortPhotoIds(rows as never, "name"), ["c", "a", "b"]);
  assert.deepEqual(sortPhotoIds(rows as never, "nameDesc"), ["b", "a", "c"]);
  assert.deepEqual(sortPhotoIds(rows as never, "captured"), ["c", "b", "a"]);
});

test("video links: only real YouTube and Vimeo links become embedded items", () => {
  assert.ok(parseVideoEmbed("https://www.youtube.com/watch?v=dQw4w9WgXcQ")?.embedUrl.startsWith("https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ"));
  assert.equal(parseVideoEmbed("https://youtu.be/dQw4w9WgXcQ?t=3")?.id, "dQw4w9WgXcQ");
  assert.ok(parseVideoEmbed("https://vimeo.com/123456789")?.embedUrl.startsWith("https://player.vimeo.com/video/123456789"));
  assert.equal(parseVideoEmbed("https://evil.example/watch?v=dQw4w9WgXcQ"), null);
  assert.equal(parseVideoEmbed("javascript:alert(1)"), null);
});

test("PIN copies: sealed for the owner and opened again, tampering gives nothing", () => {
  const sealed = sealForOwner("4821");
  assert.notEqual(sealed, "4821");
  assert.equal(openForOwner(sealed), "4821");
  assert.equal(openForOwner(sealed.slice(0, -4) + "AAAA"), "");
  assert.equal(openForOwner(""), "");
});

test("subscriber emails are validated", () => {
  assert.ok(validEmail("a@b.co"));
  assert.ok(!validEmail("nope"));
});

test("film: a 4K upload is really transcoded down to the plan resolution with ffmpeg", async () => {
  assert.equal(planVideoLongEdge(false), 1920);
  assert.equal(planVideoLongEdge(true), 4096);
  const dir = mkdtempSync(path.join(tmpdir(), "galtest-"));
  const src = path.join(dir, "in.mp4");
  execFileSync("ffmpeg", ["-v", "error", "-f", "lavfi", "-i", "testsrc=size=3840x2160:rate=10", "-t", "1", "-pix_fmt", "yuv420p", "-c:v", "libx264", "-preset", "ultrafast", src]);
  const out = path.join(dir, "out.mp4");
  assert.equal(await transcodeToLongEdge(src, out, 1920), true);
  const size = await probeVideoSize(out);
  assert.deepEqual(size, { width: 1920, height: 1080 });
  const poster = path.join(dir, "p.jpg");
  assert.equal(await makeVideoPosterAt(out, poster, 0.5), true);
  assert.ok(existsSync(poster));
});

// ---- Marketing and expiry reminders ----
import { validAudience, audienceTokens, slugFromGalleryUrl, campaignHtml, campaignText, campaignStats, personalise } from "../src/lib/campaigns";
import { dueReminderSlots } from "../src/lib/expiry-reminders";

test("campaign audiences: several sources can be combined, junk is refused", () => {
  assert.ok(validAudience("OPT_INS"));
  assert.ok(validAudience("COLLECTION:abc123+COLLECTION:def456+SUBSCRIBERS+SOURCE:POPUP+URL:smith-wedding"));
  assert.deepEqual(audienceTokens("A+B"), ["A", "B"]);
  assert.ok(!validAudience("EVERYONE"));
  assert.ok(!validAudience("OPT_INS+<script>"));
  assert.ok(!validAudience(""));
  assert.equal(slugFromGalleryUrl("https://photos.example.com/g/smith-wedding?x=1"), "smith-wedding");
  assert.equal(slugFromGalleryUrl("not a link"), "");
});

test("campaign email: cover, button, postal address, unsubscribe link and tracking pixel, with text escaped", () => {
  const look = { subject: "Hi", body: "Hello <b>there</b>\n\nSecond", coverImageUrl: "https://img.example/c.jpg", buttonLabel: "Open gallery", buttonUrl: "https://x.example/g/a" };
  const o = { business: "Lake Studio", address: "1 Main St\nSpringfield", unsubscribeUrl: "https://app.example/unsubscribe?t=tok", pixelUrl: "https://app.example/api/campaigns/open/tok" };
  const html = campaignHtml(look, o);
  assert.ok(html.includes('src="https://img.example/c.jpg"'));
  assert.ok(html.includes("Open gallery") && html.includes('href="https://x.example/g/a"'));
  assert.ok(html.includes("1 Main St, Springfield"));
  assert.ok(html.includes("unsubscribe?t=tok") && html.includes("/api/campaigns/open/tok"));
  assert.ok(html.includes("&lt;b&gt;there&lt;/b&gt;") && !html.includes("<b>there"));
  // A javascript: link never becomes a button.
  assert.ok(!campaignHtml({ ...look, buttonUrl: "javascript:alert(1)" }, o).includes("javascript:"));
  const text = campaignText(look, o);
  assert.ok(text.includes("Unsubscribe: https://app.example/unsubscribe?t=tok") && text.includes("1 Main St, Springfield"));
  assert.equal(personalise("Hi {name} from {business}", { email: "a@b.co", name: "Ann Lee" }, "Lake"), "Hi Ann from Lake");
});

test("campaign stats: open rate ignores rejected sends", () => {
  const s = campaignStats([
    { status: "DELIVERED", openedAt: new Date(), unsubscribedAt: null },
    { status: "DELIVERED", openedAt: null, unsubscribedAt: new Date() },
    { status: "FAILED", openedAt: null, unsubscribedAt: null },
  ]);
  assert.deepEqual(s, { sent: 2, opened: 1, rejected: 1, unsubscribed: 1, openRate: 50 });
});

test("expiry reminders: each of the three reminders goes once, at its own time", () => {
  const now = new Date("2027-03-01T12:00:00Z");
  const inDays = (d: number) => new Date(now.getTime() + d * 86400000);
  assert.deepEqual(dueReminderSlots({ expiresAt: inDays(20), now, days: [14, 7, 1], sent: "", legacySent: false }), []);
  assert.deepEqual(dueReminderSlots({ expiresAt: inDays(10), now, days: [14, 7, 1], sent: "", legacySent: false }), [1]);
  assert.deepEqual(dueReminderSlots({ expiresAt: inDays(5), now, days: [14, 7, 1], sent: "1", legacySent: false }), [2]);
  assert.deepEqual(dueReminderSlots({ expiresAt: inDays(0.5), now, days: [14, 7, null], sent: "1,2", legacySent: false }), []);
  assert.deepEqual(dueReminderSlots({ expiresAt: inDays(5), now, days: [14, null, null], sent: "", legacySent: true }), []);
  assert.deepEqual(dueReminderSlots({ expiresAt: inDays(-1), now, days: [14, 7, 1], sent: "", legacySent: false }), []);
});

// ---- Organising: QR matching, bulk share, CSV, homepage ----
import QRCode from "qrcode";
import jsQR from "jsqr";
import sharp from "sharp";
import { matchCode, parseMatchCode, planMatches } from "../src/lib/qr-match";
import { bulkShareEmail, galleryDetailsCsv, csvCell } from "../src/lib/gallery-share";
import { sortHome, homeShowList } from "../src/lib/gallery-home";
import { sharpenSigma, renditionFile } from "../src/lib/previews";

test("QR cards: a printed card photographed inside a larger photo is read back to its collection", async () => {
  const id = "cmabc123def456ghi789";
  const qr = await QRCode.toBuffer(matchCode(id), { width: 400, margin: 2, errorCorrectionLevel: "H" });
  // Put the card on a grey "photo" so the code is only part of the frame.
  const photo = await sharp({ create: { width: 1200, height: 800, channels: 3, background: { r: 120, g: 120, b: 120 } } })
    .composite([{ input: qr, left: 380, top: 200 }])
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  const found = jsQR(new Uint8ClampedArray(photo.data), photo.info.width, photo.info.height);
  assert.equal(parseMatchCode(found?.data), id);
  assert.equal(parseMatchCode("https://example.com"), null);
});

test("QR cards: photos follow the card before them, cards are left out", () => {
  const plan = planMatches(
    [
      { name: "001.jpg", card: null },
      { name: "002.jpg", card: "colA" },
      { name: "003.jpg", card: null },
      { name: "004.jpg", card: null },
      { name: "005.jpg", card: "colB" },
      { name: "006.jpg", card: null },
      { name: "007.jpg", card: "gone" },
      { name: "008.jpg", card: null },
    ],
    ["colA", "colB"]
  );
  assert.deepEqual(plan.groups, [
    { collectionId: "colA", files: ["003.jpg", "004.jpg"] },
    { collectionId: "colB", files: ["006.jpg"] },
  ]);
  assert.deepEqual(plan.unmatched, ["001.jpg", "008.jpg"]);
  assert.deepEqual(plan.cards, ["002.jpg", "005.jpg", "007.jpg"]);
  assert.deepEqual(plan.unknownCards, ["007.jpg"]);
});

test("bulk share email: each client gets their own link, password and PIN", () => {
  const m = bulkShareEmail({ galleryName: "Smith <Wedding>", link: "https://app.example/g/smith", clientName: "Ann Smith", business: "Lake Studio", password: "rose-1234", pin: "4821", coverUrl: "https://img.example/c.jpg", note: "See you soon", expiryLabel: "March 1, 2027" });
  assert.ok(m.text.startsWith("Hi Ann,"));
  assert.ok(m.text.includes("https://app.example/g/smith") && m.text.includes("Gallery password: rose-1234") && m.text.includes("Download PIN: 4821"));
  assert.ok(m.html.includes("Smith &lt;Wedding&gt;") && !m.html.includes("<Wedding>"));
  const plain = bulkShareEmail({ galleryName: "A", link: "https://x/g/a", clientName: "", business: "B", password: "", pin: "", coverUrl: "", note: "", expiryLabel: "" });
  assert.ok(!plain.text.includes("PIN") && !plain.html.includes("<img"));
});

test("gallery details CSV: quoted properly and safe to open in a spreadsheet", () => {
  assert.equal(csvCell('a "b", c'), '"a ""b"", c"');
  assert.equal(csvCell("=HYPERLINK(1)"), "'=HYPERLINK(1)");
  const csv = galleryDetailsCsv([{ name: "Smith, Jones", link: "https://x/g/s", status: "Published", eventDate: "2027-01-02", expires: "", password: "pw", pin: "1234", client: "Ann", clientEmail: "a@b.co", tags: "wedding", photos: 12 }]);
  const lines = csv.trim().split("\n");
  assert.equal(lines.length, 2);
  assert.ok(lines[0].startsWith("Collection,Link,Status"));
  assert.ok(lines[1].startsWith('"Smith, Jones",https://x/g/s,Published,2027-01-02,,pw,1234,Ann,a@b.co,wedding,12'));
});

test("homepage: sort orders and which details show", () => {
  const rows = [
    { name: "Beta", eventDate: new Date("2026-05-01"), createdAt: new Date("2026-06-01") },
    { name: "alpha", eventDate: new Date("2026-07-01"), createdAt: new Date("2026-01-01") },
    { name: "Gamma", eventDate: null, createdAt: new Date("2026-08-01") },
  ];
  assert.deepEqual(sortHome(rows, "name").map((r) => r.name), ["alpha", "Beta", "Gamma"]);
  assert.deepEqual(sortHome(rows, "newest").map((r) => r.name), ["Gamma", "Beta", "alpha"]);
  assert.deepEqual(sortHome(rows, "oldest").map((r) => r.name), ["alpha", "Beta", "Gamma"]);
  assert.deepEqual(sortHome(rows, "event").map((r) => r.name), ["alpha", "Beta", "Gamma"]);
  assert.ok(homeShowList("about,email,phone,website,social").includes("address"));
  assert.deepEqual(homeShowList("about"), ["about"]);
  assert.deepEqual(homeShowList(""), []);
});

test("preview sharpening: off keeps the old cache file, on gets its own", () => {
  assert.equal(sharpenSigma("standard"), 0);
  assert.ok(sharpenSigma("strong") > sharpenSigma("light"));
  assert.equal(renditionFile("p1", 1024, 85, "standard"), renditionFile("p1", 1024, 85));
  assert.notEqual(renditionFile("p1", 1024, 85, "light"), renditionFile("p1", 1024, 85));
});

test("mobile app: photo pick is capped at 200 and keeps the picked order", async () => {
  const { appPhotoSelection, APP_PHOTO_CAP, cleanAppLink, socialLink } = await import("../src/lib/mobile-app");
  const all = Array.from({ length: 260 }, (_, i) => ({ id: `p${i}` }));
  assert.equal(appPhotoSelection(all, "").length, APP_PHOTO_CAP);
  assert.deepEqual(appPhotoSelection(all, "p5,p2,gone,p5").map((p) => p.id), ["p5", "p2"]);
  assert.equal(appPhotoSelection(all, all.map((p) => p.id).join(",")).length, APP_PHOTO_CAP);
  assert.equal(cleanAppLink("yourstudio.com/book"), "https://yourstudio.com/book");
  assert.equal(cleanAppLink("javascript:alert(1)"), "");
  assert.equal(cleanAppLink("data:text/html,hi"), "");
  assert.equal(socialLink("instagram", "@studio.name"), "https://www.instagram.com/studio.name");
  assert.equal(socialLink("tiktok", "studio"), "https://www.tiktok.com/@studio");
  assert.equal(socialLink("facebook", "bad name!"), "");
});

test("api v1: names, rename sync and page size are cleaned", async () => {
  const { cleanName, renameKeepingExtension, pageLimit, ownerPhoto } = await import("../src/lib/api-v1");
  assert.equal(cleanName("  Smith \n  Wedding  "), "Smith Wedding");
  assert.equal(cleanName(42), "");
  assert.equal(renameKeepingExtension("IMG_0001.jpg", "smith-0042"), "smith-0042.jpg");
  assert.equal(renameKeepingExtension("IMG_0001.jpg", "smith-0042.tif"), "smith-0042.jpg");
  assert.equal(renameKeepingExtension("IMG_0001.jpg", "../../etc/passwd"), ".._.._etc_passwd.jpg".replace(/^\.+/, ""));
  assert.equal(renameKeepingExtension("IMG_0001.jpg", "   "), "");
  assert.equal(pageLimit(null), 200);
  assert.equal(pageLimit("9999"), 500);
  assert.equal(pageLimit("-3"), 200);
  const row = ownerPhoto({
    id: "p1", setId: "s1", filename: "a.jpg", mediaType: "IMAGE", width: 10, height: 5, fileSize: 2048, storageKb: 2, order: 0,
    isPrivate: false, starred: false, capturedAt: null, createdAt: new Date("2026-12-11T00:00:00Z"), replacedAt: null,
  });
  assert.equal(row.bytes, 2048);
  assert.equal(row.previewUrl, "/api/preview/p1?w=1024");
  assert.ok(!("url" in row), "the storage address is never returned");
});
