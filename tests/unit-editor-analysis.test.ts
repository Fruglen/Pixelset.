// Photo Editor culling analysis checks. Pure TypeScript, no database, no sharp.
// Run: node --import tsx --test tests/unit-editor-analysis.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  computeStats,
  downscale,
  hashDistance,
  exposureIssues,
  exposureRecoverable,
  blurFlag,
  cull,
  similarTo,
  type ImageStats,
  type CullInput,
} from "../src/lib/editor/analysis";
import type { RGBAImage } from "../src/lib/editor/types";

// --- synthetic pictures -----------------------------------------------------

/** Small seeded random number generator so every run is identical. */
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

/**
 * A "scene": large soft shapes (so the fingerprint has structure) plus a
 * crisp checkerboard texture (so there are sharp edges) plus a little noise.
 */
function scene(w: number, h: number, seed: number, opts: { level?: number; amp?: number; tex?: number; noise?: number } = {}): RGBAImage {
  const { level = 128, amp = 60, tex = 40, noise = 4 } = opts;
  const r = rng(seed);
  const waves = Array.from({ length: 4 }, () => ({
    fx: (1 + Math.floor(r() * 3)) * Math.PI * 2 / w * (0.5 + r()),
    fy: (1 + Math.floor(r() * 3)) * Math.PI * 2 / h * (0.5 + r()),
    ph: r() * Math.PI * 2,
  }));
  const sq = Math.max(4, Math.round(w / 75));
  const data = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let v = 0;
      for (const wv of waves) v += Math.sin(x * wv.fx + y * wv.fy + wv.ph);
      const checker = ((Math.floor(x / sq) + Math.floor(y / sq)) & 1) ? 1 : -1;
      const base = level + (amp * v) / 4 + tex * checker + (r() - 0.5) * 2 * noise;
      const p = (y * w + x) * 4;
      data[p] = base + 6;
      data[p + 1] = base;
      data[p + 2] = base - 6;
      data[p + 3] = 255;
    }
  }
  return { width: w, height: h, data };
}

function solid(w: number, h: number, rgb: [number, number, number]): RGBAImage {
  const data = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < w * h; i++) {
    data[i * 4] = rgb[0];
    data[i * 4 + 1] = rgb[1];
    data[i * 4 + 2] = rgb[2];
    data[i * 4 + 3] = 255;
  }
  return { width: w, height: h, data };
}

/** Box blur with radius r (separable running sums). */
function boxBlur(img: RGBAImage, rad: number): RGBAImage {
  const { width: w, height: h } = img;
  const pass = (src: Uint8ClampedArray, horizontal: boolean) => {
    const out = new Uint8ClampedArray(src.length);
    const lines = horizontal ? h : w;
    const len = horizontal ? w : h;
    for (let l = 0; l < lines; l++) {
      for (let c = 0; c < 4; c++) {
        const at = (i: number) => {
          const k = Math.min(len - 1, Math.max(0, i));
          return (horizontal ? (l * w + k) : (k * w + l)) * 4 + c;
        };
        let sum = 0;
        for (let i = -rad; i <= rad; i++) sum += src[at(i)];
        for (let i = 0; i < len; i++) {
          out[at(i)] = sum / (2 * rad + 1);
          sum += src[at(i + rad + 1)] - src[at(i - rad)];
        }
      }
    }
    return out;
  };
  return { width: w, height: h, data: pass(pass(img.data, true), false) };
}

/** Same picture with a little extra random noise. */
function withNoise(img: RGBAImage, amount: number, seed: number): RGBAImage {
  const r = rng(seed);
  const data = new Uint8ClampedArray(img.data);
  for (let i = 0; i < data.length; i += 4) {
    for (let c = 0; c < 3; c++) data[i + c] = data[i + c] + (r() - 0.5) * 2 * amount;
  }
  return { width: img.width, height: img.height, data };
}

function meanColour(img: RGBAImage): [number, number, number] {
  const s = [0, 0, 0];
  for (let i = 0; i < img.data.length; i += 4) for (let c = 0; c < 3; c++) s[c] += img.data[i + c];
  const n = img.width * img.height;
  return [s[0] / n, s[1] / n, s[2] / n];
}

// Shared pictures (built once to keep the file fast).
const sharpImg = scene(640, 480, 1);
const blurImg = boxBlur(sharpImg, 4);
const sharpStats = computeStats(sharpImg);
const blurStats = computeStats(blurImg);

// --- tests ------------------------------------------------------------------

test("stats: shape of the result is complete and in range", () => {
  const s = sharpStats;
  assert.equal(s.width, 640);
  assert.equal(s.height, 480);
  assert.match(s.hash, /^[0-9a-f]{16}$/);
  assert.equal(s.hist.length, 64);
  assert.ok(Math.abs(s.hist.reduce((a, b) => a + b, 0) - 1) < 1e-9);
  for (const k of ["brightness", "contrast", "saturation", "p01", "p50", "p99", "clipHigh", "clipLow"] as const) {
    assert.ok(s[k] >= 0 && s[k] <= 1, `${k}=${s[k]}`);
  }
  assert.ok(s.p01 <= s.p50 && s.p50 <= s.p99);
  assert.ok(s.warmth > 0, "the scene is slightly warm (more red than blue)");
  assert.ok(s.meanRGB[0] > s.meanRGB[2]);
  assert.ok(s.sharpness > 0 && s.subjectSharpness >= s.sharpness * 0.99);
  assert.ok(s.noise >= 0);
});

test("sharpness: a blurred copy scores lower and is flagged as blurry", () => {
  assert.ok(blurStats.sharpness < sharpStats.sharpness * 0.6, `${blurStats.sharpness} vs ${sharpStats.sharpness}`);
  assert.ok(blurStats.subjectSharpness < sharpStats.subjectSharpness * 0.6);
  assert.ok(blurStats.centerSharpness < sharpStats.centerSharpness);
  const setMedian = sharpStats.subjectSharpness;
  assert.equal(blurFlag(blurStats, setMedian), true);
  assert.equal(blurFlag(sharpStats, setMedian), false);
  // Absolutely flat pictures are blurry whatever the set looks like.
  assert.equal(blurFlag(computeStats(solid(100, 80, [128, 128, 128])), 0), true);
});

test("exposure: near-white is overexposed, blown and not recoverable", () => {
  const s = computeStats(solid(200, 150, [252, 252, 252]));
  const issues = exposureIssues(s);
  assert.ok(issues.includes("overexposed"), String(issues));
  assert.ok(issues.includes("blown highlights"), String(issues));
  assert.equal(exposureRecoverable(s), false);
});

test("exposure: a dark picture is underexposed", () => {
  const s = computeStats(scene(320, 240, 7, { level: 22, amp: 14, tex: 8, noise: 2 }));
  const issues = exposureIssues(s);
  assert.ok(issues.includes("underexposed"), String(issues));
  assert.ok(!issues.includes("overexposed"));
});

test("exposure: neutral mid-grey has no problems except low contrast", () => {
  const s = computeStats(solid(200, 150, [128, 128, 128]));
  assert.deepEqual(exposureIssues(s), ["low contrast"]);
  assert.equal(exposureRecoverable(s), true);
  assert.ok(Math.abs(s.warmth) < 1e-9 && Math.abs(s.tint) < 1e-9);
  assert.ok(Math.abs(s.brightness - 128 / 255) < 1e-6);
});

test("exposure: a well exposed scene has no issues and a strong cast is spotted", () => {
  assert.deepEqual(exposureIssues(sharpStats), []);
  const blue = computeStats(solid(100, 100, [60, 110, 190]));
  assert.ok(exposureIssues(blue).includes("colour cast"));
  assert.ok(blue.warmth < -0.2);
});

test("hash: identical pictures match, slight noise stays close, other scenes are far", () => {
  assert.equal(hashDistance(sharpStats.hash, sharpStats.hash), 0);
  const noisy = computeStats(withNoise(sharpImg, 6, 99));
  assert.ok(hashDistance(sharpStats.hash, noisy.hash) <= 4, `${hashDistance(sharpStats.hash, noisy.hash)}`);
  const other = computeStats(scene(640, 480, 42));
  assert.ok(hashDistance(sharpStats.hash, other.hash) > 12, `${hashDistance(sharpStats.hash, other.hash)}`);
  assert.equal(hashDistance("ffffffffffffffff", "0000000000000000"), 64);
  assert.equal(hashDistance("0000000000000001", "0000000000000000"), 1);
});

test("downscale: keeps the mean colour and the aspect ratio, small images pass through", () => {
  const r = rng(5);
  const w = 301, h = 203;
  const data = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < data.length; i++) data[i] = (i & 3) === 3 ? 255 : Math.floor(r() * 256);
  const img = { width: w, height: h, data };
  const small = downscale(img, 77);
  assert.equal(small.width, 77);
  assert.equal(small.height, Math.round(203 * 77 / 301));
  const a = meanColour(img), b = meanColour(small);
  for (let c = 0; c < 3; c++) assert.ok(Math.abs(a[c] - b[c]) < 1, `channel ${c}: ${a[c]} vs ${b[c]}`);
  assert.equal(downscale(img, 400), img);
});

test("stats are stable when the same picture is halved in size", () => {
  const big = scene(1200, 800, 3);
  const a = computeStats(big);
  const b = computeStats(downscale(big, 600));
  assert.equal(a.width, 1200);
  assert.equal(b.width, 600);
  const within = (x: number, y: number, tol: number) => Math.abs(x - y) <= tol * Math.max(x, y);
  assert.ok(within(a.sharpness, b.sharpness, 0.35), `sharpness ${a.sharpness} vs ${b.sharpness}`);
  assert.ok(within(a.subjectSharpness, b.subjectSharpness, 0.35), `subject ${a.subjectSharpness} vs ${b.subjectSharpness}`);
  assert.ok(Math.abs(a.brightness - b.brightness) < 0.01);
  assert.ok(Math.abs(a.contrast - b.contrast) < 0.03);
  assert.ok(hashDistance(a.hash, b.hash) <= 4);
  // A smaller original (below the 512 px sharpness size) is also stable.
  const c = computeStats(scene(480, 360, 3));
  const d = computeStats(downscale(scene(480, 360, 3), 240));
  assert.ok(within(c.sharpness, d.sharpness, 0.35), `small: ${c.sharpness} vs ${d.sharpness}`);
});

// A set for the culling tests: four different scenes, a near-duplicate pair,
// a blurred frame and a dark frame.
const sceneB = computeStats(scene(640, 480, 11));
const sceneC = computeStats(scene(640, 480, 23));
const sceneD = computeStats(scene(640, 480, 37, { tex: 25 }));
const dupA = sharpStats;
const dupB = computeStats(withNoise(sharpImg, 6, 7));
const dark = computeStats(scene(640, 480, 51, { level: 20, amp: 12, tex: 6, noise: 2 }));
const baseSet = (): CullInput[] => [
  { id: "a1", stats: dupA },
  { id: "a2", stats: dupB },
  { id: "b", stats: sceneB },
  { id: "c", stats: sceneC },
  { id: "d", stats: sceneD },
  { id: "blur", stats: blurStats },
  { id: "dark", stats: dark },
];

test("cull: results come back in input order, near-duplicates share a group with one best", () => {
  const res = cull(baseSet(), { sensitivity: 50, topPicks: 0 });
  assert.deepEqual(res.map((r) => r.id), ["a1", "a2", "b", "c", "d", "blur", "dark"]);
  const [a1, a2, b, c] = res;
  assert.equal(a1.group, a2.group, "the noisy copy is grouped with the original");
  assert.notEqual(a1.group, b.group);
  assert.notEqual(b.group, c.group);
  assert.equal(Number(a1.groupBest) + Number(a2.groupBest), 1, "exactly one best in the pair");
  const weaker = a1.groupBest ? a2 : a1;
  assert.ok(weaker.reasons.includes("Weaker duplicate"), String(weaker.reasons));
  const better = a1.groupBest ? a1 : a2;
  assert.ok(better.reasons.some((x) => /in its group/.test(x)), String(better.reasons));
  assert.ok(better.score > weaker.score);
  for (const r of res) assert.ok(r.score >= 0 && r.score <= 100);
  // Group numbers count up from 0 in order of first appearance.
  assert.equal(res[0].group, 0);
  // Deterministic.
  assert.deepEqual(cull(baseSet(), { sensitivity: 50, topPicks: 0 }), res);
});

test("cull: blurry and dark frames rank below sharp, well exposed ones", () => {
  const res = cull(baseSet(), { sensitivity: 50, topPicks: 0 });
  const by = Object.fromEntries(res.map((r) => [r.id, r]));
  assert.ok(by.blur.reasons.includes("Blurry"), String(by.blur.reasons));
  assert.ok(by.blur.score < by.b.score);
  assert.ok(by.dark.reasons.includes("Underexposed"), String(by.dark.reasons));
  assert.ok(by.dark.score < by.b.score);
  assert.equal(by.blur.tier, "reject");
  // Automatic top picks: the best of each group that is not a reject.
  for (const r of res) {
    if (r.tier === "top") assert.ok(r.groupBest);
    if (r.groupBest && r.tier !== "reject") assert.equal(r.tier, "top");
  }
});

test("cull: closed eyes are penalised to a reject, open eyes are not", () => {
  const set = baseSet();
  set[2] = { ...set[2], faces: { count: 1, eyesClosed: 1, faceSharp: 0.9 } };
  set[3] = { ...set[3], faces: { count: 1, eyesClosed: 0, faceSharp: 0.9 } };
  const res = cull(set, { sensitivity: 50, topPicks: 0 });
  assert.equal(res[2].tier, "reject");
  assert.ok(res[2].reasons.includes("Eyes closed"));
  assert.notEqual(res[3].tier, "reject");
  assert.ok(res[3].score > res[2].score + 30);
  // Eyes closed on a blurry frame is a hard failure, rejected even at sensitivity 0.
  set[5] = { ...set[5], faces: { count: 2, eyesClosed: 1 } };
  const lenient = cull(set, { sensitivity: 0, topPicks: 0 });
  assert.equal(lenient[5].tier, "reject");
  assert.notEqual(lenient[2].tier, "reject", "eyes closed alone is not a hard failure");
});

test("cull: higher sensitivity never rejects fewer photos", () => {
  const set = baseSet();
  set.push({ id: "e", stats: computeStats(scene(640, 480, 61, { tex: 10, amp: 20 })) });
  set.push({ id: "f", stats: computeStats(boxBlur(scene(640, 480, 71), 2)) });
  let last = -1;
  const counts: number[] = [];
  for (const s of [0, 10, 25, 40, 50, 60, 75, 90, 100]) {
    const n = cull(set, { sensitivity: s, topPicks: 0 }).filter((r) => r.tier === "reject").length;
    assert.ok(n >= last, `sensitivity ${s}: ${n} rejects after ${last}`);
    last = n;
    counts.push(n);
  }
  assert.ok(counts[counts.length - 1] > counts[0], `counts ${counts}`);
});

test("cull: topPicks N gives exactly N tops, one per group first", () => {
  const set = baseSet();
  const res3 = cull(set, { sensitivity: 30, topPicks: 3 });
  const tops3 = res3.filter((r) => r.tier === "top");
  assert.equal(tops3.length, 3);
  assert.equal(new Set(tops3.map((r) => r.group)).size, 3, "three different groups");
  for (const r of tops3) assert.ok(r.reasons[0] === "Top pick");

  const nonRejects = cull(set, { sensitivity: 30, topPicks: 0 }).filter((r) => r.tier !== "reject");
  const groupsOfKeepers = new Set(nonRejects.map((r) => r.group)).size;
  assert.ok(nonRejects.length > groupsOfKeepers, "the set has a second-best in some group");
  const resAll = cull(set, { sensitivity: 30, topPicks: groupsOfKeepers + 1 });
  const topsAll = resAll.filter((r) => r.tier === "top");
  assert.equal(topsAll.length, groupsOfKeepers + 1);
  // Asking for more than there are keepers gives every keeper and no rejects.
  const resMany = cull(set, { sensitivity: 30, topPicks: 50 });
  assert.equal(resMany.filter((r) => r.tier === "top").length, nonRejects.length);
  assert.ok(resMany.every((r) => r.tier !== "candidate"));
});

test("cull: an empty set and a single photo work", () => {
  assert.deepEqual(cull([], { sensitivity: 50, topPicks: 0 }), []);
  const one = cull([{ id: "x", stats: sharpStats }], { sensitivity: 50, topPicks: 0 });
  assert.equal(one.length, 1);
  assert.equal(one[0].tier, "top");
  assert.equal(one[0].groupBest, true);
});

test("similarTo: finds the duplicate and same-light frames, not a different scene", () => {
  const brighter = computeStats(scene(640, 480, 1, { level: 140 }));
  const others: { id: string; stats: ImageStats }[] = [
    { id: "self", stats: sharpStats },
    { id: "dup", stats: dupB },
    { id: "brighter", stats: brighter },
    { id: "dark", stats: dark },
    { id: "white", stats: computeStats(solid(100, 100, [252, 252, 252])) },
  ];
  const ids = similarTo(sharpStats, others);
  assert.equal(ids[0], "dup", String(ids));
  assert.ok(ids.includes("brighter"), String(ids));
  assert.ok(!ids.includes("self"));
  assert.ok(!ids.includes("dark") && !ids.includes("white"), String(ids));
  assert.deepEqual(similarTo(sharpStats, others, 1), ["dup"]);
});

test("speed: a 12 MP frame is analysed quickly", () => {
  const w = 4000, h = 3000;
  const big = { width: w, height: h, data: new Uint8ClampedArray(w * h * 4).fill(120) };
  const t0 = Date.now();
  const s = computeStats(big);
  const ms = Date.now() - t0;
  assert.equal(s.width, 4000);
  assert.ok(ms < 2500, `${ms} ms`);
});
