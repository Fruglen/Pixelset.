// Photo editor server helpers: input validation, credit maths, mask
// compositing, retouch blending and the delivery due-check. Pure functions
// only: no database, no network, no sharp.
// Run: node --import tsx --test tests/unit-editor-server.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  InputError,
  blendMasked,
  boxToRect,
  canSpendCredit,
  cleanName,
  creditLimit,
  creditMonth,
  creditsLeft,
  deliveryEmailText,
  deliveryPhotoIds,
  featherCurve,
  fitInside,
  invertMask,
  isEmail,
  maskCoverage,
  mediaUrlFor,
  mergeAnalysis,
  parseDataUrl,
  parseFlag,
  parseGroups,
  parseIdList,
  parseLabel,
  parseRating,
  parseStyleSamples,
  placeMask,
  sanitizeAiInfo,
  sanitizeStateUpdate,
  sanitizeStats,
  selectDueDeliveries,
} from "../src/lib/editor/server";
import { DEFAULT_SYNC_GROUPS } from "../src/lib/editor/recipe";
import { safeAssetUrl } from "../src/lib/editor/recipe";

// ---------------------------------------------------------------- validation

test("flag, rating and label accept only their allowed values", () => {
  assert.equal(parseFlag("PICK"), "PICK");
  assert.equal(parseFlag("pick"), undefined);
  assert.equal(parseRating(3), 3);
  assert.equal(parseRating("5"), 5);
  assert.equal(parseRating(4.6), 5);
  assert.equal(parseRating(6), undefined);
  assert.equal(parseRating(-1), undefined);
  assert.equal(parseRating("x"), undefined);
  assert.equal(parseLabel(""), "");
  assert.equal(parseLabel("purple"), "purple");
  assert.equal(parseLabel("orange"), undefined);
});

test("sanitizeStateUpdate keeps only sent keys and sanitizes the recipe", () => {
  const u = sanitizeStateUpdate({ photoId: "abc123", flag: "REJECT", rating: 2, recipe: { exposure: 99, contrast: 20, retouchUrl: "javascript:alert(1)" }, junk: 1 });
  assert.equal(u.photoId, "abc123");
  assert.equal(u.flag, "REJECT");
  assert.equal(u.rating, 2);
  assert.equal(u.label, undefined);
  assert.equal("inEdit" in u, false);
  assert.ok(u.recipe);
  assert.equal(u.recipe!.exposure, 5, "exposure is clamped to the recipe range");
  assert.equal(u.recipe!.contrast, 20);
  assert.equal(u.recipe!.retouchUrl, "", "unsafe urls are dropped");
  assert.equal(sanitizeStateUpdate({ photoId: "p1", recipe: null }).recipe, null);
  assert.equal(sanitizeStateUpdate({ photoId: "p1", styleId: "" }).styleId, null);
  assert.equal(sanitizeStateUpdate({ photoId: "p1", styleId: "builtin:warm-film" }).styleId, "builtin:warm-film");
  assert.ok(sanitizeStateUpdate({ photoId: "p1", editedAt: "2026-12-11T10:00:00Z" }).editedAt instanceof Date);
});

test("sanitizeStateUpdate rejects bad values with a clear error", () => {
  const bad: unknown[] = [
    null,
    { flag: "PICK" },
    { photoId: "../x" },
    { photoId: "p1", flag: "YES" },
    { photoId: "p1", rating: 9 },
    { photoId: "p1", label: "pink" },
    { photoId: "p1", inEdit: "yes" },
    { photoId: "p1", recipe: "x" },
    { photoId: "p1", analysis: [1, 2] },
    { photoId: "p1", analysis: { big: "x".repeat(70 * 1024) } },
    { photoId: "p1", styleId: "a b" },
    { photoId: "p1", editedAt: "not a date" },
  ];
  for (const b of bad) assert.throws(() => sanitizeStateUpdate(b), InputError, JSON.stringify(b)?.slice(0, 60));
});

test("parseIdList dedupes, validates and enforces the maximum", () => {
  assert.deepEqual(parseIdList(["a", "b", "a"], 10), ["a", "b"]);
  assert.throws(() => parseIdList("a", 10), InputError);
  assert.throws(() => parseIdList(["a", 5], 10), InputError);
  assert.throws(() => parseIdList(["a", "b", "c"], 2), /at most 2/);
});

test("mergeAnalysis keeps other keys (ai survives a stats update)", () => {
  const prev = { stats: { brightness: 0.2 }, ai: { verdict: "keep" } };
  assert.deepEqual(mergeAnalysis(prev, { stats: { brightness: 0.5 } }), { stats: { brightness: 0.5 }, ai: { verdict: "keep" } });
  assert.deepEqual(mergeAnalysis(prev, undefined), prev);
  assert.equal(mergeAnalysis(prev, null), null);
  assert.deepEqual(mergeAnalysis(null, { ai: 1 }), { ai: 1 });
});

test("sanitizeStats needs the core numbers and clamps the rest", () => {
  assert.equal(sanitizeStats({ brightness: 0.5 }), null);
  const s = sanitizeStats({ brightness: 2, contrast: 0.2, saturation: 0.3, warmth: -3, hist: [1], hash: "ZZ", meanRGB: [0.1, 0.2] })!;
  assert.ok(s);
  assert.equal(s.brightness, 1);
  assert.equal(s.warmth, -1);
  assert.equal(s.hist.length, 64);
  assert.equal(s.hash, "0000000000000000");
  assert.equal(s.meanRGB.length, 3);
  assert.equal(s.meanRGB[2], 1, "a missing channel falls back to brightness");
});

test("parseStyleSamples validates the list and each sample", () => {
  const stats = { brightness: 0.5, contrast: 0.2, saturation: 0.3, warmth: 0.1 };
  const out = parseStyleSamples([{ stats, weight: 99, recipe: { exposure: 1 } }, { stats }]);
  assert.equal(out.length, 2);
  assert.equal(out[0].weight, 10);
  assert.equal(out[0].recipe!.exposure, 1);
  assert.throws(() => parseStyleSamples([]), InputError);
  assert.throws(() => parseStyleSamples([{ stats: {} }]), InputError);
  assert.throws(() => parseStyleSamples(new Array(3).fill({ stats }), 2), InputError);
});

test("parseGroups keeps known groups and falls back to the defaults", () => {
  assert.deepEqual(parseGroups(["light", "masks", "nope", "light"]), ["light", "masks"]);
  assert.deepEqual(parseGroups(undefined), DEFAULT_SYNC_GROUPS);
  assert.deepEqual(parseGroups(["nope"]), DEFAULT_SYNC_GROUPS);
});

test("cleanName and isEmail", () => {
  assert.equal(cleanName("  Warm \n film  "), "Warm film");
  assert.equal(cleanName("x".repeat(100)).length, 60);
  assert.equal(cleanName(5), "");
  assert.ok(isEmail("client@example.com"));
  assert.ok(!isEmail("client@example"));
  assert.ok(!isEmail("a b@example.com"));
  assert.ok(!isEmail("<x@example.com>"));
});

test("parseDataUrl checks type and size", () => {
  const png = `data:image/png;base64,${Buffer.from("hello").toString("base64")}`;
  assert.equal(parseDataUrl(png, ["image/png"], 100).buffer.toString(), "hello");
  assert.throws(() => parseDataUrl(png, ["image/jpeg"], 100), InputError);
  assert.throws(() => parseDataUrl(png, ["image/png"], 3), (e: unknown) => e instanceof InputError && e.status === 413);
  assert.throws(() => parseDataUrl("data:text/html;base64,AAAA", ["image/png"], 100), InputError);
  assert.throws(() => parseDataUrl(undefined, ["image/png"], 100), InputError);
});

test("sanitizeAiInfo clamps boxes, accepts 0..1000 coordinates and fills defaults", () => {
  const info = sanitizeAiInfo({
    faces: [
      { x: 0.9, y: 0.1, w: 0.5, h: 0.2, eyesClosed: true, looking: false, expression: "blinking" },
      { x: 100, y: 200, w: 300, h: 100, eyesClosed: false, looking: true, expression: "smile" },
      { x: 0.2, y: 0.2, w: 0, h: 0.1 },
    ],
    subject: "bride",
    score: 140,
    verdict: "great",
  });
  assert.equal(info.faces.length, 2);
  assert.ok(Math.abs(info.faces[0].w - 0.1) < 1e-9, "box clamped inside the frame");
  assert.ok(Math.abs(info.faces[1].x - 0.1) < 1e-9 && Math.abs(info.faces[1].w - 0.3) < 1e-9);
  assert.equal(info.eyesClosed, true);
  assert.equal(info.score, 100);
  assert.equal(info.verdict, "maybe");
  assert.equal(info.subject, "bride");
  assert.equal(sanitizeAiInfo(null).faces.length, 0);
});

// ---------------------------------------------------------------- credits

test("credit month, limit and spending", () => {
  assert.equal(creditMonth(new Date("2026-12-31T23:59:59Z")), "2026-12");
  assert.equal(creditMonth(new Date("2027-01-01T00:00:00Z")), "2027-01");
  assert.equal(creditLimit(undefined), 500);
  assert.equal(creditLimit(""), 500);
  assert.equal(creditLimit("20"), 20);
  assert.equal(creditLimit("0"), 0);
  assert.equal(creditLimit("-4"), 500);
  assert.equal(creditLimit("abc"), 500);
  assert.equal(creditsLeft(10, 500), 490);
  assert.equal(creditsLeft(600, 500), 0);
  assert.ok(canSpendCredit(499, 500));
  assert.ok(!canSpendCredit(500, 500));
  assert.ok(!canSpendCredit(0, 0));
});

// ---------------------------------------------------------------- deliveries

test("selectDueDeliveries picks scheduled rows whose time has come", () => {
  const now = new Date("2026-12-11T12:00:00Z");
  const rows = [
    { id: "a", status: "scheduled", publishAt: new Date("2026-12-11T11:59:00Z") },
    { id: "b", status: "scheduled", publishAt: new Date("2026-12-11T12:00:00Z") },
    { id: "c", status: "scheduled", publishAt: new Date("2026-12-11T12:01:00Z") },
    { id: "d", status: "published", publishAt: new Date("2026-12-10T00:00:00Z") },
    { id: "e", status: "cancelled", publishAt: new Date("2026-12-10T00:00:00Z") },
    { id: "f", status: "scheduled", publishAt: new Date("nope") },
  ];
  assert.deepEqual(selectDueDeliveries(rows, now).map((r) => r.id), ["a", "b"]);
});

test("deliveryPhotoIds and the email text", () => {
  assert.deepEqual(deliveryPhotoIds(["p1", 3, "../x", "p2"]), ["p1", "p2"]);
  assert.deepEqual(deliveryPhotoIds({}), []);
  const mail = deliveryEmailText("Smith Wedding", "https://app.example/g/smith", "Enjoy!");
  assert.equal(mail.subject, "New photos are ready in your gallery Smith Wedding");
  assert.ok(mail.text.includes("https://app.example/g/smith"));
  assert.ok(mail.text.includes("Enjoy!"));
});

// ---------------------------------------------------------------- masks

test("boxToRect maps Gemini 0..1000 boxes to pixels", () => {
  assert.deepEqual(boxToRect([0, 0, 1000, 1000], 200, 100), { x: 0, y: 0, w: 200, h: 100 });
  assert.deepEqual(boxToRect([500, 250, 1000, 750], 200, 100), { x: 50, y: 50, w: 100, h: 50 });
  assert.deepEqual(boxToRect([1000, 750, 500, 250], 200, 100), { x: 50, y: 50, w: 100, h: 50 }, "swapped corners are fixed");
  assert.deepEqual(boxToRect([-50, -50, 2000, 2000], 10, 10), { x: 0, y: 0, w: 10, h: 10 });
  assert.equal(boxToRect([10, 10, 10, 10], 100, 100), null);
  assert.equal(boxToRect([1, 2, 3], 100, 100), null);
  assert.equal(boxToRect("x", 100, 100), null);
});

test("placeMask composites boxes with max and thresholds the probability map", () => {
  const W = 8, H = 6;
  const canvas = new Uint8Array(W * H);
  // 4x2 box at (2,1): left half strong, right half weak
  placeMask(canvas, W, H, { x: 2, y: 1, w: 4, h: 2 }, new Uint8Array([255, 200, 100, 0, 255, 200, 100, 0]));
  assert.equal(canvas[1 * W + 2], 255);
  assert.equal(canvas[1 * W + 3], 255);
  assert.equal(canvas[1 * W + 4], 0, "below the threshold stays unselected");
  assert.equal(canvas[0], 0);
  // an overlapping second mask never darkens what is selected
  placeMask(canvas, W, H, { x: 2, y: 1, w: 2, h: 1 }, new Uint8Array([0, 0]));
  assert.equal(canvas[1 * W + 2], 255);
  // a box hanging off the edge is clipped, not wrapped
  placeMask(canvas, W, H, { x: 7, y: 5, w: 2, h: 2 }, new Uint8Array([255, 255, 255, 255]));
  assert.equal(canvas[5 * W + 7], 255);
  assert.equal(canvas[0], 0);
  assert.ok(Math.abs(maskCoverage(canvas) - 5 / 48) < 1e-9);
  const inv = invertMask(canvas);
  assert.equal(inv[0], 255);
  assert.equal(inv[1 * W + 2], 0);
  assert.equal(maskCoverage(new Uint8Array(0)), 0);
});

test("featherCurve pushes the soft edge outward", () => {
  assert.deepEqual(Array.from(featherCurve(new Uint8Array([0, 64, 128, 200, 255]))), [0, 128, 255, 255, 255]);
});

test("blendMasked keeps pixels outside the mask byte-identical", () => {
  const orig = new Uint8Array([10, 20, 30, 40, 50, 60, 70, 80, 90]);
  const gen = new Uint8Array([200, 200, 200, 100, 100, 100, 0, 0, 0]);
  const out = blendMasked(orig, gen, new Uint8Array([0, 255, 128]), 3);
  assert.deepEqual(Array.from(out.slice(0, 3)), [10, 20, 30], "mask 0: original");
  assert.deepEqual(Array.from(out.slice(3, 6)), [100, 100, 100], "mask 255: generated");
  assert.deepEqual(Array.from(out.slice(6, 9)), [35, 40, 45], "mask 128: about half way");
  assert.throws(() => blendMasked(orig, gen, new Uint8Array(2), 3));
});

test("fitInside never enlarges and keeps the aspect", () => {
  assert.deepEqual(fitInside(4000, 3000, 2048), { width: 2048, height: 1536 });
  assert.deepEqual(fitInside(1000, 3000, 2048), { width: 683, height: 2048 });
  assert.deepEqual(fitInside(800, 600, 2048), { width: 800, height: 600 });
});

test("stored editor files get a same-origin URL the recipe accepts", () => {
  const u = mediaUrlFor("/uploads/col1/editor-masks/p1-sky-1.png");
  assert.equal(u, "/media/uploads/col1/editor-masks/p1-sky-1.png");
  assert.equal(mediaUrlFor("/media/uploads/a.png"), "/media/uploads/a.png");
  assert.equal(safeAssetUrl(u), u, "recipe.ts safeAssetUrl keeps it");
});

test("segmentationCanvas composites fake model masks with sharp (subject and background)", async () => {
  const { segmentationCanvas, maskPng } = await import("../src/lib/editor/server");
  const sharp = (await import("sharp")).default;
  // A 10x10 probability mask: white everywhere (the whole box is subject).
  const white = await sharp({ create: { width: 10, height: 10, channels: 3, background: "#ffffff" } }).png().toBuffer();
  const fake = async () => [
    { box_2d: [0, 0, 500, 500], mask: `data:image/png;base64,${white.toString("base64")}` }, // top-left quarter
    { box_2d: [10, 10, 20, 20], mask: "not base64 !!" }, // ignored
  ];
  const W = 40, H = 20;
  const subject = await segmentationCanvas(Buffer.alloc(0), "subject", W, H, fake);
  assert.ok(subject);
  assert.equal(subject![0], 255);
  assert.equal(subject![9 * W + 19], 255);
  assert.equal(subject![10 * W + 20], 0);
  assert.ok(Math.abs(maskCoverage(subject!) - 0.25) < 1e-9);
  const bg = await segmentationCanvas(Buffer.alloc(0), "background", W, H, fake);
  assert.equal(bg![0], 0);
  assert.equal(bg![19 * W + 39], 255);
  assert.equal(await segmentationCanvas(Buffer.alloc(0), "sky", W, H, async () => []), null, "nothing found");
  const png = await maskPng(subject!, W, H);
  const meta = await sharp(png).metadata();
  assert.equal(meta.width, W);
  assert.equal(meta.height, H);
  assert.equal(meta.format, "png");
  assert.equal(meta.channels, 1, "a single grey channel");
});
