/// <reference types="node" />
// The client gallery API client against a fake fetch, with responses shaped
// exactly like the server routes (see the file list at the top of src/api/gallery.ts).
// Run: node --import tsx --test tests/gallery-api.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { ApiError } from "../src/api/http";
import {
  absUrl,
  createGalleryApi,
  filenameFromDisposition,
  fillTemplate,
  gateReason,
  PHONE_AGENT,
  type DownloadsInfo,
  type GalleryPage,
} from "../src/api/gallery";

const BASE = "https://pixora.test";

type Call = { url: string; init: RequestInit };

function fake(responses: Array<{ status?: number; body?: unknown; raw?: string | ArrayBuffer; headers?: Record<string, string> }>) {
  const calls: Call[] = [];
  let i = 0;
  const fetcher = async (url: string, init: RequestInit = {}) => {
    calls.push({ url, init });
    const r = responses[Math.min(i++, responses.length - 1)];
    const body = r.raw !== undefined ? r.raw : r.body === undefined ? "" : JSON.stringify(r.body);
    return new Response(body as BodyInit, { status: r.status ?? 200, headers: r.headers });
  };
  return { calls, fetcher };
}

const headersOf = (c: Call) => (c.init.headers ?? {}) as Record<string, string>;
const bodyOf = (c: Call) => JSON.parse(String(c.init.body));

// The shape GET /api/v1/galleries/{slug} returns (route.ts lines 43-75).
const PAGE: GalleryPage = {
  gallery: {
    name: "Emma & James",
    slug: "emma-james",
    studio: "Your Studio",
    eventDate: "2026-06-14",
    expiresAt: null,
    favoritesEnabled: true,
    downloadEnabled: true,
    signedInAs: null,
  },
  sets: [
    { id: "set1", name: "Ceremony", description: "" },
    { id: "set2", name: "Portraits", description: "Golden hour" },
  ],
  photos: [
    { id: "p1", setId: "set1", filename: "IMG_0001.jpg", mediaType: "IMAGE", width: 6000, height: 4000, durationSec: null, thumbUrl: "/api/preview/p1?w=640", previewUrl: "/api/preview/p1?w=2048", embedUrl: null },
    { id: "p2", setId: "set1", filename: null, mediaType: "EMBED", width: null, height: null, durationSec: null, thumbUrl: null, previewUrl: null, embedUrl: "https://vimeo.com/1" },
  ],
  nextCursor: "p2",
};

// The shape GET /api/v1/galleries/{slug}/downloads returns (downloads/route.ts lines 24-50).
const DOWNLOADS: DownloadsInfo = {
  enabled: true,
  singlePhoto: true,
  wholeGallery: true,
  films: false,
  sizes: [
    { id: "original", label: "Original", longEdgePx: null },
    { id: "web2048", label: "Medium (2048px)", longEdgePx: 2048 },
  ],
  pin: { forWholeGallery: true, forSinglePhoto: false },
  emailNeeded: { forSinglePhoto: false, forWholeGallery: false, invitedClientsOnly: false },
  signedInAs: null,
  setsWithDownloadsOff: [],
  how: {
    singlePhoto: "/api/download?slug=emma-james&photo={photoId}&size={sizeId}&pin={pin}",
    wholeGallery: "/api/download?slug=emma-james&all=1&size={sizeId}&pin={pin}",
    favoriteList: "/api/download?slug=emma-james&list={listId}&size={sizeId}&pin={pin}",
  },
};

test("read: gallery address, set and cursor parameters, and the parsed page", async () => {
  const { calls, fetcher } = fake([{ body: PAGE }]);
  const api = createGalleryApi(BASE, fetcher);
  const page = await api.read("emma-james", { setId: "set1", cursor: "p0", limit: 60 });
  assert.equal(calls[0].url, `${BASE}/api/v1/galleries/emma-james?setId=set1&limit=60&cursor=p0`);
  assert.equal(calls[0].init.method, "GET");
  assert.equal(calls[0].init.credentials, "include");
  assert.equal(headersOf(calls[0])["X-Gallery-Password"], undefined);
  assert.equal(page.gallery.studio, "Your Studio");
  assert.equal(page.sets[1].description, "Golden hour");
  assert.equal(page.photos[0].previewUrl, "/api/preview/p1?w=2048");
  assert.equal(page.photos[1].embedUrl, "https://vimeo.com/1");
  assert.equal(page.nextCursor, "p2");
});

test("read: no empty parameters, and the slug is encoded", async () => {
  const { calls, fetcher } = fake([{ body: PAGE }]);
  await createGalleryApi(BASE + "/", fetcher).read("a b", { cursor: null });
  assert.equal(calls[0].url, `${BASE}/api/v1/galleries/a%20b`);
});

test("read: the password goes in the X-Gallery-Password header", async () => {
  const { calls, fetcher } = fake([{ body: PAGE }]);
  await createGalleryApi(BASE, fetcher).read("emma-james", { limit: 1, password: "s3cret" });
  assert.equal(headersOf(calls[0])["X-Gallery-Password"], "s3cret");
  assert.ok(!calls[0].url.includes("s3cret"), "the password never goes in the address");
});

test("gate reasons come back from the server's reason field", async () => {
  const cases: Array<[number, Record<string, unknown>, string | null]> = [
    [401, { error: "This gallery needs its password", reason: "password" }, "password"],
    [401, { error: "Incorrect password", reason: "password" }, "password"],
    [401, { error: "This gallery asks for your email first", reason: "email" }, "email"],
    [403, { error: "This gallery is not open yet", reason: "prerelease" }, "prerelease"],
    [410, { error: "This gallery has expired", reason: "expired" }, "expired"],
    [403, { error: "Confirm your email to open these favorites", reason: "verify" }, "verify"],
    [404, { error: "Gallery not found" }, null],
  ];
  for (const [status, body, want] of cases) {
    const { fetcher } = fake([{ status, body }]);
    const err = await createGalleryApi(BASE, fetcher).read("x1").catch((e) => e);
    assert.ok(err instanceof ApiError);
    assert.equal(err.status, status);
    assert.equal(err.message, body.error);
    assert.equal(gateReason(err), want);
  }
});

test("too many password tries: 429 with the server's own words", async () => {
  const { fetcher } = fake([{ status: 429, body: { error: "Too many attempts. Please wait a few minutes and try again.", retryAfter: 600 } }]);
  const err = await createGalleryApi(BASE, fetcher).read("x1", { password: "nope" }).catch((e) => e);
  assert.equal(err.status, 429);
  assert.equal(err.message, "Too many attempts. Please wait a few minutes and try again.");
  assert.equal(err.data.retryAfter, 600);
  assert.equal(gateReason(err), null);
});

test("needsVerification and needsEmail flags read as gate reasons", () => {
  assert.equal(gateReason(new ApiError("Confirm your email to use these favorites", 403, { needsVerification: true })), "verify");
  assert.equal(gateReason(new ApiError("Enter your email to download this photo.", 401, { needsEmail: true })), "email");
  assert.equal(gateReason(new Error("x")), null);
});

test("favorites: own lists and a shared list by token", async () => {
  const lists = {
    lists: [
      { id: "l1", name: "My Favorites", instructions: "", selectionLimit: 30, submittedAt: null, shared: false, photos: [{ id: "p1", filename: "IMG_0001.jpg", note: "", thumbUrl: "/api/preview/p1?w=640" }] },
    ],
  };
  const { calls, fetcher } = fake([{ body: lists }, { body: { lists: [{ ...lists.lists[0], shared: true }] } }]);
  const api = createGalleryApi(BASE, fetcher);
  const mine = await api.favorites("emma-james");
  assert.equal(calls[0].url, `${BASE}/api/v1/galleries/emma-james/favorites`);
  assert.equal(mine.lists[0].selectionLimit, 30);
  assert.equal(mine.lists[0].photos[0].thumbUrl, "/api/preview/p1?w=640");
  const shared = await api.favorites("emma-james", { share: "tok_abcdefgh" });
  assert.equal(calls[1].url, `${BASE}/api/v1/galleries/emma-james/favorites?share=tok_abcdefgh`);
  assert.equal(shared.lists[0].shared, true);
});

test("favorites without an email: 401 with reason email", async () => {
  const { fetcher } = fake([{ status: 401, body: { error: "Identify yourself with your email first", reason: "email" } }]);
  const err = await createGalleryApi(BASE, fetcher).favorites("emma-james").catch((e) => e);
  assert.equal(gateReason(err), "email");
});

test("unlock: identify, prerelease, verify-request and verify-confirm bodies", async () => {
  const { calls, fetcher } = fake([
    { body: { ok: true, needsVerification: true } },
    { body: { ok: true } },
    { body: { ok: true, required: true } },
    { body: { ok: true } },
  ]);
  const api = createGalleryApi(BASE, fetcher);
  const id = await api.identify("emma-james", "  emma@example.com ", " Emma ");
  assert.equal(id.needsVerification, true);
  assert.equal(calls[0].url, `${BASE}/api/gallery/emma-james/unlock`);
  assert.equal(calls[0].init.method, "POST");
  assert.equal(headersOf(calls[0])["Content-Type"], "application/json");
  assert.deepEqual(bodyOf(calls[0]), { mode: "identify", email: "emma@example.com", name: "Emma" });
  await api.notifyWhenOpen("emma-james", "emma@example.com", "Emma");
  assert.deepEqual(bodyOf(calls[1]), { mode: "prerelease", email: "emma@example.com", name: "Emma" });
  const req = await api.requestCode("emma-james");
  assert.equal(req.required, true);
  assert.deepEqual(bodyOf(calls[2]), { mode: "verify-request" });
  await api.confirmCode("emma-james", " k7mp-2xq9 ");
  assert.deepEqual(bodyOf(calls[3]), { mode: "verify-confirm", code: "k7mp-2xq9" });
});

test("unlock: a wrong code shows the server's words", async () => {
  const { fetcher } = fake([{ status: 401, body: { error: "That code is not valid or has expired" } }]);
  const err = await createGalleryApi(BASE, fetcher).confirmCode("emma-james", "000000").catch((e) => e);
  assert.equal(err.message, "That code is not valid or has expired");
});

test("createList and toggle use the web gallery calls", async () => {
  const { calls, fetcher } = fake([
    { body: { id: "l9", name: "My Favorites", instructions: "", selectionLimit: null } },
    { body: { favorited: true } },
  ]);
  const api = createGalleryApi(BASE, fetcher);
  const list = await api.createList("emma-james");
  assert.equal(calls[0].url, `${BASE}/api/gallery/emma-james/favorites`);
  assert.deepEqual(bodyOf(calls[0]), {});
  assert.equal(list.id, "l9");
  const t = await api.toggle("l9", "p1");
  assert.equal(calls[1].url, `${BASE}/api/gallery/lists/l9/toggle`);
  assert.deepEqual(bodyOf(calls[1]), { photoId: "p1" });
  assert.equal(t.favorited, true);
});

test("createList: 401 with no reason becomes reason email; needsVerification becomes verify", async () => {
  const a = fake([{ status: 401, body: { error: "Identify yourself first (email required)" } }]);
  const e1 = await createGalleryApi(BASE, a.fetcher).createList("x1").catch((e) => e);
  assert.equal(gateReason(e1), "email");
  assert.equal(e1.message, "Identify yourself first (email required)");
  const b = fake([{ status: 403, body: { error: "Confirm your email to use these favorites", needsVerification: true } }]);
  const e2 = await createGalleryApi(BASE, b.fetcher).createList("x1").catch((e) => e);
  assert.equal(gateReason(e2), "verify");
});

test("toggle: the list limit comes back as the server's sentence", async () => {
  const { fetcher } = fake([{ status: 400, body: { error: "“My Favorites” allows at most 30 selections." } }]);
  const err = await createGalleryApi(BASE, fetcher).toggle("l1", "p1").catch((e) => e);
  assert.equal(err.status, 400);
  assert.equal(err.message, "“My Favorites” allows at most 30 selections.");
});

test("downloads info and the download addresses built from its pattern", async () => {
  const { calls, fetcher } = fake([{ body: DOWNLOADS }]);
  const api = createGalleryApi(BASE, fetcher);
  const info = await api.downloads("emma-james");
  assert.equal(calls[0].url, `${BASE}/api/v1/galleries/emma-james/downloads`);
  assert.equal(info.pin.forWholeGallery, true);
  assert.equal(api.singlePhotoUrl("emma-james", info, { photoId: "p1", size: "web2048" }), `${BASE}/api/download?slug=emma-james&photo=p1&size=web2048&pin=`);
  assert.equal(api.zipUrl("emma-james", info, { size: "original", pin: "12 34", part: 2 }), `${BASE}/api/download?slug=emma-james&all=1&size=original&pin=12%2034&part=2`);
  assert.equal(api.zipUrl("emma-james", info, { size: "original", listId: "l1" }), `${BASE}/api/download?slug=emma-james&list=l1&size=original&pin=`);
  // Without the info the documented pattern is used.
  assert.equal(api.zipUrl("a b", null, { size: "web640" }), `${BASE}/api/download?slug=a%20b&all=1&size=web640&pin=`);
});

test("zip manifest and emailed link: phone agent header and JSON answers", async () => {
  const { calls, fetcher } = fake([
    { body: { total: 248, parts: [{ part: 1, files: 200 }, { part: 2, files: 48 }] } },
    { body: { ok: true, queued: true, token: "abc", link: "/d/abc", email: "emma@example.com" } },
  ]);
  const api = createGalleryApi(BASE, fetcher);
  const m = await api.zipManifest("emma-james", DOWNLOADS, { size: "original", pin: "1234" });
  assert.equal(calls[0].url, `${BASE}/api/download?slug=emma-james&all=1&size=original&pin=1234&manifest=1`);
  assert.equal(headersOf(calls[0])["User-Agent"], PHONE_AGENT);
  assert.equal(m.parts.length, 2);
  const sent = await api.emailZip("emma-james", DOWNLOADS, { size: "original", pin: "1234", to: " emma@example.com " });
  assert.equal(calls[1].url, `${BASE}/api/download?slug=emma-james&all=1&size=original&pin=1234&email=1&to=emma%40example.com`);
  assert.equal(sent.email, "emma@example.com");
});

test("zip manifest errors: wrong PIN and the phone-only rule", async () => {
  const a = fake([{ status: 401, body: { error: "Incorrect download PIN" } }]);
  const e1 = await createGalleryApi(BASE, a.fetcher).zipManifest("x1", null, { size: "original", pin: "0" }).catch((e) => e);
  assert.equal(e1.message, "Incorrect download PIN");
  const b = fake([{ status: 403, body: { error: "Download All is available on a computer.", desktopOnly: true } }]);
  const e2 = await createGalleryApi(BASE, b.fetcher).zipManifest("x1", null, { size: "original" }).catch((e) => e);
  assert.equal(e2.data.desktopOnly, true);
});

test("fetchFile: bytes, filename from the header, cookie sent", async () => {
  const bytes = new Uint8Array([1, 2, 3, 4]).buffer;
  const { calls, fetcher } = fake([{ raw: bytes, headers: { "Content-Type": "image/jpeg", "Content-Disposition": 'attachment; filename="IMG_0001.jpg"' } }]);
  const api = createGalleryApi(BASE, fetcher);
  const f = await api.fetchFile(`${BASE}/api/download?slug=x&photo=p1&size=original&pin=`, "photo.jpg");
  assert.equal(calls[0].init.credentials, "include");
  assert.equal(f.filename, "IMG_0001.jpg");
  assert.equal(f.contentType, "image/jpeg");
  assert.equal(f.bytes.byteLength, 4);
});

test("fetchFile: the server's error and flags come through", async () => {
  const { fetcher } = fake([{ status: 401, body: { error: "Enter your email to download this photo.", needsEmail: true } }]);
  const err = await createGalleryApi(BASE, fetcher).fetchFile(`${BASE}/api/download?x=1`, "a.jpg").catch((e) => e);
  assert.equal(err.message, "Enter your email to download this photo.");
  assert.equal(gateReason(err), "email");
});

test("no connection reads as a plain sentence", async () => {
  const api = createGalleryApi(BASE, async () => {
    throw new TypeError("Network request failed");
  });
  const err = await api.read("x1").catch((e) => e);
  assert.equal(err.status, 0);
  assert.match(err.message, /Can't reach Pixora/);
  const err2 = await api.fetchFile(`${BASE}/x`, "a.jpg").catch((e) => e);
  assert.equal(err2.status, 0);
});

test("helpers: absolute addresses, templates and file names", () => {
  assert.equal(absUrl(BASE, "/api/preview/p1?w=640"), `${BASE}/api/preview/p1?w=640`);
  assert.equal(absUrl(BASE, "https://cdn.example.com/poster.jpg"), "https://cdn.example.com/poster.jpg");
  assert.equal(absUrl(BASE, null), null);
  assert.equal(fillTemplate("/a?x={photoId}&p={pin}", { photoId: "p/1" }), "/a?x=p%2F1&p=");
  assert.equal(filenameFromDisposition('attachment; filename="a/b.jpg"', "x.jpg"), "a_b.jpg");
  assert.equal(filenameFromDisposition("attachment; filename*=UTF-8''caf%C3%A9.jpg", "x.jpg"), "café.jpg");
  assert.equal(filenameFromDisposition(null, "x.jpg"), "x.jpg");
  assert.equal(createGalleryApi(BASE).webUrl("emma-james"), `${BASE}/g/emma-james`);
});

test("downloadTicket posts to the gallery's download-ticket route as a phone", async () => {
  const { calls, fetcher } = fake([{ body: { ticket: "tk.sig", expiresAt: "2026-12-11T18:10:00Z", ttlSeconds: 600 } }]);
  const api = createGalleryApi(BASE, fetcher);
  const t = await api.downloadTicket("emma-james");
  assert.equal(t.ticket, "tk.sig");
  assert.equal(calls[0].url, `${BASE}/api/v1/galleries/emma-james/download-ticket`);
  assert.equal(calls[0].init.method, "POST");
  assert.equal(headersOf(calls[0])["User-Agent"], "PixoraGallery/1.0 (Mobile)");
});
