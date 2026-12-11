/// <reference types="node" />
// Pure rules of the client gallery app: saved galleries, links, favorites, downloads.
// Run: node --import tsx --test tests/gallery-logic.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  activeList,
  browserCanDownload,
  defaultSize,
  eventDay,
  favoriteFromPhoto,
  framesLabel,
  inList,
  linkTarget,
  looksLikeEmail,
  parseSaved,
  photoDownload,
  pickedIds,
  pickedLabel,
  removeSaved,
  SAVED_MAX,
  setInList,
  typedTarget,
  upsertSaved,
} from "../src/gallery/logic";
import type { DownloadsInfo, FavoriteList, GalleryPhoto } from "../src/api/gallery";

const photo = (id: string, o: Partial<GalleryPhoto> = {}): GalleryPhoto => ({
  id,
  setId: "s1",
  filename: `${id}.jpg`,
  mediaType: "IMAGE",
  width: 100,
  height: 125,
  durationSec: null,
  thumbUrl: `/api/preview/${id}?w=640`,
  previewUrl: `/api/preview/${id}?w=2048`,
  embedUrl: null,
  ...o,
});

const list = (id: string, ids: string[], o: Partial<FavoriteList> = {}): FavoriteList => ({
  id,
  name: "My Favorites",
  instructions: "",
  selectionLimit: null,
  submittedAt: null,
  shared: false,
  photos: ids.map((p) => ({ id: p, filename: `${p}.jpg`, note: "", thumbUrl: null })),
  ...o,
});

test("saved galleries: newest first, one entry per gallery, cover kept", () => {
  let l = upsertSaved([], { slug: "emma-james", name: "Emma & James", studio: "Your Studio", cover: "/api/preview/p1?w=640" }, new Date("2026-12-01T10:00:00Z"));
  l = upsertSaved(l, { slug: "kim-lee", name: "Kim & Lee", studio: "Your Studio", cover: null }, new Date("2026-12-05T10:00:00Z"));
  assert.deepEqual(l.map((x) => x.slug), ["kim-lee", "emma-james"]);
  l = upsertSaved(l, { slug: "emma-james", name: "Emma & James", studio: "Your Studio", cover: null }, new Date("2026-12-10T10:00:00Z"));
  assert.deepEqual(l.map((x) => x.slug), ["emma-james", "kim-lee"]);
  assert.equal(l[0].cover, "/api/preview/p1?w=640", "a visit with no cover keeps the old one");
  assert.equal(l.length, 2);
  assert.deepEqual(removeSaved(l, "emma-james").map((x) => x.slug), ["kim-lee"]);
});

test("saved galleries: the password mark sticks once set", () => {
  let l = upsertSaved([], { slug: "x1", name: "X", studio: "", cover: null, locked: true });
  l = upsertSaved(l, { slug: "x1", name: "X", studio: "", cover: null });
  assert.equal(l[0].locked, true);
  assert.equal(parseSaved(JSON.stringify(l))[0].locked, true);
});

test("saved galleries: stored text survives a round trip and damage is dropped", () => {
  const l = upsertSaved([], { slug: "emma-james", name: "Emma & James", studio: "Your Studio", cover: null }, new Date("2026-12-01T10:00:00Z"));
  assert.deepEqual(parseSaved(JSON.stringify(l)), l);
  assert.deepEqual(parseSaved(null), []);
  assert.deepEqual(parseSaved("not json"), []);
  assert.deepEqual(parseSaved('{"slug":"x"}'), []);
  const mixed = parseSaved(JSON.stringify([{ slug: "ok-1", name: "A" }, { slug: "bad slug!" }, null, 3, { slug: "ok-1", name: "dupe" }, { name: "no slug" }]));
  assert.deepEqual(mixed.map((x) => x.slug), ["ok-1"]);
  assert.equal(mixed[0].name, "A");
});

test("saved galleries: capped so secure storage stays small", () => {
  let l: ReturnType<typeof parseSaved> = [];
  for (let i = 0; i < SAVED_MAX + 5; i++) l = upsertSaved(l, { slug: `g-${i}`, name: `G ${i}`, studio: "", cover: null }, new Date(Date.UTC(2026, 0, 1, 0, i)));
  assert.equal(l.length, SAVED_MAX);
  assert.equal(l[0].slug, `g-${SAVED_MAX + 4}`);
});

test("links: app scheme, web address and shared list token", () => {
  assert.deepEqual(linkTarget("pixora-gallery://g/emma-james"), { slug: "emma-james" });
  assert.deepEqual(linkTarget("pixora-gallery:///g/emma-james"), { slug: "emma-james" });
  assert.deepEqual(linkTarget("https://pixelset.onrender.com/g/emma-james"), { slug: "emma-james" });
  assert.deepEqual(linkTarget("https://photos.example.com/g/emma-james/?utm=x"), { slug: "emma-james" });
  assert.deepEqual(linkTarget("https://photos.example.com/g/emma-james?list=AbCdEfGh12"), { slug: "emma-james", share: "AbCdEfGh12" });
  assert.equal(linkTarget("exp://192.168.1.4:8081"), null);
  assert.equal(linkTarget("https://example.com/pricing"), null);
  assert.equal(linkTarget("https://example.com/gallery/emma"), null);
  assert.equal(linkTarget("javascript:alert(1)//g/abc"), null);
  assert.equal(linkTarget(null), null);
});

test("typed gallery: a link, a path or the code itself", () => {
  assert.deepEqual(typedTarget("  https://pixora.test/g/emma-james  "), { slug: "emma-james" });
  assert.deepEqual(typedTarget("emma-james"), { slug: "emma-james" });
  assert.deepEqual(typedTarget("/g/emma-james"), { slug: "emma-james" });
  assert.equal(typedTarget(""), null);
  assert.equal(typedTarget("two words"), null);
});

test("display: event day and frame counts", () => {
  assert.equal(eventDay("2026-06-14"), "14.06.2026");
  assert.equal(eventDay(null), null);
  assert.equal(eventDay("June"), null);
  assert.equal(framesLabel(248, false), "248 FRAMES");
  assert.equal(framesLabel(60, true), "60+ FRAMES");
  assert.equal(framesLabel(1, false), "1 FRAME");
  assert.equal(framesLabel(1200, false), "1,200 FRAMES");
});

test("favorites: hearts go to the first list not yet sent", () => {
  const lists = [list("sent", ["a"], { submittedAt: "2026-12-01T00:00:00Z" }), list("open", ["b", "c"])];
  assert.equal(activeList(lists)?.id, "open");
  assert.deepEqual([...pickedIds(lists)].sort(), ["b", "c"]);
  assert.equal(activeList([list("sent", [], { submittedAt: "2026-12-01T00:00:00Z" })]), null);
  assert.equal(pickedIds([]).size, 0);
});

test("favorites: adding and removing is idempotent and touches one list", () => {
  const lists = [list("l1", ["a"]), list("l2", ["a"])];
  const added = setInList(lists, "l1", favoriteFromPhoto(photo("b")), true);
  assert.deepEqual(added[0].photos.map((p) => p.id), ["a", "b"]);
  assert.equal(added[1], lists[1], "other lists are left alone");
  assert.equal(setInList(added, "l1", favoriteFromPhoto(photo("b")), true)[0], added[0], "adding twice changes nothing");
  const removed = setInList(added, "l1", favoriteFromPhoto(photo("a")), false);
  assert.deepEqual(removed[0].photos.map((p) => p.id), ["b"]);
  assert.equal(inList(removed, "l1", "a"), false);
  assert.equal(inList(removed, "l2", "a"), true);
});

test("favorites: a film keeps no thumbnail in a list, as the server sends", () => {
  assert.equal(favoriteFromPhoto(photo("v", { mediaType: "VIDEO", thumbUrl: "/poster.jpg" })).thumbUrl, null);
  assert.equal(favoriteFromPhoto(photo("p")).thumbUrl, "/api/preview/p?w=640");
});

test("favorites: picked label with and without a limit", () => {
  assert.equal(pickedLabel(null), "0 PICKED");
  assert.equal(pickedLabel(list("l", ["a", "b"])), "2 PICKED");
  assert.equal(pickedLabel(list("l", ["a"], { selectionLimit: 30 })), "1 OF 30 PICKED");
});

const info = (o: Partial<DownloadsInfo> = {}): DownloadsInfo => ({
  enabled: true,
  singlePhoto: true,
  wholeGallery: true,
  films: false,
  sizes: [{ id: "web2048", label: "Medium (2048px)", longEdgePx: 2048 }],
  pin: { forWholeGallery: false, forSinglePhoto: false },
  emailNeeded: { forSinglePhoto: false, forWholeGallery: false, invitedClientsOnly: false },
  signedInAs: null,
  setsWithDownloadsOff: [],
  how: { singlePhoto: "", wholeGallery: "", favoriteList: "" },
  ...o,
});

test("downloads: which photos show a download button", () => {
  assert.deepEqual(photoDownload(info(), photo("a")), { ok: true });
  assert.deepEqual(photoDownload(null, photo("a")), { ok: false, why: "off" });
  assert.deepEqual(photoDownload(info({ singlePhoto: false }), photo("a")), { ok: false, why: "off" });
  assert.deepEqual(photoDownload(info(), photo("e", { mediaType: "EMBED" })), { ok: false, why: "embed" });
  assert.deepEqual(photoDownload(info(), photo("v", { mediaType: "VIDEO" })), { ok: false, why: "film" });
  assert.deepEqual(photoDownload(info({ films: true }), photo("v", { mediaType: "VIDEO" })), { ok: true });
  assert.deepEqual(photoDownload(info({ setsWithDownloadsOff: ["s1"] }), photo("a")), { ok: false, why: "set" });
  assert.deepEqual(photoDownload(info({ sizes: [] }), photo("a")), { ok: false, why: "no-sizes" });
  assert.equal(defaultSize(info()), "web2048");
  assert.equal(defaultSize(null), "original");
});

test("downloads: a ZIP opens in the browser only when the browser can get in", () => {
  assert.equal(browserCanDownload(info(), { locked: false }), true);
  assert.equal(browserCanDownload(info(), { locked: true }), false);
  assert.equal(browserCanDownload(info({ emailNeeded: { forSinglePhoto: false, forWholeGallery: true, invitedClientsOnly: true } }), { locked: false }), false);
  assert.equal(browserCanDownload(info(), { locked: false, listId: "l1" }), false);
  assert.equal(browserCanDownload(null, { locked: false }), false);
  // With download tickets the browser covers the password and email steps; lists stay in the app.
  assert.equal(browserCanDownload(info(), { locked: true, tickets: true }), true);
  assert.equal(browserCanDownload(info({ emailNeeded: { forSinglePhoto: false, forWholeGallery: true, invitedClientsOnly: true } }), { locked: false, tickets: true }), true);
  assert.equal(browserCanDownload(info(), { locked: true, listId: "l1", tickets: true }), false);
  assert.equal(browserCanDownload(null, { locked: false, tickets: true }), false);
});

test("email check", () => {
  assert.equal(looksLikeEmail(" emma@example.com "), true);
  assert.equal(looksLikeEmail("emma@"), false);
  assert.equal(looksLikeEmail("emma example.com"), false);
});

// ---------- Viewer zoom and disk downloads ----------
import { clampPan, clampScale, contentTypeFor, isZoomed, pinchScale, tapZoom, ZOOM_MAX, ZOOM_MIN, ZOOM_TAP } from "../src/gallery/logic";

test("pinch follows the fingers and stays between fit and 4x", () => {
  assert.equal(pinchScale(1, 100, 200), 2);
  assert.equal(pinchScale(2, 100, 50), 1);
  assert.equal(pinchScale(1, 100, 1000), ZOOM_MAX);
  assert.equal(pinchScale(1, 100, 10), ZOOM_MIN);
  assert.equal(pinchScale(1.5, 0, 100), 1.5);
  assert.equal(clampScale(Number.NaN), ZOOM_MIN);
});

test("a zoomed photo can slide only until its edge reaches the screen edge", () => {
  assert.equal(clampPan(50, 1, 390), 0);
  assert.equal(clampPan(500, 2, 390), 195);
  assert.equal(clampPan(-500, 2, 390), -195);
  assert.equal(clampPan(40, 2, 390), 40);
});

test("double tap zooms in from fit and back out when zoomed", () => {
  assert.equal(tapZoom(1), ZOOM_TAP);
  assert.equal(tapZoom(3), ZOOM_MIN);
  assert.equal(isZoomed(1), false);
  assert.equal(isZoomed(1.3), true);
});

test("a saved file's type comes from its name", () => {
  assert.equal(contentTypeFor("IMG_0001.JPG"), "image/jpeg");
  assert.equal(contentTypeFor("film.mp4"), "video/mp4");
  assert.equal(contentTypeFor("clip.MOV"), "video/quicktime");
  assert.equal(contentTypeFor("set.zip"), "application/zip");
  assert.equal(contentTypeFor("noext"), "application/octet-stream");
});

// ---------- Download tickets ----------
import { downloadErrorStatus, ticketFresh } from "../src/gallery/logic";
import { withTicket } from "../src/api/gallery";

test("a download ticket is added to the address once", () => {
  assert.equal(withTicket("https://x/api/download?slug=a&photo=1&size=web&pin=", "abc.def"), "https://x/api/download?slug=a&photo=1&size=web&pin=&t=abc.def");
  assert.equal(withTicket("https://x/api/download?slug=a&t=old&size=web", "new"), "https://x/api/download?slug=a&size=web&t=new");
  assert.equal(withTicket("https://x/api/download?slug=a&t=old", "new"), "https://x/api/download?slug=a&t=new");
  assert.equal(withTicket("https://x/api/download?slug=a", null), "https://x/api/download?slug=a");
  assert.equal(withTicket("https://x/api/download", "a+b"), "https://x/api/download?t=a%2Bb");
});

test("a cached ticket is reused only with more than a minute left", () => {
  const now = new Date("2026-12-11T18:00:00Z");
  assert.equal(ticketFresh({ expiresAt: "2026-12-11T18:05:00Z" }, now), true);
  assert.equal(ticketFresh({ expiresAt: "2026-12-11T18:00:30Z" }, now), false);
  assert.equal(ticketFresh({ expiresAt: "garbage" }, now), false);
  assert.equal(ticketFresh(null, now), false);
});

test("the status is read from a system download's error", () => {
  assert.equal(downloadErrorStatus(new Error("response has status: 401")), 401);
  assert.equal(downloadErrorStatus(new Error("response has status 403")), 403);
  assert.equal(downloadErrorStatus(new Error("no response")), 0);
  assert.equal(downloadErrorStatus(undefined), 0);
});
