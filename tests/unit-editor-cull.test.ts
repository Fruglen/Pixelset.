// Photo Editor Cull view logic. Pure TypeScript, no database, no DOM.
// Run: node --import tsx --test tests/unit-editor-cull.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  DEFAULT_FILTER,
  aiOf,
  buildTiles,
  chunk,
  clickSelection,
  computeCull,
  countItems,
  filterItems,
  frameNo,
  keyAction,
  mergeAiResults,
  moveIndex,
  needsStats,
  planSuggestions,
  rangeIds,
  reasonsFor,
  runPool,
  sendToEditTargets,
  statsOf,
  withStats,
  type AiInfo,
  type CullInfo,
} from "../src/app/(dashboard)/editor/cull-logic";
import type { EditorItem, EditorState } from "../src/app/(dashboard)/editor/editor-store";
import type { ImageStats } from "../src/lib/editor/analysis";

function blank(id: string): EditorState {
  return { photoId: id, flag: "NONE", rating: 0, label: "", inEdit: false, recipe: null, analysis: null, styleId: null, reference: false, editedAt: null };
}

function item(id: string, state: Partial<EditorState> = {}): EditorItem {
  return {
    photo: { id, filename: `${id}.jpg`, src: `/api/editor/photo/${id}`, thumb: `/t/${id}`, width: 6000, height: 4000, capturedAt: null, setId: null },
    state: { ...blank(id), ...state },
  };
}

function stats(over: Partial<ImageStats> = {}): ImageStats {
  return {
    width: 6000,
    height: 4000,
    brightness: 0.47,
    contrast: 0.2,
    saturation: 0.3,
    warmth: 0.02,
    tint: 0,
    p01: 0.03,
    p50: 0.45,
    p99: 0.95,
    clipHigh: 0.001,
    clipLow: 0.001,
    sharpness: 0.05,
    centerSharpness: 0.05,
    subjectSharpness: 0.06,
    noise: 0.002,
    hash: "0f0f0f0f0f0f0f0f",
    hist: new Array(64).fill(1 / 64),
    meanRGB: [0.47, 0.47, 0.47],
    ...over,
  };
}

function ai(over: Partial<AiInfo> = {}): AiInfo {
  return { faces: [], eyesClosed: false, subject: "", scene: "", focusOnFace: false, score: 0, verdict: "maybe", reason: "", at: "2026-12-11T00:00:00Z", ...over };
}

const analysed = (id: string, s: Partial<ImageStats>, extra: Partial<EditorState> = {}, a?: AiInfo) =>
  item(id, { analysis: a ? { stats: stats(s), ai: a } : { stats: stats(s) }, ...extra });

test("statsOf / aiOf read only well-formed analysis", () => {
  assert.equal(statsOf(blank("a")), null);
  assert.equal(statsOf({ ...blank("a"), analysis: { stats: { brightness: 1 } } }), null);
  assert.ok(statsOf(analysed("a", {}).state));
  assert.equal(aiOf(analysed("a", {}).state), null);
  assert.ok(aiOf(analysed("a", {}, {}, ai()).state));
});

test("withStats keeps the AI result", () => {
  const it = analysed("a", {}, {}, ai({ score: 70 }));
  const next = withStats(it.state, stats({ brightness: 0.3 }));
  assert.equal((next.ai as AiInfo).score, 70);
  assert.equal((next.stats as ImageStats).brightness, 0.3);
});

test("keyboard map covers the cull keys", () => {
  assert.deepEqual(keyAction({ key: "p" }, "grid"), { type: "flag", flag: "PICK" });
  assert.deepEqual(keyAction({ key: "X" }, "grid"), { type: "flag", flag: "REJECT" });
  assert.deepEqual(keyAction({ key: "u" }, "focus"), { type: "flag", flag: "NONE" });
  assert.deepEqual(keyAction({ key: "0" }, "grid"), { type: "rating", rating: 0 });
  assert.deepEqual(keyAction({ key: "5" }, "grid"), { type: "rating", rating: 5 });
  assert.deepEqual(keyAction({ key: "6" }, "grid"), { type: "label", label: "red" });
  assert.deepEqual(keyAction({ key: "7" }, "grid"), { type: "label", label: "yellow" });
  assert.deepEqual(keyAction({ key: "8" }, "grid"), { type: "label", label: "green" });
  assert.deepEqual(keyAction({ key: "9" }, "grid"), { type: "label", label: "blue" });
  assert.deepEqual(keyAction({ key: "Backspace" }, "grid"), { type: "label", label: "" });
  assert.deepEqual(keyAction({ key: "g" }, "focus"), { type: "grid" });
  assert.deepEqual(keyAction({ key: "d" }, "grid"), { type: "focus" });
  assert.deepEqual(keyAction({ key: "Enter" }, "grid"), { type: "focus" });
  assert.deepEqual(keyAction({ key: " " }, "grid"), { type: "focus" });
  assert.equal(keyAction({ key: " " }, "focus"), null);
  assert.deepEqual(keyAction({ key: "Escape" }, "focus"), { type: "back" });
  assert.equal(keyAction({ key: "Escape" }, "grid"), null);
  assert.deepEqual(keyAction({ key: "ArrowDown" }, "grid"), { type: "move", dx: 0, dy: 1, extend: false });
  assert.deepEqual(keyAction({ key: "ArrowDown" }, "focus"), { type: "move", dx: 1, dy: 0, extend: false });
  assert.deepEqual(keyAction({ key: "ArrowLeft", shiftKey: true }, "grid"), { type: "move", dx: -1, dy: 0, extend: true });
  assert.deepEqual(keyAction({ key: "a", metaKey: true }, "grid"), { type: "selectAll" });
  // Browser shortcuts are left alone.
  assert.equal(keyAction({ key: "p", ctrlKey: true }, "grid"), null);
  assert.equal(keyAction({ key: "r", metaKey: true }, "grid"), null);
  assert.equal(keyAction({ key: "q" }, "grid"), null);
});

test("moveIndex clamps inside the grid", () => {
  assert.equal(moveIndex(0, 10, -1, 0, 4), 0);
  assert.equal(moveIndex(0, 10, 0, 1, 4), 4);
  assert.equal(moveIndex(8, 10, 0, 1, 4), 9);
  assert.equal(moveIndex(-1, 10, 1, 0, 4), 1);
  assert.equal(moveIndex(3, 0, 1, 0, 4), -1);
});

test("selection: plain click, shift range, cmd toggle", () => {
  const order = ["a", "b", "c", "d", "e"];
  assert.deepEqual(clickSelection(order, ["a"], "a", "c", {}), ["c"]);
  assert.deepEqual(clickSelection(order, ["b"], "b", "d", { shift: true }), ["b", "c", "d"]);
  assert.deepEqual(clickSelection(order, ["d"], "d", "b", { shift: true }), ["b", "c", "d"]);
  assert.deepEqual(clickSelection(order, ["a"], "a", "c", { toggle: true }), ["a", "c"]);
  assert.deepEqual(clickSelection(order, ["a", "c"], "a", "c", { toggle: true }), ["a"]);
  // Toggling off the last one keeps it selected (never an empty selection).
  assert.deepEqual(clickSelection(order, ["a"], "a", "a", { toggle: true }), ["a"]);
  assert.deepEqual(rangeIds(order, null, "c"), ["c"]);
});

test("filters: flags, stars, labels and in-edit", () => {
  const items = [
    item("a", { flag: "PICK", rating: 4, label: "red" }),
    item("b", { flag: "REJECT", rating: 1 }),
    item("c", { rating: 3, label: "blue", inEdit: true }),
    item("d"),
  ];
  const ids = (f: Partial<typeof DEFAULT_FILTER>) => filterItems(items, { ...DEFAULT_FILTER, ...f }, {}).map((i) => i.photo.id);
  assert.deepEqual(ids({}), ["a", "b", "c", "d"]);
  assert.deepEqual(ids({ flag: "picks" }), ["a"]);
  assert.deepEqual(ids({ flag: "rejects" }), ["b"]);
  assert.deepEqual(ids({ flag: "unflagged" }), ["c", "d"]);
  assert.deepEqual(ids({ minStars: 3 }), ["a", "c"]);
  assert.deepEqual(ids({ label: "blue" }), ["c"]);
  assert.deepEqual(ids({ label: "none" }), ["b", "d"]);
  assert.deepEqual(ids({ ai: "inEdit" }), ["c"]);
  assert.deepEqual(ids({ ai: "unanalysed" }), ["a", "b", "c", "d"]);
  assert.deepEqual(ids({ ai: "top" }), []);
});

test("smart cull: blur, exposure and duplicate groups", () => {
  const items = [
    analysed("sharp", { subjectSharpness: 0.08, hash: "0000000000000000" }),
    analysed("dup", { subjectSharpness: 0.05, hash: "0000000000000001" }),
    analysed("blurry", { subjectSharpness: 0.002, hash: "ffffffffffffffff" }),
    analysed("blown", { brightness: 0.95, clipHigh: 0.2, p01: 0.6, hash: "f0f0f0f0f0f0f0f0" }),
    analysed("ok", { hash: "3c3c3c3c3c3c3c3c" }),
    item("new"),
  ];
  const map = computeCull(items, { sensitivity: 50, topPicks: 0 });
  assert.equal(map.new, undefined, "photos without stats are left out");
  assert.equal(map.sharp.group, map.dup.group);
  assert.equal(map.sharp.groupSize, 2);
  assert.equal(map.sharp.groupBest, true);
  assert.equal(map.sharp.tier, "top");
  assert.notEqual(map.dup.tier, "top");
  assert.ok(map.blurry.blurry);
  assert.equal(map.blurry.tier, "reject");
  assert.ok(reasonsFor(map.blurry).includes("Blurry"));
  assert.ok(map.blown.exposure.includes("blown highlights"));
  assert.equal(map.blown.recoverable, false);
  assert.ok(reasonsFor(map.blown).includes("Exposure can't be recovered"));
  assert.ok(!reasonsFor(map.sharp).includes("Top pick"));

  const c = countItems(items, map);
  assert.equal(c.total, 6);
  assert.equal(c.analysed, 5);
  assert.ok(c.issues >= 2);
  const ids = (ai: typeof DEFAULT_FILTER.ai) => filterItems(items, { ...DEFAULT_FILTER, ai }, map).map((i) => i.photo.id);
  assert.ok(ids("blur").includes("blurry"));
  assert.ok(ids("exposure").includes("blown"));
  assert.deepEqual(ids("unanalysed"), ["new"]);
});

test("sensitivity and top picks change the result live", () => {
  const items = Array.from({ length: 6 }, (_, i) =>
    analysed(`p${i}`, { subjectSharpness: 0.02 + i * 0.01, hash: ["0000000000000000", "ffffffffffffffff", "0f0f0f0f0f0f0f0f", "f0f0f0f0f0f0f0f0", "3c3c3c3c3c3c3c3c", "c3c3c3c3c3c3c3c3"][i] }),
  );
  const loose = countItems(items, computeCull(items, { sensitivity: 0, topPicks: 0 }));
  const strict = countItems(items, computeCull(items, { sensitivity: 100, topPicks: 0 }));
  assert.ok(strict.reject >= loose.reject);
  const two = countItems(items, computeCull(items, { sensitivity: 0, topPicks: 2 }));
  assert.equal(two.top, 2);
});

test("AI faces: closed eyes reject, soft face flagged, score blended", () => {
  const items = [
    analysed("open", { hash: "0000000000000000" }, {}, ai({ faces: [{ x: 0.4, y: 0.2, w: 0.1, h: 0.1, eyesClosed: false, looking: true, expression: "smiling" }], focusOnFace: true, score: 90 })),
    analysed("closed", { hash: "ffffffffffffffff" }, {}, ai({ faces: [{ x: 0.4, y: 0.2, w: 0.1, h: 0.1, eyesClosed: true, looking: true, expression: "" }], eyesClosed: true, focusOnFace: true, score: 40 })),
    analysed("soft", { hash: "0f0f0f0f0f0f0f0f" }, {}, ai({ faces: [{ x: 0.4, y: 0.2, w: 0.1, h: 0.1, eyesClosed: false, looking: true, expression: "" }], focusOnFace: false, score: 60 })),
  ];
  const map = computeCull(items, { sensitivity: 50, topPicks: 0 });
  assert.ok(map.closed.eyesClosed);
  assert.equal(map.closed.tier, "reject");
  assert.ok(reasonsFor(map.closed).includes("Eyes closed"));
  assert.ok(map.soft.faceSoft);
  assert.ok(reasonsFor(map.soft).includes("Face out of focus"));
  assert.equal(map.open.aiScore, 90);
  assert.equal(map.open.finalScore, Math.round(0.7 * map.open.score + 0.3 * 90));
  assert.ok(filterItems(items, { ...DEFAULT_FILTER, ai: "eyes" }, map).some((i) => i.photo.id === "closed"));
});

test("mergeAiResults keeps stats and skips bad entries", () => {
  const items = [analysed("a", {}), item("b"), item("c")];
  const patches = mergeAiResults(items, { a: ai({ score: 55 }), b: { nope: true }, zzz: ai() });
  assert.deepEqual(Object.keys(patches), ["a"]);
  assert.ok((patches.a.stats as ImageStats).hash);
  assert.equal((patches.a.ai as AiInfo).score, 55);
});

test("apply suggestions only touches unflagged photos unless overwrite", () => {
  const items = [item("t"), item("r"), item("c"), item("manual", { flag: "PICK" }), item("same", { flag: "PICK" })];
  const map: Record<string, CullInfo> = {};
  const info = (id: string, tier: CullInfo["tier"]) =>
    ({ id, tier, score: 50, group: 0, groupBest: true, reasons: [], finalScore: 50, groupSize: 1, blurry: false, eyesClosed: false, faceSoft: false, exposure: [], recoverable: true, aiScore: null }) as CullInfo;
  map.t = info("t", "top");
  map.r = info("r", "reject");
  map.c = info("c", "candidate");
  map.manual = info("manual", "reject");
  map.same = info("same", "top");
  const safe = planSuggestions(items, map, false);
  assert.deepEqual(safe.changes, [{ id: "t", flag: "PICK" }, { id: "r", flag: "REJECT" }]);
  assert.deepEqual(safe.conflicts, ["manual"]);
  const all = planSuggestions(items, map, true);
  assert.deepEqual(all.changes.map((c) => c.id), ["t", "r", "manual"]);
});

test("stacks show the best frame with a count, expand in place", () => {
  const items = [
    analysed("a", { subjectSharpness: 0.03, hash: "0000000000000000" }),
    analysed("b", { subjectSharpness: 0.09, hash: "0000000000000001" }),
    analysed("c", { subjectSharpness: 0.05, hash: "0000000000000003" }),
    analysed("d", { hash: "ffffffffffffffff" }),
    item("e"),
  ];
  const map = computeCull(items, { sensitivity: 50, topPicks: 0 });
  const flat = buildTiles(items, items, map, { stack: false, expanded: [] });
  assert.equal(flat.length, 5);
  assert.deepEqual(flat.map((t) => t.frame), [1, 2, 3, 4, 5]);
  const stacked = buildTiles(items, items, map, { stack: true, expanded: [] });
  assert.equal(stacked.length, 3);
  assert.equal(stacked[0].item.photo.id, "b");
  assert.equal(stacked[0].frame, 2);
  assert.deepEqual(stacked[0].stack, { group: map.a.group, size: 3, expanded: false, best: true });
  assert.equal(stacked[1].stack, null);
  const open = buildTiles(items, items, map, { stack: true, expanded: [map.a.group] });
  assert.equal(open.length, 5);
  assert.deepEqual(open.filter((t) => t.stack?.best).map((t) => t.item.photo.id), ["b"]);
});

test("send to edit: picks or the selection", () => {
  const items = [item("a", { flag: "PICK" }), item("b"), item("c", { flag: "PICK" })];
  assert.deepEqual(sendToEditTargets(items, ["b"], "picks"), ["a", "c"]);
  assert.deepEqual(sendToEditTargets(items, ["b", "c"], "selection"), ["b", "c"]);
});

test("helpers: chunk, frame numbers, needsStats", () => {
  assert.deepEqual(chunk([1, 2, 3, 4, 5], 2), [[1, 2], [3, 4], [5]]);
  assert.equal(frameNo(7), "007");
  assert.equal(frameNo(1234), "1234");
  const items = [analysed("a", {}), item("b")];
  assert.deepEqual(needsStats(items).map((i) => i.photo.id), ["b"]);
  assert.equal(needsStats(items, true).length, 2);
});

test("runPool limits concurrency, counts failures and stops", async () => {
  let running = 0, peak = 0;
  const seen: number[] = [];
  const res = await runPool([1, 2, 3, 4, 5, 6, 7], 3, async (n) => {
    running++;
    peak = Math.max(peak, running);
    await new Promise((r) => setTimeout(r, 5));
    running--;
    seen.push(n);
    if (n === 4) throw new Error("bad photo");
  });
  assert.equal(peak, 3);
  assert.equal(res.done, 7);
  assert.equal(res.failed, 1);
  assert.equal(seen.length, 7);

  let stop = false;
  const progress: number[] = [];
  const stopped = await runPool(
    [1, 2, 3, 4, 5, 6],
    2,
    async (n) => {
      if (n === 2) stop = true;
    },
    { shouldStop: () => stop, onProgress: (d) => progress.push(d) },
  );
  assert.ok(stopped.stopped);
  assert.ok(stopped.done < 6);
  assert.equal(progress[progress.length - 1], stopped.done);
});
