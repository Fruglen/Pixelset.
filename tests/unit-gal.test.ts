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
