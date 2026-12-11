// End-to-end checks against a running Pixora server with the demo data seeded.
// Run: BASE=http://127.0.0.1:3100 npm run test:e2e
// Needs: `npm run build`, a database set up with `npm run db:deploy` and `npx prisma db seed`,
// and the server started with `next start` (NODE_ENV=production).
import { test, before } from "node:test";
import assert from "node:assert/strict";

const BASE = process.env.BASE || "http://127.0.0.1:3100";
const EMAIL = process.env.E2E_EMAIL || "demo@pixelset.app";
const PASSWORD = process.env.E2E_PASSWORD || "demo1234";
let cookie = "";

before(async () => {
  const res = await fetch(`${BASE}/api/auth/login`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ email: EMAIL, password: PASSWORD }),
  });
  assert.equal(res.status, 200, "demo sign-in works");
  cookie = (res.headers.get("set-cookie") || "").split(";")[0];
  assert.match(cookie, /^pxl_session=/);
});

test("wrong password is refused", async () => {
  const res = await fetch(`${BASE}/api/auth/login`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ email: EMAIL, password: "not-the-password" }),
  });
  assert.ok(res.status === 400 || res.status === 401, `got ${res.status}`);
});

test("dashboard is closed to signed-out visitors", async () => {
  const res = await fetch(`${BASE}/dashboard`, { redirect: "manual" });
  assert.ok([302, 303, 307, 308].includes(res.status), `got ${res.status}`);
  assert.match(res.headers.get("location") || "", /login/);
});

test("photographer APIs refuse signed-out requests", async () => {
  const calls: [string, string][] = [["POST", "/api/collections"], ["GET", "/api/export"], ["GET", "/api/account/plan"]];
  for (const [method, path] of calls) {
    const res = await fetch(`${BASE}${path}`, { method, headers: { "content-type": "application/json" }, body: method === "GET" ? undefined : "{}" });
    assert.ok([401, 403].includes(res.status), `${path} gave ${res.status}`);
  }
});

test("stored files are not handed out without access", async () => {
  const res = await fetch(`${BASE}/media/uploads/not-a-real-collection/photo.jpg`, { redirect: "manual" });
  assert.ok([403, 404].includes(res.status), `got ${res.status}`);
});

test("password-protected gallery does not show its photos before the password", async () => {
  const res = await fetch(`${BASE}/g/emma-james-wedding`);
  assert.equal(res.status, 200);
  const html = await res.text();
  assert.doesNotMatch(html, /\/media\/uploads\/[^"']+\.(jpe?g|png)/i, "no original photo links in the locked page");
});

test("browser security settings are sent", async () => {
  const res = await fetch(`${BASE}/login`);
  assert.equal(res.headers.get("x-content-type-options"), "nosniff");
  assert.ok(res.headers.get("referrer-policy"));
  assert.equal(res.headers.get("x-frame-options"), "SAMEORIGIN", "sign-in page can't be framed");
  assert.equal(res.headers.get("x-powered-by"), null);
});

test("client gallery and booking pages stay embeddable", async () => {
  const res = await fetch(`${BASE}/g/emma-james-wedding`);
  assert.equal(res.headers.get("x-frame-options"), null);
});

test("every page linked from the dashboard loads", async () => {
  const start = ["/dashboard", "/collections", "/studio", "/store", "/website", "/settings", "/editor", "/mobile-app", "/reports", "/help"];
  const seen = new Set<string>();
  const queue = [...start];
  const broken: string[] = [];
  while (queue.length && seen.size < 400) {
    const path = queue.shift()!;
    if (seen.has(path)) continue;
    seen.add(path);
    const res = await fetch(`${BASE}${path}`, { headers: { cookie }, redirect: "manual" });
    if (res.status >= 400) broken.push(`${res.status} ${path}`);
    if (!(res.headers.get("content-type") || "").includes("html")) continue;
    const html = await res.text();
    for (const m of Array.from(html.matchAll(/href="(\/[^"#?]*)/g))) {
      const u = m[1];
      if (/^\/(_next|api|media|uploads)\b/.test(u) || /logout|download|\.(jpg|png|zip|xml|webmanifest|ico)$/.test(u)) continue;
      if (!seen.has(u)) queue.push(u);
    }
  }
  assert.ok(seen.size > 50, `only reached ${seen.size} pages`);
  assert.deepEqual(broken, [], `broken pages: ${broken.join(", ")}`);
});

test("every dashboard area is closed to signed-out visitors", async () => {
  for (const path of ["/collections", "/studio", "/studio/settings", "/store", "/website", "/settings", "/mobile-app"]) {
    const res = await fetch(`${BASE}${path}`, { redirect: "manual" });
    assert.ok([302, 303, 307, 308].includes(res.status), `${path} got ${res.status}`);
  }
});

test("sidebar areas have a phone menu", async () => {
  for (const path of ["/collections", "/studio", "/website"]) {
    const html = await (await fetch(`${BASE}${path}`, { headers: { cookie } })).text();
    assert.match(html, /aria-controls="dashboard-drawer"/, `${path} has the menu button`);
    assert.match(html, /id="dashboard-drawer"/, `${path} has the drawer`);
  }
});

test("website templates show Pixora's own names", async () => {
  const html = await (await fetch(`${BASE}/website/design`, { headers: { cookie } })).text();
  for (const name of ["Shutter", "Lumen", "Halide", "Golden Hour"]) assert.ok(html.includes(name), `${name} shown`);
});

test("gallery phone app loads and can be installed", async () => {
  const page = await fetch(`${BASE}/app/emma-james`);
  assert.equal(page.status, 200);
  const html = await page.text();
  assert.match(html, /<link rel="manifest" href="\/app\/emma-james\/manifest.webmanifest"/);
  const manifest = await (await fetch(`${BASE}/app/emma-james/manifest.webmanifest`)).json();
  assert.equal(manifest.display, "standalone");
  for (const icon of manifest.icons) {
    const res = await fetch(`${BASE}${icon.src}`);
    assert.equal(res.status, 200, icon.src);
    assert.equal(res.headers.get("content-type"), "image/png");
  }
  assert.equal((await fetch(`${BASE}/app/not-a-real-app`)).status, 404);
});
