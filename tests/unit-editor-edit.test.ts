// Photo Editor, Edit view: pure helper checks (edit-logic.ts).
// Run: node --import tsx --test tests/unit-editor-edit.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { neutralRecipe, copyGroups, sanitizeRecipe, type Recipe } from "../src/lib/editor/recipe";
import { makeForwardMap, frameInfo } from "../src/lib/editor/pipeline";
import {
  emptyHistory,
  pushHistory,
  undoHistory,
  redoHistory,
  getPath,
  setPath,
  SLIDER_GROUPS,
  LOCAL_SLIDERS,
  clampToSlider,
  formatSlider,
  groupChanged,
  resetGroup,
  LIGHT,
  ASPECTS,
  aspectRatio,
  centeredCrop,
  fitCropToAspect,
  dragCrop,
  rotateQuarter,
  flip,
  viewToOriginal,
  originalToView,
  facesToFrame,
  facesFromAnalysis,
  addCurvePoint,
  moveCurvePoint,
  removeCurvePoint,
  nearestCurvePoint,
  wheelFromPoint,
  pointFromWheel,
  BUILTIN_PRESETS,
  applyPresetTo,
  keepPhotoSpecific,
  autoToneFrom,
  planBatch,
  filmstripItems,
  stepId,
  newMask,
  updateMask,
  setLocal,
  simplifyStroke,
  maskOverlay,
  strokesToMaskImage,
  spotsAlongStroke,
  spotAt,
  sampleIds,
  previewEdge,
  fitInto,
  clampPan,
} from "../src/app/(dashboard)/editor/edit-logic";

const near = (a: number, b: number, eps = 1e-6) => assert.ok(Math.abs(a - b) <= eps, `${a} != ${b}`);

test("history: push, undo, redo and drag coalescing", () => {
  const a = neutralRecipe();
  const b = { ...neutralRecipe(), exposure: 1 };
  const c = { ...neutralRecipe(), exposure: 2 };
  let h = emptyHistory();
  h = pushHistory(h, a, "exposure", 1000);
  h = pushHistory(h, b, "exposure", 1500); // same drag: folded
  assert.equal(h.past.length, 1);
  h = pushHistory(h, b, "contrast", 1600);
  assert.equal(h.past.length, 2);
  const u = undoHistory(h, c)!;
  assert.equal(u.recipe.exposure, 1);
  assert.equal(u.history.future.length, 1);
  const u2 = undoHistory(u.history, u.recipe)!;
  assert.equal(u2.recipe.exposure, 0);
  assert.equal(undoHistory(u2.history, u2.recipe), null);
  const r = redoHistory(u2.history, u2.recipe)!;
  assert.equal(r.recipe.exposure, 1);
  // a new change after undo drops the redo stack
  const h2 = pushHistory(u.history, u.recipe, null, 5000);
  assert.equal(h2.future.length, 0);
  // same key after the window: new step
  let h3 = pushHistory(emptyHistory(), a, "k", 0);
  h3 = pushHistory(h3, b, "k", 5000);
  assert.equal(h3.past.length, 2);
});

test("paths: get and set nested values without touching the original", () => {
  const r = neutralRecipe();
  const r2 = setPath(r, "sharpen.amount", 40);
  assert.equal(getPath(r2, "sharpen.amount"), 40);
  assert.equal(r.sharpen.amount, 0);
  assert.equal(getPath(setPath(r, "hsl.red.s", -20), "hsl.red.s"), -20);
});

test("sliders: every path exists in a neutral recipe with its default, ranges match sanitizeRecipe", () => {
  const r = neutralRecipe();
  for (const g of SLIDER_GROUPS) {
    for (const d of g.sliders) {
      assert.equal(getPath(r, d.path), d.def, d.path);
      // the extremes survive sanitizing (ranges agree with the recipe contract)
      const lo = sanitizeRecipe(setPath(r, d.path, d.min));
      const hi = sanitizeRecipe(setPath(r, d.path, d.max));
      assert.equal(getPath(lo, d.path), d.min, `${d.path} min`);
      assert.equal(getPath(hi, d.path), d.max, `${d.path} max`);
    }
  }
  for (const d of LOCAL_SLIDERS) assert.equal(getPath(r.masks[0]?.adjust ?? { exposure: 0, contrast: 0, highlights: 0, shadows: 0, temp: 0, tint: 0, saturation: 0, clarity: 0, dehaze: 0, sharpness: 0 }, d.path), 0);
  const exp = LIGHT.sliders[0];
  assert.equal(clampToSlider(exp, 9), 5);
  assert.equal(clampToSlider(exp, 0.333), 0.35);
  assert.equal(formatSlider(exp, 0.5), "+0.50 EV");
  assert.equal(formatSlider(LIGHT.sliders[1], -12), "-12");
  const changed = setPath(r, "contrast", 10);
  assert.equal(groupChanged(changed, LIGHT), true);
  assert.equal(groupChanged(resetGroup(changed, LIGHT), LIGHT), false);
});

test("aspect: ratios and centred crops", () => {
  assert.equal(ASPECTS.length, 9);
  assert.equal(aspectRatio("free", 300, 200), null);
  near(aspectRatio("original", 300, 200)!, 1.5);
  near(aspectRatio("4:5", 300, 200)!, 0.8);
  const c = centeredCrop(300, 200, 1);
  near(c.w * 300, c.h * 200); // square in pixels
  near(c.x + c.w / 2, 0.5);
  assert.deepEqual(centeredCrop(300, 200, null), { x: 0, y: 0, w: 1, h: 1 });
  const wide = centeredCrop(200, 300, 16 / 9);
  near((wide.w * 200) / (wide.h * 300), 16 / 9);
  const fit = fitCropToAspect({ x: 0.1, y: 0.1, w: 0.5, h: 0.5 }, 300, 200, 1);
  near((fit.w * 300) / (fit.h * 200), 1, 1e-6);
  assert.ok(fit.x >= 0 && fit.y >= 0 && fit.x + fit.w <= 1 + 1e-9 && fit.y + fit.h <= 1 + 1e-9);
});

test("crop drag: free and locked aspect stay inside the frame", () => {
  const start = { x: 0.2, y: 0.2, w: 0.5, h: 0.5 };
  const moved = dragCrop(start, "move", 0.5, 0.5, 300, 200, null);
  assert.equal(moved.x, 0.5);
  assert.equal(moved.y, 0.5);
  const free = dragCrop(start, "se", 0.1, -0.1, 300, 200, null);
  near(free.w, 0.6);
  near(free.h, 0.4);
  const locked = dragCrop(start, "se", 0.4, 0.05, 300, 200, 1);
  near((locked.w * 300) / (locked.h * 200), 1, 1e-6);
  assert.ok(locked.x + locked.w <= 1 + 1e-9 && locked.y + locked.h <= 1 + 1e-9);
  near(locked.x, 0.2); // anchored at the top-left
  const nw = dragCrop(start, "nw", -0.5, -0.5, 300, 200, 1.5);
  near((nw.w * 300) / (nw.h * 200), 1.5, 1e-6);
  assert.ok(nw.x >= -1e-9 && nw.y >= -1e-9);
  near(nw.x + nw.w, 0.7);
  const edge = dragCrop(start, "e", 0.1, 0, 300, 200, 1);
  near((edge.w * 300) / (edge.h * 200), 1, 1e-6);
});

/** Where a point of the original photo lands, 0..1 of the frame. */
function landing(r: Recipe, x: number, y: number, w = 300, h = 200) {
  const f = frameInfo(w, h, r, true);
  const [ox, oy] = makeForwardMap(w, h, r, true)(x * w, y * h);
  return [ox / f.frameW, oy / f.frameH];
}

test("rotate and flip keep the crop on the same part of the photo", () => {
  const r = neutralRecipe();
  r.geo.crop = { x: 0.1, y: 0.2, w: 0.3, h: 0.4 };
  // the photo point at the crop's top-left corner (no rotation: frame = photo)
  const px = 0.1, py = 0.2;
  for (const dir of [1, -1] as const) {
    const t = rotateQuarter(r, dir);
    assert.equal(t.geo.rotate90, dir === 1 ? 1 : 3);
    const [u, v] = landing(t, px, py);
    const c = t.geo.crop!;
    // the point is one of the crop box corners
    const cornerHit = [
      [c.x, c.y],
      [c.x + c.w, c.y],
      [c.x, c.y + c.h],
      [c.x + c.w, c.y + c.h],
    ].some(([a, b]) => Math.abs(a - u) < 1e-6 && Math.abs(b - v) < 1e-6);
    assert.ok(cornerHit, `rotate ${dir}: ${u},${v} not a corner of ${JSON.stringify(c)}`);
    near(c.w * c.h, 0.12);
  }
  // four turns are the identity
  let t = r;
  for (let i = 0; i < 4; i++) t = rotateQuarter(t, 1);
  for (const k of ["x", "y", "w", "h"] as const) near(t.geo.crop![k], r.geo.crop![k], 1e-9);
  // flip mirrors what is on screen, also when rotated and straightened
  const base = neutralRecipe();
  base.geo.rotate90 = 1;
  base.geo.straighten = 7;
  for (const axis of ["h", "v"] as const) {
    const f = flip(base, axis);
    const [u0, v0] = landing(base, 0.3, 0.6);
    const [u1, v1] = landing(f, 0.3, 0.6);
    // the same photo point now lands at its mirrored place on screen
    if (axis === "h") {
      near(u1, 1 - u0, 1e-6);
      near(v1, v0, 1e-6);
    } else {
      near(u1, u0, 1e-6);
      near(v1, 1 - v0, 1e-6);
    }
    // flipping twice gives back the recipe
    assert.deepEqual(flip(f, axis).geo, base.geo);
  }
});

test("flip mirrors the picture on screen", () => {
  const base = neutralRecipe();
  base.geo.rotate90 = 1;
  base.geo.straighten = 5;
  const w = 300, h = 200;
  const f = flip(base, "h");
  // the photo point that lands at screen (u, v) before lands at (1-u, v) after flipping
  const pts: [number, number][] = [[0.3, 0.4], [0.6, 0.55]];
  for (const [x, y] of pts) {
    const [u0, v0] = landing(base, x, y, w, h);
    const back = viewToOriginal(1 - u0, v0, w, h, f, true);
    near(back[0], x, 1e-3);
    near(back[1], y, 1e-3);
  }
});

test("coordinates: view to original and back", () => {
  const r = neutralRecipe();
  r.geo.rotate90 = 1;
  r.geo.straighten = 10;
  r.geo.crop = { x: 0.1, y: 0.1, w: 0.7, h: 0.6 };
  const w = 400, h = 300;
  for (const [u, v] of [[0.5, 0.5], [0.2, 0.7], [0.9, 0.1]] as [number, number][]) {
    const [x, y] = viewToOriginal(u, v, w, h, r);
    const [u2, v2] = originalToView(x, y, w, h, r);
    near(u2, u, 1e-3);
    near(v2, v, 1e-3);
  }
  // no geometry: identity
  const [x, y] = viewToOriginal(0.25, 0.75, w, h, neutralRecipe());
  near(x, 0.25, 1e-9);
  near(y, 0.75, 1e-9);
  const faces = facesToFrame([{ x: 0.4, y: 0.4, w: 0.2, h: 0.2 }], w, h, neutralRecipe());
  near(faces[0].x, 0.4, 1e-9);
  near(faces[0].w, 0.2, 1e-9);
  assert.deepEqual(facesFromAnalysis({ ai: { faces: [{ x: 0.1, y: 0.2, w: 0.1, h: 0.1 }, { box: { x: 0.5, y: 0.5, width: 0.1, height: 0.2 } }, { x: "no" }] } }).length, 2);
  assert.deepEqual(facesFromAnalysis(null), []);
});

test("tone curve: add, move, remove, nearest", () => {
  let pts = neutralRecipe().curves.rgb;
  const a = addCurvePoint(pts, 128, 150);
  assert.equal(a.index, 1);
  pts = a.points;
  assert.deepEqual(pts, [[0, 0], [128, 150], [255, 255]]);
  pts = moveCurvePoint(pts, 1, 300, -10); // clamped between neighbours
  assert.deepEqual(pts[1], [254, 0]);
  pts = moveCurvePoint(pts, 0, 100, 20); // end point keeps order
  assert.ok(pts[0][0] < pts[1][0]);
  assert.equal(removeCurvePoint(pts, 0).length, 3); // end points stay
  assert.equal(removeCurvePoint(pts, 1).length, 2);
  assert.equal(nearestCurvePoint([[0, 0], [128, 128], [255, 255]], 130, 125, 10), 1);
  assert.equal(nearestCurvePoint([[0, 0], [255, 255]], 128, 128, 10), -1);
  const sanitized = sanitizeRecipe({ curves: { rgb: pts } });
  assert.deepEqual(sanitized.curves.rgb, pts);
});

test("colour wheel: point to hue/sat and back", () => {
  assert.deepEqual(wheelFromPoint(0, -50, 50), { h: 0, s: 100 });
  assert.deepEqual(wheelFromPoint(25, 0, 50), { h: 90, s: 50 });
  assert.equal(wheelFromPoint(0, 0, 50).s, 0);
  assert.equal(wheelFromPoint(0, 200, 50).s, 100);
  const [x, y] = pointFromWheel(210, 40, 100);
  const back = wheelFromPoint(x, y, 100);
  assert.equal(back.h, 210);
  assert.equal(back.s, 40);
});

test("presets: built-ins are valid recipes and only touch their groups", () => {
  assert.ok(BUILTIN_PRESETS.length >= 6);
  for (const p of BUILTIN_PRESETS) {
    assert.deepEqual(sanitizeRecipe(p.recipe), p.recipe, p.name);
    assert.ok(!p.groups.includes("crop") && !p.groups.includes("masks"));
  }
  const base = neutralRecipe();
  base.exposure = 1.2;
  base.geo.crop = { x: 0, y: 0, w: 0.5, h: 0.5 };
  base.heal = [{ x: 0.5, y: 0.5, r: 0.02 }];
  const matte = BUILTIN_PRESETS.find((p) => p.id === "matte")!;
  const out = applyPresetTo(base, matte.recipe, matte.groups);
  assert.equal(out.exposure, 1.2); // light not in Matte
  assert.deepEqual(out.geo.crop, base.geo.crop);
  assert.equal(out.heal.length, 1);
  assert.deepEqual(out.curves.rgb, matte.recipe.curves.rgb);
});

test("styles and sync keep each photo's crop, masks and retouching", () => {
  const base = neutralRecipe();
  base.geo.crop = { x: 0.1, y: 0.1, w: 0.5, h: 0.5 };
  base.masks = [newMask("radial", [])];
  base.heal = [{ x: 0.2, y: 0.2, r: 0.01 }];
  base.retouchUrl = "/media/x.jpg";
  const adapted = neutralRecipe();
  adapted.exposure = 0.7;
  adapted.geo.rotate90 = 2;
  const out = keepPhotoSpecific(base, adapted);
  assert.equal(out.exposure, 0.7);
  assert.deepEqual(out.geo, base.geo);
  assert.equal(out.masks.length, 1);
  assert.equal(out.heal.length, 1);
  assert.equal(out.retouchUrl, "/media/x.jpg");
  const auto = autoToneFrom(base, { ...adapted, clarity: 40, temp: 12 });
  assert.equal(auto.exposure, 0.7);
  assert.equal(auto.temp, 12);
  assert.equal(auto.clarity, 0); // look is not part of auto tone
  assert.deepEqual(auto.geo.crop, base.geo.crop);
});

test("batch planning: scopes, in-edit fallback, locked photos skipped", () => {
  const mk = (id: string, inEdit: boolean, locked = false) => ({ photo: { id }, state: { inEdit, analysis: locked ? { locked: true } : null, recipe: null } });
  const items = [mk("a", true), mk("b", false), mk("c", true, true), mk("d", true)];
  assert.deepEqual(planBatch(items, "inEdit", { currentId: "a", selected: [] }), { ids: ["a", "d"], locked: 1 });
  assert.deepEqual(planBatch(items, "selected", { currentId: "a", selected: ["b", "c"] }), { ids: ["b"], locked: 1 });
  assert.deepEqual(planBatch(items, "current", { currentId: "b", selected: [] }), { ids: ["b"], locked: 0 });
  assert.deepEqual(planBatch(items, "all", { currentId: "a", selected: [], skipId: "a" }), { ids: ["b", "d"], locked: 1 });
  assert.deepEqual(planBatch(items, "all", { currentId: "a", selected: [], only: ["d", "c"] }), { ids: ["d"], locked: 1 });
  const none = [mk("x", false), mk("y", false)];
  assert.deepEqual(planBatch(none, "inEdit", { currentId: null, selected: [] }).ids, ["x", "y"]);
  assert.equal(filmstripItems(items).length, 3);
  assert.equal(filmstripItems(none).length, 2);
  assert.equal(stepId(["a", "b", "c"], "b", 1), "c");
  assert.equal(stepId(["a", "b", "c"], "c", 1), "c");
  assert.equal(stepId(["a", "b", "c"], "a", -1), "a");
  assert.equal(stepId(["a", "b"], "zz", 1), "a");
  assert.equal(stepId([], "a", 1), null);
});

test("style samples: references and edited photos", () => {
  const r = neutralRecipe();
  const items = [
    { photo: { id: "a" }, state: { reference: true, recipe: null, editedAt: null } },
    { photo: { id: "b" }, state: { reference: false, recipe: r, editedAt: "2026-12-11T00:00:00Z" } },
    { photo: { id: "c" }, state: { reference: false, recipe: null, editedAt: null } },
  ];
  assert.deepEqual(sampleIds(items, "references"), ["a"]);
  assert.deepEqual(sampleIds(items, "edits"), ["b"]);
});

test("masks: new masks sanitize, local sliders and overlay", () => {
  const r = neutralRecipe();
  for (const kind of ["brush", "linear", "radial", "sky", "subject", "background"] as const) {
    const m = newMask(kind, r.masks);
    r.masks.push(m);
  }
  assert.equal(r.masks.length, 6);
  const clean = sanitizeRecipe(r);
  assert.equal(clean.masks.length, 6);
  assert.deepEqual(clean.masks[2].radial, r.masks[2].radial);
  const second = newMask("brush", r.masks);
  assert.equal(second.name, "Brush 2");
  const id = r.masks[2].id;
  const r2 = setLocal(r, id, "exposure", 0.5);
  assert.equal(r2.masks[2].adjust.exposure, 0.5);
  assert.equal(r.masks[2].adjust.exposure, 0);
  const r3 = updateMask(r2, id, { invert: true });
  assert.equal(r3.masks[2].invert, true);
  // radial overlay: red inside, clear in the corner
  const img = { width: 40, height: 40, data: new Uint8ClampedArray(40 * 40 * 4) };
  const ov = maskOverlay(r.masks[2], img, neutralRecipe(), 20, 20, {});
  const centre = (10 * 20 + 10) * 4;
  assert.ok(ov.data[centre + 3] > 100);
  assert.equal(ov.data[3], 0);
  const pts = simplifyStroke([[0, 0], [0.001, 0], [0.002, 0], [0.5, 0.5], [0.6, 0.6]], 0.01);
  assert.deepEqual(pts, [[0, 0], [0.5, 0.5], [0.6, 0.6]]);
});

test("AI retouch mask picture: painted area is white", () => {
  const im = strokesToMaskImage([{ points: [[0.5, 0.5]], size: 0.1, feather: 0, flow: 100, erase: false }], 50, 40);
  assert.equal(im.width, 50);
  const c = (20 * 50 + 25) * 4;
  assert.equal(im.data[c], 255);
  assert.equal(im.data[0], 0);
  assert.equal(im.data[3], 255);
});

test("remove: heal spots along a stroke and hit testing", () => {
  const spots = spotsAlongStroke([[0.1, 0.5], [0.5, 0.5]], 0.02, 1.5);
  assert.ok(spots.length >= 15 && spots.length <= 18, String(spots.length));
  for (const sp of spots) {
    near(sp.y, 0.5, 1e-9);
    assert.equal(sp.r, 0.02);
  }
  assert.equal(spotsAlongStroke([[0.1, 0.1]], 0.02, 1).length, 1);
  assert.equal(spotsAlongStroke([[0, 0], [1, 0]], 0.01, 1, 5).length, 5);
  const r = sanitizeRecipe({ heal: spots });
  assert.equal(r.heal.length, spots.length);
  assert.equal(spotAt(spots, 0.1, 0.5, 1.5), 0);
  assert.equal(spotAt(spots, 0.9, 0.9, 1.5), -1);
});

test("zoom helpers", () => {
  assert.equal(previewEdge(400, 300, 2, false, null), 800);
  assert.equal(previewEdge(2000, 1200, 3, false, null), 2048);
  assert.equal(previewEdge(400, 300, 2, true, 6000), 2560);
  assert.equal(previewEdge(400, 300, 2, true, 1000), 1000);
  assert.deepEqual(fitInto(300, 200, 150, 150), { width: 150, height: 100 });
  assert.deepEqual(clampPan(500, -500, 800, 600, 400, 400), [200, -100]);
  assert.deepEqual(clampPan(50, 50, 300, 300, 400, 400), [0, 0]);
});

test("copyGroups round trip used by paste keeps the target's own crop", () => {
  const src = neutralRecipe();
  src.contrast = 30;
  src.geo.crop = { x: 0, y: 0, w: 0.5, h: 0.5 };
  const tgt = neutralRecipe();
  const out = copyGroups(src, tgt, ["light"]);
  assert.equal(out.contrast, 30);
  assert.equal(out.geo.crop, null);
});

test("histograms: bins and peak scaling", async () => {
  const { histograms } = await import("../src/app/(dashboard)/editor/edit-logic");
  const img = { width: 2, height: 1, data: new Uint8ClampedArray([255, 0, 0, 255, 0, 0, 0, 255]) };
  const h = histograms(img);
  assert.equal(h.l.length, 64);
  assert.equal(h.r[63], 1);
  assert.equal(h.r[0], 1);
  assert.equal(h.g[0], 1);
  assert.equal(h.l[0], 1);
  assert.ok(h.l[13] > 0); // red's luminance (54) lands in bin 13
});
