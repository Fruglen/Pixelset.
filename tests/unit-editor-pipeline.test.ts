import { test } from "node:test";
import assert from "node:assert/strict";
import { renderRecipe, curveLut, toneLut, makeInverseMap, makeForwardMap, outputSize } from "../src/lib/editor/pipeline";
import { neutralRecipe, sanitizeRecipe } from "../src/lib/editor/recipe";
import { BUILTIN_STYLES, adaptToStyle, measure, trainStyle, refineStyle, lerpRecipe, targetFromStats } from "../src/lib/editor/style";
import { syncRecipe } from "../src/lib/editor/sync";
import { computeStats } from "../src/lib/editor/analysis";
import type { RGBAImage } from "../src/lib/editor/types";

function scene(w = 96, h = 64, gain = 1, warm = 0): RGBAImage {
  const d = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const o = (y * w + x) * 4;
      const base = (40 + (x / w) * 150 + (y < h / 2 ? 30 : 0)) * gain;
      d[o] = base + warm;
      d[o + 1] = base * 0.95 + ((x * 7 + y * 3) % 20);
      d[o + 2] = base * 0.85 - warm;
      d[o + 3] = 255;
    }
  return { width: w, height: h, data: d };
}
const mean = (img: RGBAImage) => measure(img).brightness;

test("neutral recipe leaves the picture (almost) unchanged", () => {
  const img = scene();
  const out = renderRecipe(img, neutralRecipe());
  let maxDiff = 0;
  for (let i = 0; i < img.data.length; i++) maxDiff = Math.max(maxDiff, Math.abs(img.data[i] - out.data[i]));
  assert.ok(maxDiff <= 2, `max diff ${maxDiff}`);
});

test("exposure, temperature and B&W move the picture the right way", () => {
  const img = scene();
  const r = neutralRecipe();
  r.exposure = 1;
  assert.ok(mean(renderRecipe(img, r)) > mean(img) + 0.05);
  const w = neutralRecipe();
  w.temp = 60;
  assert.ok(measure(renderRecipe(img, w)).warmth > measure(img).warmth + 0.05);
  const b = neutralRecipe();
  b.bw = true;
  assert.ok(measure(renderRecipe(img, b)).saturation < 0.02);
});

test("highlights recover values pushed past white", () => {
  const img = scene(96, 64, 1.4);
  const r = neutralRecipe();
  r.exposure = 0.8;
  const blown = renderRecipe(img, r);
  r.highlights = -100;
  const kept = renderRecipe(img, r);
  assert.ok(measure(kept).p99 < measure(blown).p99);
});

test("curves are monotone and pass through their points", () => {
  const lut = curveLut([[0, 0], [64, 40], [192, 220], [255, 255]]);
  for (let i = 1; i < 256; i++) assert.ok(lut[i] >= lut[i - 1] - 1e-6);
  assert.ok(Math.abs(lut[64] * 255 - 40) < 1.5);
  const t = toneLut(neutralRecipe());
  assert.ok(Math.abs(t[768] - 0.75) < 0.01);
});

test("geometry: crop and rotate sizes, inverse map round trip", () => {
  const r = neutralRecipe();
  r.geo.rotate90 = 1;
  r.geo.crop = { x: 0.1, y: 0.2, w: 0.5, h: 0.5 };
  assert.deepEqual(outputSize(100, 60, r), { width: 30, height: 50 });
  const out = renderRecipe(scene(100, 60), r);
  assert.equal(out.width, 30);
  assert.equal(out.height, 50);
  const s = neutralRecipe();
  s.geo.straighten = 7;
  s.geo.flipH = true;
  const inv = makeInverseMap(200, 100, s);
  const fwd = makeForwardMap(200, 100, s);
  const [sx, sy] = inv(80, 40);
  const [ox, oy] = fwd(sx, sy);
  assert.ok(Math.abs(ox - 80) < 0.01 && Math.abs(oy - 40) < 0.01);
});

test("masks, heal, vignette and grain render without errors and stay local", () => {
  const img = scene();
  const r = sanitizeRecipe({
    ...neutralRecipe(),
    masks: [{ id: "m1", name: "Left", kind: "linear", invert: false, opacity: 100, hidden: false, linear: { x1: 0, y1: 0.5, x2: 0.3, y2: 0.5 }, adjust: { exposure: -2, contrast: 0, highlights: 0, shadows: 0, temp: 0, tint: 0, saturation: 0, clarity: 0, dehaze: 0, sharpness: 0 } }],
    heal: [{ x: 0.5, y: 0.5, r: 0.03 }],
    vignette: { amount: -40, midpoint: 50, feather: 50, roundness: 0 },
    grain: { amount: 30, size: 30 },
    sharpen: { amount: 60, radius: 1, masking: 20 },
    noise: { luminance: 30, color: 30 },
  });
  const out = renderRecipe(img, r);
  assert.equal(out.width, img.width);
  // left edge darkened by the mask more than the right edge
  const col = (im: RGBAImage, x: number) => { let s = 0; for (let y = 0; y < im.height; y++) s += im.data[(y * im.width + x) * 4]; return s / im.height; };
  assert.ok(col(out, 2) / col(img, 2) < col(out, 93) / col(img, 93));
});

test("adaptToStyle brings dark and bright photos to the same look", () => {
  const style = BUILTIN_STYLES.find((s) => s.id === "builtin:natural")!;
  const dark = scene(96, 64, 0.45), bright = scene(96, 64, 1.25, 10);
  const a = renderRecipe(dark, adaptToStyle(dark, style));
  const b = renderRecipe(bright, adaptToStyle(bright, style));
  const ma = measure(a), mb = measure(b);
  assert.ok(Math.abs(ma.brightness - style.target.brightness) < 0.06, `dark -> ${ma.brightness}`);
  assert.ok(Math.abs(mb.brightness - style.target.brightness) < 0.06, `bright -> ${mb.brightness}`);
  assert.ok(Math.abs(ma.warmth - mb.warmth) < Math.abs(measure(dark).warmth - measure(bright).warmth) + 0.02);
  // strength 0 = no edit
  const z = adaptToStyle(dark, style, 0);
  assert.equal(z.exposure, 0);
});

test("every built-in style is a valid recipe and has a description", () => {
  assert.ok(BUILTIN_STYLES.length >= 6);
  for (const s of BUILTIN_STYLES) {
    assert.deepEqual(sanitizeRecipe(s.look), s.look);
    assert.ok(s.description && s.name);
  }
});

test("trainStyle learns from finished photos and refineStyle moves toward new edits", () => {
  const warmBright = computeStats(scene(96, 64, 1.2, 25));
  const style = trainStyle("Mine", "gallery", [{ stats: warmBright }, { stats: warmBright }]);
  assert.equal(style.samples, 2);
  assert.ok(style.target.warmth > 0.05);
  const r = neutralRecipe();
  r.temp = -80;
  r.clarity = 30;
  const refined = refineStyle(style, { stats: warmBright, recipe: r }, 3);
  assert.ok(refined.target.warmth < style.target.warmth);
  assert.ok(refined.look.clarity > 0);
  assert.equal(refined.samples, 3);
  const half = lerpRecipe(neutralRecipe(), r, 0.5);
  assert.equal(half.temp, -40);
  assert.ok(targetFromStats(warmBright).brightness > 0);
});

test("syncRecipe exact copies groups; adapt corrects exposure per photo", () => {
  const src = neutralRecipe();
  src.exposure = 0.7;
  src.clarity = 20;
  src.geo.rotate90 = 1;
  const exact = syncRecipe(src, null, null, ["light", "presence"], "exact");
  assert.equal(exact.exposure, 0.7);
  assert.equal(exact.clarity, 20);
  assert.equal(exact.geo.rotate90, 0);
  const srcPhoto = scene(96, 64, 0.8);
  const darker = scene(96, 64, 0.45);
  const adapted = syncRecipe(src, computeStats(srcPhoto), darker, ["light", "color"], "adapt");
  assert.ok(adapted.exposure > 0.7, `adapted exposure ${adapted.exposure}`);
});
