// Photo editor "vision" helpers: straighten, smart crop, sky mask, heal, erase.
// Pure image maths on synthetic pictures. No database, no network.
// Run: node --import tsx --test tests/unit-editor-vision.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { makeImage, type RGBAImage, type FloatMap } from "../src/lib/editor/types";
import { autoStraighten } from "../src/lib/editor/straighten";
import { suggestCrop } from "../src/lib/editor/autocrop";
import { skyMask } from "../src/lib/editor/sky";
import { applyHeal, findHealSource, removeObject, type HealSpot } from "../src/lib/editor/heal";

// Seeded random numbers so every run sees the same pictures.
function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function setPx(img: RGBAImage, x: number, y: number, r: number, g: number, b: number) {
  const o = (y * img.width + x) * 4;
  img.data[o] = r; img.data[o + 1] = g; img.data[o + 2] = b; img.data[o + 3] = 255;
}

/**
 * Dark sky over light ground with an anti-aliased horizon through the middle.
 * `tiltDeg` > 0 means the horizon drops going right (y grows downward):
 * it runs from (0, h/2) to (w, h/2 + w * tan(tilt)).
 */
function horizon(w: number, h: number, tiltDeg: number, seed = 1): RGBAImage {
  const img = makeImage(w, h);
  const rand = rng(seed);
  const t = Math.tan((tiltDeg * Math.PI) / 180);
  const c = Math.cos((tiltDeg * Math.PI) / 180);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      // Signed distance below the line, then pixel coverage for smooth edges.
      const d = (y + 0.5 - (h / 2 + (x + 0.5) * t)) * c;
      const cov = Math.min(1, Math.max(0, d + 0.5));
      const v = 50 + 150 * cov + (rand() - 0.5) * 6;
      setPx(img, x, y, v, v, v);
    }
  }
  return img;
}

/** Linear colour gradient image. */
function gradient(w: number, h: number): RGBAImage {
  const img = makeImage(w, h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      setPx(img, x, y, 40 + (160 * x) / w, 60 + (120 * y) / h, 200 - (100 * x) / w);
    }
  }
  return img;
}

const px = (img: RGBAImage, x: number, y: number) => {
  const o = (y * img.width + x) * 4;
  return [img.data[o], img.data[o + 1], img.data[o + 2]];
};
const maxDiff = (a: number[], b: number[]) => Math.max(...a.map((v, i) => Math.abs(v - b[i])));

// ---------------------------------------------------------------- straighten

test("straighten: a horizon dropping 3 degrees to the right asks for -3 (counter-clockwise)", () => {
  const res = autoStraighten(horizon(800, 500, 3));
  assert.ok(Math.abs(res.angle - -3) <= 0.5, `angle ${res.angle}`);
  assert.ok(res.confidence >= 0.4, `confidence ${res.confidence}`);
});

test("straighten: a horizon rising 5 degrees to the right asks for +5 (clockwise)", () => {
  const res = autoStraighten(horizon(800, 500, -5));
  assert.ok(Math.abs(res.angle - 5) <= 0.5, `angle ${res.angle}`);
  assert.ok(res.confidence >= 0.4, `confidence ${res.confidence}`);
});

test("straighten: a level horizon stays at 0, and a large image is handled via the small copy", () => {
  const res = autoStraighten(horizon(1600, 1000, 0));
  assert.ok(Math.abs(res.angle) <= 0.3, `angle ${res.angle}`);
  assert.ok(res.confidence >= 0.4);
});

test("straighten: a tilted vertical edge (a wall) votes the same way as a horizon", () => {
  // Left half dark, right half light, divider tilted as if the whole scene
  // were rotated 4 degrees clockwise: going down, the line moves left.
  const w = 600, h = 600;
  const img = makeImage(w, h);
  const a = (4 * Math.PI) / 180;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const lineX = w / 2 - (y + 0.5 - h / 2) * Math.tan(a);
      const cov = Math.min(1, Math.max(0, (x + 0.5 - lineX) * Math.cos(a) + 0.5));
      const v = 40 + 170 * cov;
      setPx(img, x, y, v, v, v);
    }
  }
  const res = autoStraighten(img);
  assert.ok(Math.abs(res.angle - -4) <= 0.5, `angle ${res.angle}`);
});

test("straighten: flat noise has no dominant line, so angle 0 and low confidence", () => {
  const img = makeImage(640, 480);
  const rand = rng(7);
  for (let i = 0; i < 640 * 480; i++) {
    const v = 128 + (rand() - 0.5) * 60;
    img.data[i * 4] = v; img.data[i * 4 + 1] = v; img.data[i * 4 + 2] = v; img.data[i * 4 + 3] = 255;
  }
  const res = autoStraighten(img);
  assert.ok(res.confidence < 0.2, `confidence ${res.confidence}`);
  assert.equal(res.angle, 0);
  const flat = autoStraighten(makeImage(300, 200));
  assert.equal(flat.angle, 0);
  assert.equal(flat.confidence, 0);
});

// ---------------------------------------------------------------- smart crop

function objectScene(): RGBAImage {
  // 300x200 dull background with gentle noise and a bright object on the right third.
  const img = makeImage(300, 200);
  const rand = rng(3);
  for (let y = 0; y < 200; y++) {
    for (let x = 0; x < 300; x++) {
      const v = 70 + (rand() - 0.5) * 8;
      setPx(img, x, y, v, v + 5, v + 10);
    }
  }
  for (let y = 80; y < 120; y++) for (let x = 190; x < 230; x++) setPx(img, x, y, 250, 220, 40);
  return img;
}

test("crop: a square crop keeps the bright object and is exactly square in pixels", () => {
  const img = objectScene();
  const c = suggestCrop(img, { aspect: 1 });
  const x0 = c.x * 300, y0 = c.y * 200, x1 = (c.x + c.w) * 300, y1 = (c.y + c.h) * 200;
  assert.ok(Math.abs(c.w * 300 - c.h * 200) <= 2, `w ${c.w * 300} h ${c.h * 200}`);
  assert.ok(x0 <= 190 && x1 >= 230 && y0 <= 80 && y1 >= 120, `crop ${JSON.stringify(c)}`);
  assert.ok(c.x >= 0 && c.y >= 0 && c.x + c.w <= 1 + 1e-9 && c.y + c.h <= 1 + 1e-9);
});

test("crop: null aspect keeps the image's own ratio", () => {
  const img = objectScene();
  const c = suggestCrop(img, { aspect: null });
  assert.ok(Math.abs((c.w * 300) / (c.h * 200) - 1.5) < 0.02, JSON.stringify(c));
});

test("crop: never slices through a face box", () => {
  const img = objectScene();
  // A face on the left that cannot share a square crop with the object.
  const face = { x: 0.05, y: 0.3, w: 0.2, h: 0.3 };
  for (const aspect of [1, 0.8, 4 / 5, 16 / 9, 9 / 16]) {
    const c = suggestCrop(img, { aspect, faces: [face] });
    const ix = Math.max(0, Math.min(c.x + c.w, face.x + face.w) - Math.max(c.x, face.x));
    const iy = Math.max(0, Math.min(c.y + c.h, face.y + face.h) - Math.max(c.y, face.y));
    const inter = ix * iy, area = face.w * face.h;
    assert.ok(inter < 1e-9 || inter > area - 1e-9, `aspect ${aspect} cut the face: ${JSON.stringify(c)}`);
    assert.ok(Math.abs((c.w * 300) / (c.h * 200) - aspect) * c.h * 200 <= 2, `aspect ${aspect}: ${JSON.stringify(c)}`);
  }
  // With a square crop the face (strong weight) wins and is kept whole.
  const c = suggestCrop(img, { aspect: 1, faces: [face] });
  assert.ok(c.x <= face.x + 1e-9 && c.x + c.w >= face.x + face.w - 1e-9, JSON.stringify(c));
});

// ---------------------------------------------------------------- sky

test("sky: blue sky over textured green ground is found, ground is not", () => {
  const w = 600, h = 400;
  const img = makeImage(w, h);
  const rand = rng(11);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (y < h * 0.5) {
        // Sky: blue getting lighter towards the horizon, tiny noise.
        const t = y / (h * 0.5);
        setPx(img, x, y, 70 + 60 * t + rand() * 3, 130 + 50 * t + rand() * 3, 230 + rand() * 3);
      } else {
        const n = (rand() - 0.5) * 90;
        setPx(img, x, y, 50 + n * 0.5, 120 + n, 40 + n * 0.4);
      }
    }
  }
  const m = skyMask(img);
  assert.equal(m.width, w);
  assert.equal(m.height, h);
  const mean = (yA: number, yB: number) => {
    let s = 0, c = 0;
    for (let y = yA; y < yB; y++) for (let x = 0; x < w; x++) { s += m.data[y * w + x]; c++; }
    return s / c;
  };
  assert.ok(mean(0, Math.floor(h * 0.4)) > 0.8, `top ${mean(0, h * 0.4)}`);
  assert.ok(mean(Math.ceil(h * 0.6), h) < 0.1, `bottom ${mean(h * 0.6, h)}`);
});

test("sky: a blue square that does not touch the top is not sky", () => {
  const w = 400, h = 300;
  const img = makeImage(w, h);
  const rand = rng(5);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const n = (rand() - 0.5) * 80;
      setPx(img, x, y, 110 + n, 90 + n * 0.8, 60 + n * 0.5); // textured brown
    }
  }
  for (let y = 100; y < 200; y++) for (let x = 150; x < 250; x++) setPx(img, x, y, 90, 150, 235);
  const m = skyMask(img);
  let s = 0;
  for (let i = 0; i < m.data.length; i++) s += m.data[i];
  assert.ok(s / m.data.length < 0.01, `mean ${s / m.data.length}`);
});

// ---------------------------------------------------------------- heal

test("heal: a black dust spot on a smooth gradient disappears; far pixels are untouched", () => {
  const W = 200, H = 150;
  const clean = gradient(W, H);
  const dirty: RGBAImage = { width: W, height: H, data: new Uint8ClampedArray(clean.data) };
  const cx = 100, cy = 75;
  for (let y = cy - 4; y <= cy + 4; y++) {
    for (let x = cx - 4; x <= cx + 4; x++) {
      if ((x - cx) ** 2 + (y - cy) ** 2 <= 16) setPx(dirty, x, y, 0, 0, 0);
    }
  }
  const spot: HealSpot = { x: cx / W, y: cy / H, r: 7 / W };
  const before = new Uint8ClampedArray(dirty.data);
  const out = applyHeal(dirty, [spot]);
  assert.deepEqual(dirty.data, before, "input must not change");
  assert.notEqual(out.data, dirty.data);
  let worst = 0;
  for (let y = cy - 4; y <= cy + 4; y++) {
    for (let x = cx - 4; x <= cx + 4; x++) {
      if ((x - cx) ** 2 + (y - cy) ** 2 <= 16) worst = Math.max(worst, maxDiff(px(out, x, y), px(clean, x, y)));
    }
  }
  assert.ok(worst < 12, `worst error ${worst}`);
  // Everything outside the spot radius is byte-for-byte the same.
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      if ((x - cx) ** 2 + (y - cy) ** 2 < 8 * 8) continue;
      const o = (y * W + x) * 4;
      for (let k = 0; k < 4; k++) assert.equal(out.data[o + k], dirty.data[o + k]);
    }
  }
});

test("heal: a chosen source is used as given", () => {
  const W = 200, H = 150;
  const img = gradient(W, H);
  for (let y = 70; y <= 80; y++) for (let x = 95; x <= 105; x++) setPx(img, x, y, 255, 0, 0);
  const out = applyHeal(img, [{ x: 100 / W, y: 75 / H, r: 9 / W, sx: 100 / W, sy: 40 / H }]);
  assert.ok(maxDiff(px(out, 100, 75), px(gradient(W, H), 100, 75)) < 12);
});

test("heal: the auto source is at least 2r away and inside the image", () => {
  const W = 200, H = 150;
  const img = gradient(W, H);
  for (const [x, y] of [[100, 75], [10, 10], [190, 140], [100, 5]]) {
    const spot: HealSpot = { x: x / W, y: y / H, r: 6 / W };
    const s = findHealSource(img, spot);
    assert.ok(s.sx >= 0 && s.sx <= 1 && s.sy >= 0 && s.sy <= 1, JSON.stringify(s));
    const d = Math.hypot((s.sx - spot.x) * W, (s.sy - spot.y) * H);
    assert.ok(d >= 2 * 6 - 1e-6, `distance ${d}`);
  }
});

test("erase: a masked red square on a gradient is filled back to the gradient", () => {
  const W = 200, H = 150;
  const clean = gradient(W, H);
  const img: RGBAImage = { width: W, height: H, data: new Uint8ClampedArray(clean.data) };
  for (let y = 60; y < 80; y++) for (let x = 90; x < 110; x++) setPx(img, x, y, 255, 0, 0);
  const mask: FloatMap = { width: W, height: H, data: new Float32Array(W * H) };
  for (let y = 58; y < 82; y++) for (let x = 88; x < 112; x++) mask.data[y * W + x] = 1;
  const out = removeObject(img, mask);
  let worst = 0;
  for (let y = 60; y < 80; y++) for (let x = 90; x < 110; x++) worst = Math.max(worst, maxDiff(px(out, x, y), px(clean, x, y)));
  assert.ok(worst < 12, `worst error ${worst}`);
  // Unmasked pixels are unchanged.
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      if (mask.data[y * W + x] > 0.5) continue;
      const o = (y * W + x) * 4;
      for (let k = 0; k < 4; k++) assert.equal(out.data[o + k], img.data[o + k]);
    }
  }
});

test("erase: a larger hole uses the coarse level and still lands near the gradient", () => {
  const W = 400, H = 300;
  const clean = gradient(W, H);
  const img: RGBAImage = { width: W, height: H, data: new Uint8ClampedArray(clean.data) };
  const mask: FloatMap = { width: W, height: H, data: new Float32Array(W * H) };
  for (let y = 100; y < 220; y++) for (let x = 120; x < 260; x++) { setPx(img, x, y, 255, 0, 0); mask.data[y * W + x] = 1; }
  const out = removeObject(img, mask);
  let worst = 0;
  for (let y = 100; y < 220; y++) for (let x = 120; x < 260; x++) worst = Math.max(worst, maxDiff(px(out, x, y), px(clean, x, y)));
  assert.ok(worst < 20, `worst error ${worst}`);
});

test("erase: grain around the hole is carried into the fill", () => {
  const W = 160, H = 120;
  const img = makeImage(W, H);
  const rand = rng(9);
  for (let i = 0; i < W * H; i++) {
    const v = 128 + (rand() - 0.5) * 40;
    img.data[i * 4] = v; img.data[i * 4 + 1] = v; img.data[i * 4 + 2] = v; img.data[i * 4 + 3] = 255;
  }
  const mask: FloatMap = { width: W, height: H, data: new Float32Array(W * H) };
  for (let y = 40; y < 80; y++) for (let x = 60; x < 100; x++) mask.data[y * W + x] = 1;
  const out = removeObject(img, mask);
  let s = 0, s2 = 0, c = 0;
  for (let y = 45; y < 75; y++) for (let x = 65; x < 95; x++) { const v = out.data[(y * W + x) * 4]; s += v; s2 += v * v; c++; }
  const mean = s / c, sd = Math.sqrt(s2 / c - mean * mean);
  assert.ok(Math.abs(mean - 128) < 8, `mean ${mean}`);
  assert.ok(sd > 4, `fill looks plastic: sd ${sd}`);
});

// ---------------------------------------------------------------- speed

test("speed: each operation on a ~1600 px image stays well under 300 ms", () => {
  const W = 1600, H = 1067;
  const img = horizon(W, H, 2, 21);
  // Paint a blue sky band on top so the sky mask has real work to do.
  for (let y = 0; y < 300; y++) for (let x = 0; x < W; x++) setPx(img, x, y, 100, 160, 235);
  const mask: FloatMap = { width: W, height: H, data: new Float32Array(W * H) };
  for (let y = 600; y < 680; y++) for (let x = 700; x < 790; x++) mask.data[y * W + x] = 1;
  const spots: HealSpot[] = [0.2, 0.4, 0.6, 0.8].map((x) => ({ x, y: 0.7, r: 0.01 }));
  const timings: Record<string, number> = {};
  const time = (name: string, fn: () => unknown) => {
    fn(); // warm up the JIT
    const t = performance.now();
    fn();
    timings[name] = Math.round(performance.now() - t);
  };
  time("autoStraighten", () => autoStraighten(img));
  time("suggestCrop", () => suggestCrop(img, { aspect: 4 / 5, faces: [{ x: 0.4, y: 0.4, w: 0.1, h: 0.15 }] }));
  time("skyMask", () => skyMask(img));
  time("applyHeal x4", () => applyHeal(img, spots));
  time("removeObject 90x80", () => removeObject(img, mask));
  console.log("editor vision timings (ms, 1600x1067):", JSON.stringify(timings));
  for (const [name, ms] of Object.entries(timings)) assert.ok(ms < 300, `${name} took ${ms} ms`);
});
