// Photo Editor Deliver view logic. Pure TypeScript, no database, no DOM.
// Run: node --import tsx --test tests/unit-editor-deliver.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  buildNames,
  defaultSchedule,
  defaultSource,
  destProblem,
  effectiveSpace,
  etaText,
  formatInfo,
  isEmailish,
  localParts,
  localToIso,
  maxEdgeFor,
  outputDims,
  saveDestination,
  scheduleProblem,
  sourceItems,
  zipName,
  type PublishDest,
} from "../src/app/(dashboard)/editor/deliver-logic";
import type { EditorItem, EditorState } from "../src/app/(dashboard)/editor/editor-store";

function item(id: string, state: Partial<EditorState> = {}): EditorItem {
  return {
    photo: { id, filename: `${id}.jpg`, src: "", thumb: "", width: 6000, height: 4000, capturedAt: null, setId: null },
    state: { photoId: id, flag: "NONE", rating: 0, label: "", inEdit: false, recipe: null, analysis: null, styleId: null, reference: false, editedAt: null, ...state },
  };
}

test("source picks, in edit, selection, all", () => {
  const items = [item("a", { flag: "PICK" }), item("b", { inEdit: true }), item("c")];
  const ids = (s: Parameters<typeof sourceItems>[1], sel: string[] = []) => sourceItems(items, s, sel).map((i) => i.photo.id);
  assert.deepEqual(ids("picks"), ["a"]);
  assert.deepEqual(ids("inEdit"), ["b"]);
  assert.deepEqual(ids("selection", ["c", "a"]), ["a", "c"]);
  assert.deepEqual(ids("all"), ["a", "b", "c"]);
  assert.equal(defaultSource(items, []), "picks");
  assert.equal(defaultSource([item("x", { inEdit: true })], []), "inEdit");
  assert.equal(defaultSource([item("x"), item("y")], ["x", "y"]), "selection");
  assert.equal(defaultSource([item("x")], ["x"]), "all");
});

test("size math never upscales", () => {
  assert.equal(maxEdgeFor({ mode: "original" }, 6000), null);
  assert.equal(maxEdgeFor({ mode: "long", px: 2048 }, 6000), 2048);
  assert.equal(maxEdgeFor({ mode: "long", px: 8000 }, 6000), 6000);
  assert.equal(maxEdgeFor({ mode: "long", px: 2048 }, null), 2048);
  assert.equal(maxEdgeFor({ mode: "percent", pct: 50 }, 6000), 3000);
  assert.equal(maxEdgeFor({ mode: "percent", pct: 100 }, 6000), null);
  assert.equal(maxEdgeFor({ mode: "percent", pct: 250 }, 6000), null);
  assert.equal(maxEdgeFor({ mode: "percent", pct: 50 }, null), null);
  assert.deepEqual(outputDims(6000, 4000, { mode: "long", px: 3000 }), { width: 3000, height: 2000 });
  assert.deepEqual(outputDims(4000, 6000, { mode: "percent", pct: 25 }), { width: 1000, height: 1500 });
  assert.deepEqual(outputDims(1000, 800, { mode: "long", px: 4096 }), { width: 1000, height: 800 });
});

test("formats and colour spaces", () => {
  assert.equal(formatInfo("jpeg").ext, "jpg");
  assert.equal(formatInfo("tiff").ext, "tif");
  assert.equal(formatInfo("psd").ext, "psd");
  assert.equal(effectiveSpace("png", "adobe-rgb"), "srgb");
  assert.equal(effectiveSpace("tiff", "adobe-rgb"), "adobe-rgb");
});

test("names follow the template and stay unique", () => {
  const photos = [{ filename: "IMG_1.CR3" }, { filename: "IMG_1.jpg" }, { filename: "Bride & Groom.jpg" }];
  assert.deepEqual(buildNames(photos, "{original}", { project: "Smith", ext: "jpg" }), ["IMG_1.jpg", "IMG_1-2.jpg", "Bride-Groom.jpg"]);
  assert.deepEqual(buildNames(photos, "{project}-{seq}", { project: "Smith Wedding", ext: "tif" }), [
    "Smith-Wedding-001.tif",
    "Smith-Wedding-002.tif",
    "Smith-Wedding-003.tif",
  ]);
  const d = new Date(2026, 11, 11);
  assert.equal(buildNames([{ filename: "a.jpg" }], "{date}-{seq4}", { project: "", ext: "png", date: d })[0], "2026-12-11-0001.png");
  assert.equal(buildNames([{ filename: "a.jpg" }], "", { project: "", ext: "jpg" })[0], "a.jpg");
  assert.equal(zipName("Smith Wedding", d), "Smith-Wedding-2026-12-11.zip");
  assert.equal(zipName("", d), "photos-2026-12-11.zip");
});

test("schedule: local date and time to ISO and back", () => {
  const iso = localToIso("2027-03-04", "09:30");
  assert.ok(iso);
  const back = new Date(iso!);
  assert.equal(back.getFullYear(), 2027);
  assert.equal(back.getMonth(), 2);
  assert.equal(back.getDate(), 4);
  assert.equal(back.getHours(), 9);
  assert.equal(back.getMinutes(), 30);
  assert.deepEqual(localParts(back), { date: "2027-03-04", time: "09:30" });
  assert.equal(localToIso("2027-02-31", "09:00"), null);
  assert.equal(localToIso("", "09:00"), null);
  assert.equal(localToIso("2027-01-01", "25:00"), null);
  assert.equal(localToIso("2027-01-01", "7:05") !== null, true);

  const now = new Date(2026, 11, 11, 15, 0);
  assert.deepEqual(defaultSchedule(now), { date: "2026-12-12", time: "09:00" });
  assert.equal(scheduleProblem(null, now), "Pick a date and a time");
  assert.equal(scheduleProblem(new Date(2026, 11, 11, 14, 0).toISOString(), now), "Pick a time in the future");
  assert.equal(scheduleProblem(new Date(2028, 0, 1).toISOString(), now), "Schedule at most a year ahead");
  assert.equal(scheduleProblem(localToIso("2026-12-12", "09:00"), now), "");
});

test("publish destination for the first and later saves", () => {
  const base: PublishDest = { kind: "new", newName: " Smith edits ", collectionId: "", setMode: "default", setId: "", newSetName: "" };
  assert.deepEqual(saveDestination(base, null), { newCollectionName: "Smith edits" });
  assert.deepEqual(saveDestination(base, { collectionId: "c1", setId: "s1" }), { destCollectionId: "c1", destSetId: "s1" });
  const ex: PublishDest = { ...base, kind: "existing", collectionId: "c2" };
  assert.deepEqual(saveDestination(ex, null), { destCollectionId: "c2" });
  assert.deepEqual(saveDestination({ ...ex, setMode: "existing", setId: "s9" }, null), { destCollectionId: "c2", destSetId: "s9" });
  assert.deepEqual(saveDestination({ ...ex, setMode: "new", newSetName: "Finals" }, null), { destCollectionId: "c2", newSetName: "Finals" });
  assert.equal(destProblem({ ...base, newName: " " }), "Name the new gallery");
  assert.equal(destProblem({ ...ex, collectionId: "" }), "Choose a gallery");
  assert.equal(destProblem({ ...ex, setMode: "new" }), "Name the new set");
  assert.equal(destProblem(ex), "");
});

test("small helpers", () => {
  assert.ok(isEmailish("client@example.com"));
  assert.ok(!isEmailish("client@example"));
  assert.ok(!isEmailish("no at sign"));
  assert.equal(etaText(0, 10, 1000), "");
  assert.equal(etaText(5, 10, 5000), "about 5 s left");
  assert.equal(etaText(1, 100, 6000), "about 10 min left");
});
