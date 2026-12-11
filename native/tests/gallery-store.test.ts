/// <reference types="node" />
// The shared gallery state (grid, viewer, favorites, downloads) against a fake
// server that answers like the real routes.
// Run: node --import tsx --test tests/gallery-store.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { createGalleryApi, type FavoriteList, type GalleryPage, type GalleryPhoto } from "../src/api/gallery";
import { GalleryStore, PAGE } from "../src/gallery/store";
import { pickedIds } from "../src/gallery/logic";

const BASE = "https://pixora.test";

const photo = (id: string, setId = "s1"): GalleryPhoto => ({
  id,
  setId,
  filename: `${id}.jpg`,
  mediaType: "IMAGE",
  width: 4000,
  height: 5000,
  durationSec: null,
  thumbUrl: `/api/preview/${id}?w=640`,
  previewUrl: `/api/preview/${id}?w=2048`,
  embedUrl: null,
});

type Handler = (url: URL, init: RequestInit) => { status?: number; body: unknown };

/** A tiny server: favorites, lists and gates behave like the real routes. */
function server(o: { password?: string; signedInAs?: string | null; lists?: FavoriteList[]; needsVerification?: boolean; photos?: number; gate?: string } = {}) {
  const st = {
    pw: false,
    email: o.signedInAs ?? null as string | null,
    verified: !o.needsVerification,
    lists: o.lists ?? ([] as FavoriteList[]),
    toggles: 0,
    calls: [] as string[],
  };
  const all = Array.from({ length: o.photos ?? 5 }, (_, i) => photo(`p${i + 1}`));
  const gallery = () => ({ name: "Emma & James", slug: "emma-james", studio: "Your Studio", eventDate: "2026-06-14", expiresAt: null, favoritesEnabled: true, downloadEnabled: true, signedInAs: st.email });
  const json = (status: number, body: unknown) => ({ status, body });
  const routes: Handler = (url, init) => {
    const path = url.pathname;
    const headers = (init.headers ?? {}) as Record<string, string>;
    if (path === "/api/v1/galleries/emma-james" || path.startsWith("/api/v1/galleries/emma-james/")) {
      if (o.gate) return json(403, { error: "This gallery is not open yet", reason: o.gate });
      if (o.password && !st.pw) {
        const given = headers["X-Gallery-Password"];
        if (!given) return json(401, { error: "This gallery needs its password", reason: "password" });
        if (given === "slow") return json(429, { error: "Too many attempts. Please wait a few minutes and try again.", retryAfter: 60 });
        if (given !== o.password) return json(401, { error: "Incorrect password", reason: "password" });
        st.pw = true;
      }
    }
    if (path === "/api/v1/galleries/emma-james") {
      const setId = url.searchParams.get("setId");
      const limit = Number(url.searchParams.get("limit")) || 200;
      const cursor = url.searchParams.get("cursor");
      const rows = setId ? all.filter((p) => p.setId === setId) : all;
      const start = cursor ? rows.findIndex((p) => p.id === cursor) + 1 : 0;
      const page = rows.slice(start, start + limit);
      const body: GalleryPage = {
        gallery: gallery(),
        sets: [{ id: "s1", name: "Ceremony", description: "" }, { id: "s2", name: "Portraits", description: "" }],
        photos: page,
        nextCursor: start + limit < rows.length ? page[page.length - 1].id : null,
      };
      return json(200, body);
    }
    if (path === "/api/v1/galleries/emma-james/favorites") {
      if (!st.email) return json(401, { error: "Identify yourself with your email first", reason: "email" });
      if (!st.verified && st.lists.length) return json(403, { error: "Confirm your email to open these favorites", reason: "verify" });
      return json(200, { lists: st.lists });
    }
    if (path === "/api/gallery/emma-james/unlock") {
      const b = JSON.parse(String(init.body));
      if (b.mode === "identify") {
        st.email = b.email.toLowerCase();
        return json(200, { ok: true, needsVerification: !st.verified });
      }
      if (b.mode === "verify-request") return json(200, { ok: true, required: !st.verified });
      if (b.mode === "verify-confirm") {
        if (b.code !== "K7MP2XQ9") return json(401, { error: "That code is not valid or has expired" });
        st.verified = true;
        return json(200, { ok: true });
      }
    }
    if (path === "/api/gallery/emma-james/favorites") {
      if (!st.email) return json(401, { error: "Identify yourself first (email required)" });
      if (!st.verified) return json(403, { error: "Confirm your email to use these favorites", needsVerification: true });
      const l: FavoriteList = { id: `l${st.lists.length + 1}`, name: "My Favorites", instructions: "", selectionLimit: null, submittedAt: null, shared: false, photos: [] };
      st.lists = [...st.lists, l];
      return json(200, { id: l.id, name: l.name, instructions: "", selectionLimit: null });
    }
    const m = path.match(/^\/api\/gallery\/lists\/([^/]+)\/toggle$/);
    if (m) {
      st.toggles++;
      const l = st.lists.find((x) => x.id === m[1]);
      if (!l) return json(404, { error: "Not found" });
      if (l.selectionLimit !== null && l.photos.length >= l.selectionLimit && !l.photos.some((p) => p.id === JSON.parse(String(init.body)).photoId)) {
        return json(400, { error: `“${l.name}” allows at most ${l.selectionLimit} selections.` });
      }
      const { photoId } = JSON.parse(String(init.body));
      const has = l.photos.some((p) => p.id === photoId);
      l.photos = has ? l.photos.filter((p) => p.id !== photoId) : [...l.photos, { id: photoId, filename: `${photoId}.jpg`, note: "", thumbUrl: null }];
      return json(200, { favorited: !has });
    }
    return json(404, { error: "Not found" });
  };
  const fetcher = async (input: string, init: RequestInit = {}) => {
    const url = new URL(input);
    st.calls.push(`${init.method ?? "GET"} ${url.pathname}${url.search}`);
    const r = routes(url, init);
    return new Response(JSON.stringify(r.body), { status: r.status ?? 200 });
  };
  return { st, api: createGalleryApi(BASE, fetcher) };
}

test("open: details first, then the first set's first page", async () => {
  const { st, api } = server({ photos: 3 });
  const s = new GalleryStore(api, "emma-james");
  assert.equal(await s.open(), "ok");
  const g = s.get();
  assert.equal(g.status, "ready");
  assert.equal(g.gallery?.name, "Emma & James");
  assert.equal(g.activeSet, "s1");
  assert.deepEqual(g.feeds.s1.photos.map((p) => p.id), ["p1", "p2", "p3"]);
  assert.equal(g.feeds.s1.nextCursor, null);
  assert.equal(st.calls[0], "GET /api/v1/galleries/emma-james?limit=1");
  assert.equal(st.calls[1], `GET /api/v1/galleries/emma-james?setId=s1&limit=${PAGE}`);
  assert.equal(g.fav.status, "needs-email", "no email yet, so favorites wait for it");
});

test("infinite scroll: next pages follow the cursor and never repeat a photo", async () => {
  const { st, api } = server({ photos: PAGE * 2 + 5 });
  const s = new GalleryStore(api, "emma-james");
  await s.open();
  assert.equal(s.get().feeds.s1.photos.length, PAGE);
  await s.loadMore("s1");
  assert.equal(st.calls.at(-1), `GET /api/v1/galleries/emma-james?setId=s1&limit=${PAGE}&cursor=p${PAGE}`);
  await s.loadMore("s1");
  const f = s.get().feeds.s1;
  assert.equal(f.photos.length, PAGE * 2 + 5);
  assert.equal(new Set(f.photos.map((p) => p.id)).size, f.photos.length);
  assert.equal(f.nextCursor, null);
  const before = st.calls.length;
  await s.loadMore("s1");
  assert.equal(st.calls.length, before, "nothing more to load");
});

test("password: the gate, a wrong guess, too many tries, then the right one", async () => {
  const { st, api } = server({ password: "rings" });
  const s = new GalleryStore(api, "emma-james");
  assert.equal(await s.open(), "password");
  assert.equal(s.get().status, "gate");
  assert.equal(s.get().gate?.tried, false);
  assert.equal(await s.open({ password: "nope" }), "password");
  assert.deepEqual(s.get().gate, { reason: "password", message: "Incorrect password", tried: true });
  assert.equal(await s.open({ password: "slow" }), "error");
  assert.equal(s.get().status, "gate", "the password screen stays up");
  assert.equal(s.get().gate?.message, "Too many attempts. Please wait a few minutes and try again.");
  assert.equal(await s.open({ password: "rings" }), "ok");
  assert.equal(s.get().status, "ready");
  assert.equal(s.get().usedPassword, true);
  // The cookie remembers it: the next calls carry no password.
  assert.ok(st.pw);
});

test("prerelease and expired galleries show their gate", async () => {
  const { api } = server({ gate: "prerelease" });
  const s = new GalleryStore(api, "emma-james");
  assert.equal(await s.open(), "prerelease");
  assert.equal(s.get().gate?.reason, "prerelease");
  const ex = new GalleryStore(server({ gate: "expired" }).api, "emma-james");
  assert.equal(await ex.open(), "expired");
});

test("a gallery that isn't there reads as missing", async () => {
  const { api } = server();
  const s = new GalleryStore(api, "nope-gallery");
  assert.equal(await s.open(), "missing");
  assert.equal(s.get().status, "missing");
});

test("heart: asks for an email, then makes a list and adds the photo", async () => {
  const { st, api } = server();
  const s = new GalleryStore(api, "emma-james");
  await s.open();
  const p1 = s.get().feeds.s1.photos[0];
  assert.deepEqual(await s.toggle(p1), { ok: false, need: "email" });
  assert.equal(await s.identify("Emma@Example.com ", "Emma"), "ok");
  assert.equal(s.get().gallery?.signedInAs, "emma@example.com");
  assert.equal(s.get().fav.status, "ready");
  assert.deepEqual(await s.toggle(p1), { ok: true, on: true });
  assert.equal(st.lists.length, 1, "a list was made on the first heart");
  assert.deepEqual([...pickedIds(s.get().fav.lists)], ["p1"]);
  assert.deepEqual(await s.toggle(p1), { ok: true, on: false });
  assert.equal(pickedIds(s.get().fav.lists).size, 0);
  assert.equal(st.lists.length, 1, "no second list");
  assert.deepEqual(s.get().fav.busy, []);
});

test("heart: a named client confirms a code first", async () => {
  const { api } = server({ needsVerification: true, lists: [{ id: "l1", name: "Picks", instructions: "", selectionLimit: null, submittedAt: null, shared: false, photos: [] }] });
  const s = new GalleryStore(api, "emma-james");
  await s.open();
  assert.equal(await s.identify("emma@example.com", "Emma"), "verify");
  assert.equal(s.get().fav.status, "needs-verify");
  assert.deepEqual(await s.toggle(s.get().feeds.s1.photos[0]), { ok: false, need: "verify" });
  assert.equal(await s.requestCode(), true);
  await assert.rejects(s.confirmCode("000000"), /That code is not valid or has expired/);
  await s.confirmCode("K7MP2XQ9");
  assert.equal(s.get().fav.status, "ready");
  assert.equal(s.get().fav.lists[0].name, "Picks");
  assert.deepEqual(await s.toggle(s.get().feeds.s1.photos[0]), { ok: true, on: true });
  assert.equal(s.get().fav.lists[0].photos.length, 1, "the heart went to the existing list");
});

test("heart: the server's limit message comes back and the heart is put back", async () => {
  const full: FavoriteList = { id: "l1", name: "Album picks", instructions: "", selectionLimit: 1, submittedAt: null, shared: false, photos: [{ id: "p1", filename: "p1.jpg", note: "", thumbUrl: null }] };
  const { api } = server({ signedInAs: "emma@example.com", lists: [full] });
  const s = new GalleryStore(api, "emma-james");
  await s.open();
  await s.loadFavorites();
  const r = await s.toggle(s.get().feeds.s1.photos[1]);
  assert.deepEqual(r, { ok: false, error: "“Album picks” allows at most 1 selections." });
  assert.deepEqual(s.get().fav.lists[0].photos.map((p) => p.id), ["p1"], "the optimistic heart was undone");
});

test("favorites screen: remove from a given list, and put it back", async () => {
  const l: FavoriteList = { id: "l1", name: "Picks", instructions: "", selectionLimit: null, submittedAt: null, shared: false, photos: [{ id: "p2", filename: "p2.jpg", note: "", thumbUrl: "/api/preview/p2?w=640" }] };
  const { api } = server({ signedInAs: "emma@example.com", lists: [l] });
  const s = new GalleryStore(api, "emma-james");
  await s.open();
  await s.loadFavorites();
  const fav = s.get().fav.lists[0].photos[0];
  assert.deepEqual(await s.toggleInList("l1", fav), { ok: true, on: false });
  assert.equal(s.get().fav.lists[0].photos.length, 0);
  assert.deepEqual(await s.toggleInList("l1", fav), { ok: true, on: true });
  assert.equal(s.get().fav.lists[0].photos[0].thumbUrl, "/api/preview/p2?w=640");
});

test("subscribers hear every change", async () => {
  const { api } = server();
  const s = new GalleryStore(api, "emma-james");
  let n = 0;
  const off = s.subscribe(() => n++);
  await s.open();
  assert.ok(n >= 3);
  off();
  const before = n;
  s.selectSet("s2");
  assert.equal(n, before);
});
