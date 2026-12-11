/* Pixora Editor service worker (scope /editor).
 *
 * Keeps the editor's app shell on the device so the editor opens offline and
 * starts fast, and updates itself on its own:
 *  - Pages under /editor: network first. A fresh copy is saved on every visit;
 *    the saved copy is used only when the network is down or very slow.
 *  - Built JS/CSS (/_next/static), fonts and Pixora icons: stale while
 *    revalidate (served from the device, refreshed in the background).
 *  - /api, /media, /uploads and anything from another site: never cached.
 * Photos the photographer opens from their own computer never leave the
 * device and are never stored here (they live in memory as blob: URLs).
 */

const VERSION = "v1";
const SHELL = "pixora-editor-shell-" + VERSION;
const STATIC = "pixora-editor-static-" + VERSION;
const KEEP = [SHELL, STATIC];
const STATIC_MAX = 400;
const SLOW_NETWORK_MS = 4000;

const PRECACHE = [
  "/editor",
  "/editor/requirements",
  "/editor-manifest.webmanifest",
  "/brand/pixora-icon-192.png",
  "/brand/pixora-icon-512.png",
  "/editor-icons/maskable-192.png",
  "/editor-icons/maskable-512.png",
  "/fonts/InterTight-Variable-latin.woff2",
  "/fonts/IBMPlexMono-400-latin.woff2",
  "/fonts/IBMPlexMono-500-latin.woff2",
];

function cacheable(res) {
  // Only plain same-origin 200s: a redirect means the page sent us to sign in.
  return res && res.ok && res.status === 200 && res.type === "basic" && !res.redirected;
}

self.addEventListener("install", (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(SHELL);
      await Promise.all(
        PRECACHE.map(async (url) => {
          try {
            const res = await fetch(url, { credentials: "same-origin", cache: "no-cache" });
            if (cacheable(res)) await cache.put(url, res);
          } catch (e) {
            /* offline during install: the page is saved on the next visit */
          }
        })
      );
      await self.skipWaiting();
    })()
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      const names = await caches.keys();
      await Promise.all(
        names.filter((n) => n.indexOf("pixora-editor-") === 0 && KEEP.indexOf(n) < 0).map((n) => caches.delete(n))
      );
      if (self.registration.navigationPreload) {
        try {
          await self.registration.navigationPreload.enable();
        } catch (e) {}
      }
      await self.clients.claim();
    })()
  );
});

self.addEventListener("message", (event) => {
  if (event.data === "skip-waiting") self.skipWaiting();
});

function neverCache(url) {
  return /^\/(api|media|uploads)(\/|$)/.test(url.pathname) || url.pathname === "/editor-sw.js";
}

function isStatic(url) {
  return (
    url.pathname.indexOf("/_next/static/") === 0 ||
    url.pathname.indexOf("/fonts/") === 0 ||
    url.pathname.indexOf("/brand/") === 0 ||
    url.pathname.indexOf("/editor-icons/") === 0 ||
    url.pathname === "/editor-manifest.webmanifest"
  );
}

function isEditorPage(url) {
  return url.pathname === "/editor" || url.pathname.indexOf("/editor/") === 0;
}

async function trim(cacheName, max) {
  const cache = await caches.open(cacheName);
  const keys = await cache.keys();
  for (let i = 0; i < keys.length - max; i++) await cache.delete(keys[i]);
}

async function staleWhileRevalidate(event, request) {
  const cache = await caches.open(STATIC);
  const hit = await cache.match(request);
  const refresh = fetch(request)
    .then(async (res) => {
      if (cacheable(res)) {
        await cache.put(request, res.clone());
        trim(STATIC, STATIC_MAX);
      }
      return res;
    })
    .catch(() => null);
  if (hit) {
    event.waitUntil(refresh);
    return hit;
  }
  const res = await refresh;
  return res || Response.error();
}

async function savedPage(request) {
  const cache = await caches.open(SHELL);
  return (
    (await cache.match(request, { ignoreSearch: true })) ||
    (await cache.match("/editor"))
  );
}

async function networkFirst(event, request) {
  const cache = await caches.open(SHELL);
  const url = new URL(request.url);
  const key = url.origin + url.pathname; // one saved copy per page, query ignored
  const network = (async () => {
    const preload = event.preloadResponse ? await event.preloadResponse.catch(() => null) : null;
    const res = preload || (await fetch(request));
    if (cacheable(res)) await cache.put(key, res.clone());
    return res;
  })();
  event.waitUntil(network.catch(() => null));

  const saved = await savedPage(request);
  if (!saved) {
    try {
      return await network;
    } catch (e) {
      return offlinePage();
    }
  }
  // Network first, but do not leave the photographer staring at a blank
  // window on a very slow connection: after a few seconds use the saved copy.
  const slow = new Promise((resolve) => setTimeout(() => resolve(null), SLOW_NETWORK_MS));
  try {
    const first = await Promise.race([network, slow]);
    return first || saved;
  } catch (e) {
    return saved;
  }
}

function offlinePage() {
  const html =
    '<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">' +
    "<title>Pixora Editor</title>" +
    '<body style="font-family:system-ui,sans-serif;color:#111;background:#fff;padding:32px 20px;max-width:520px;margin:auto">' +
    "<h1 style=\"font-size:24px\">You're offline</h1>" +
    "<p>Open the editor once while you're online and it will work offline after that.</p>" +
    '<p><a href="/editor" style="color:#111">Try again</a></p></body>';
  return new Response(html, { status: 503, headers: { "content-type": "text/html; charset=utf-8" } });
}

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (neverCache(url)) return;
  // App Router data requests (client side navigation) always go to the network.
  if (request.headers.get("RSC") || request.headers.get("Next-Router-State-Tree") || url.searchParams.has("_rsc")) return;
  // Next.js dev server updates (hot reload) are never cached.
  if (url.pathname.indexOf("/_next/webpack-hmr") === 0 || url.pathname.indexOf("/__nextjs") === 0) return;

  if (request.mode === "navigate") {
    if (isEditorPage(url)) event.respondWith(networkFirst(event, request));
    return;
  }
  if (isStatic(url)) event.respondWith(staleWhileRevalidate(event, request));
});
