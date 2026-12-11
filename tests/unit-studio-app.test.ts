// Mobile Gallery App builder rules (A02, A05, A06, A09, A10, A11). No database needed.
// Run: node --import tsx --test tests/unit-studio-app.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  MAX_APP_PHOTOS,
  brandingVisible,
  cnameTargetFromBase,
  dnsRecordFor,
  domainCandidates,
  isOption,
  normalizeCtaUrl,
  normalizeSocialLink,
  parseAppSettings,
  parseCoverStyle,
  parseLayout,
  parsePhotoIds,
  parseSocial,
  parseTheme,
  pickCover,
  selectAppPhotos,
  validateAppDomain,
  validateCta,
  validatePhotoSelection,
  validateSocial,
} from "../src/lib/mobile-app-design";

const photos = (n: number) => Array.from({ length: n }, (_, i) => ({ id: `p${i + 1}` }));

// ---------------------------------------------------------------- A02

test("A02: empty selection shows the whole collection, capped at 200", () => {
  assert.equal(selectAppPhotos(photos(5), "").length, 5);
  const big = selectAppPhotos(photos(250), "");
  assert.equal(big.length, MAX_APP_PHOTOS);
  assert.equal(big[0].id, "p1");
  assert.equal(big[199].id, "p200");
});

test("A02: chosen photos keep the photographer's order and skip gone photos", () => {
  const out = selectAppPhotos(photos(10), JSON.stringify(["p7", "p2", "gone", "p9", "p2"]));
  assert.deepEqual(out.map((p) => p.id), ["p7", "p2", "p9"]);
});

test("A02: a stored list longer than 200 is still cut at 200", () => {
  const all = photos(300);
  const ids = all.map((p) => p.id).reverse();
  const out = selectAppPhotos(all, JSON.stringify(ids));
  assert.equal(out.length, 200);
  assert.equal(out[0].id, "p300");
});

test("A02: bad stored JSON falls back to the whole collection", () => {
  assert.equal(parsePhotoIds("not json"), null);
  assert.equal(parsePhotoIds('{"a":1}'), null);
  assert.equal(selectAppPhotos(photos(3), "{oops").length, 3);
});

test("A02: server check enforces the 200 cap and collection ownership", () => {
  const allowed = photos(300).map((p) => p.id);
  assert.deepEqual(validatePhotoSelection(null, allowed), { ok: true, json: "" });
  const ok = validatePhotoSelection(["p3", "p1", "p3"], allowed);
  assert.ok(ok.ok);
  if (ok.ok) assert.equal(ok.json, '["p3","p1"]');
  const tooMany = validatePhotoSelection(allowed.slice(0, 201), allowed);
  assert.equal(tooMany.ok, false);
  assert.ok(validatePhotoSelection(allowed.slice(0, 200), allowed).ok);
  const foreign = validatePhotoSelection(["p1", "other-app-photo"], allowed);
  assert.equal(foreign.ok, false);
  if (!foreign.ok) assert.match(foreign.error, /not in this gallery/);
  assert.equal(validatePhotoSelection([], allowed).ok, false);
  assert.equal(validatePhotoSelection("p1", allowed).ok, false);
  assert.equal(validatePhotoSelection([1, 2], allowed).ok, false);
});

// ---------------------------------------------------------------- A05 / A06

test("A05/A06: options parse with safe defaults", () => {
  assert.equal(parseLayout("masonry"), "MASONRY");
  assert.equal(parseLayout("CAROUSEL"), "GRID");
  assert.equal(parseTheme(undefined), "LIGHT");
  assert.equal(parseTheme("WARM"), "WARM");
  assert.equal(parseCoverStyle("TEXT"), "MINIMAL");
  assert.equal(parseCoverStyle("nope"), "FULL");
  assert.ok(isOption("coverStyle", "FRAMED"));
  assert.ok(!isOption("layout", "grid"));
  assert.ok(!isOption("theme", 3));
});

test("A06: cover pick prefers the app's photo, then the gallery cover, then the first photo", () => {
  const ps = photos(4);
  assert.equal(pickCover(ps, "p3", "p2")?.id, "p3");
  assert.equal(pickCover(ps, "", "p2")?.id, "p2");
  assert.equal(pickCover(ps, "deleted", null)?.id, "p1");
  assert.equal(pickCover([], "p1", "p2"), undefined);
});

test("settings parse fills every default from an empty row", () => {
  const s = parseAppSettings({});
  assert.equal(s.layout, "GRID");
  assert.equal(s.theme, "LIGHT");
  assert.equal(s.fontStyle, "CLASSIC");
  assert.equal(s.coverStyle, "FULL");
  assert.equal(s.showBranding, true);
  assert.equal(s.photoIds, null);
  assert.equal(s.customDomain, "");
  assert.equal(s.social.instagram, "");
  const t = parseAppSettings({ layout: "STORY", theme: "DARK", socialJson: "{bad", ctaLabel: "Book", ctaUrl: "javascript:alert(1)", showBranding: false });
  assert.equal(t.layout, "STORY");
  assert.equal(t.theme, "DARK");
  assert.equal(t.social.website, "");
  assert.equal(t.ctaUrl, "", "an unsafe stored link is never rendered");
  assert.equal(t.showBranding, false);
});

// ---------------------------------------------------------------- A09

test("A09: call to action links allow https, mailto and tel only", () => {
  assert.deepEqual(normalizeCtaUrl("https://studio.com/book"), { ok: true, url: "https://studio.com/book" });
  assert.deepEqual(normalizeCtaUrl("studio.com/book"), { ok: true, url: "https://studio.com/book" });
  assert.deepEqual(normalizeCtaUrl("hello@studio.com"), { ok: true, url: "mailto:hello@studio.com" });
  assert.deepEqual(normalizeCtaUrl("mailto:hello@studio.com"), { ok: true, url: "mailto:hello@studio.com" });
  assert.deepEqual(normalizeCtaUrl("tel:+1 (469) 555-0100"), { ok: true, url: "tel:+14695550100" });
  assert.deepEqual(normalizeCtaUrl("+1 469 555 0100"), { ok: true, url: "tel:+14695550100" });
  assert.equal(normalizeCtaUrl("http://studio.com").ok, false);
  assert.equal(normalizeCtaUrl("javascript:alert(1)").ok, false);
  assert.equal(normalizeCtaUrl("data:text/html,hi").ok, false);
  assert.equal(normalizeCtaUrl("ftp://studio.com").ok, false);
  assert.equal(normalizeCtaUrl("https://user:pw@studio.com").ok, false);
  assert.equal(normalizeCtaUrl("mailto:not-an-email").ok, false);
  assert.equal(normalizeCtaUrl("localhost").ok, false);
});

test("A09: label and link go together", () => {
  assert.deepEqual(validateCta("", ""), { ok: true, label: "", url: "" });
  assert.equal(validateCta("Book now", "").ok, false);
  assert.equal(validateCta("", "https://a.com").ok, false);
  assert.equal(validateCta("x".repeat(41), "https://a.com").ok, false);
  assert.deepEqual(validateCta("  Book   your next session ", "studio.com"), { ok: true, label: "Book your next session", url: "https://studio.com/" });
});

// ---------------------------------------------------------------- A10

test("A10: handles and profile links become clean https links", () => {
  assert.deepEqual(normalizeSocialLink("instagram", "@light.studio"), { ok: true, url: "https://www.instagram.com/light.studio" });
  assert.deepEqual(normalizeSocialLink("instagram", "instagram.com/light.studio"), { ok: true, url: "https://instagram.com/light.studio" });
  assert.deepEqual(normalizeSocialLink("tiktok", "lightstudio"), { ok: true, url: "https://www.tiktok.com/@lightstudio" });
  assert.deepEqual(normalizeSocialLink("youtube", "https://youtube.com/@light"), { ok: true, url: "https://youtube.com/@light" });
  assert.deepEqual(normalizeSocialLink("facebook", "http://m.facebook.com/light"), { ok: true, url: "https://m.facebook.com/light" });
  assert.equal(normalizeSocialLink("instagram", "https://evil.com/light").ok, false);
  assert.equal(normalizeSocialLink("pinterest", "https://pinterest.com/").ok, false);
  assert.equal(normalizeSocialLink("instagram", "javascript:alert(1)").ok, false);
  assert.equal(normalizeSocialLink("instagram", "two words").ok, false);
  assert.deepEqual(normalizeSocialLink("website", "lightstudio.com"), { ok: true, url: "https://lightstudio.com/" });
  assert.equal(normalizeSocialLink("website", "hello@lightstudio.com").ok, false);
  assert.deepEqual(normalizeSocialLink("youtube", ""), { ok: true, url: "" });
});

test("A10: social JSON is validated as a whole and parsed safely", () => {
  const ok = validateSocial({ instagram: "@a", website: "a.com", extra: "dropped" });
  assert.ok(ok.ok);
  if (ok.ok) {
    assert.equal(ok.links.instagram, "https://www.instagram.com/a");
    assert.equal(ok.links.facebook, "");
    assert.ok(!("extra" in JSON.parse(ok.json)));
  }
  assert.equal(validateSocial({ tiktok: 5 }).ok, false);
  assert.equal(validateSocial("x").ok, false);
  assert.equal(validateSocial({ facebook: "https://evil.com/x" }).ok, false);
  assert.deepEqual(parseSocial('{"instagram":"https://instagram.com/a","youtube":7}').youtube, "");
  assert.equal(parseSocial("[1,2]").instagram, "");
});

// ---------------------------------------------------------------- A11

test("A11: custom domains are normalised and checked", () => {
  const opts = { rootDomain: "mypixora.com", appHost: "app.mypixora.com" };
  assert.deepEqual(validateAppDomain("  HTTPS://App.TheirStudio.com/path ", opts), { ok: true, domain: "app.theirstudio.com" });
  assert.deepEqual(validateAppDomain("app.theirstudio.com.", opts), { ok: true, domain: "app.theirstudio.com" });
  assert.deepEqual(validateAppDomain("", opts), { ok: true, domain: "" });
  assert.equal(validateAppDomain("not a domain", opts).ok, false);
  assert.equal(validateAppDomain("x.mypixora.com", opts).ok, false);
  assert.equal(validateAppDomain("mypixora.com", opts).ok, false);
  assert.equal(validateAppDomain(42, opts).ok, false);
  assert.deepEqual(domainCandidates("www.studio.com"), ["www.studio.com", "studio.com"]);
  assert.deepEqual(domainCandidates("App.Studio.com:443"), ["app.studio.com", "www.app.studio.com"]);
  assert.deepEqual(domainCandidates(""), []);
});

test("A11: DNS record points at the Pixora host from APP_URL", () => {
  assert.equal(cnameTargetFromBase("https://app.mypixora.com"), "app.mypixora.com");
  assert.equal(cnameTargetFromBase("garbage"), "");
  assert.deepEqual(dnsRecordFor("app.theirstudio.com", "app.mypixora.com"), { type: "CNAME", name: "app", value: "app.mypixora.com" });
  assert.equal(dnsRecordFor("photos.app.theirstudio.com", "x").name, "photos.app");
  assert.equal(dnsRecordFor("theirstudio.com", "x").name, "@");
});

test("A11: Made with Pixora shows on free plans and hides only when a paid user switches it off", () => {
  assert.equal(brandingVisible(false, false), true);
  assert.equal(brandingVisible(false, true), true);
  assert.equal(brandingVisible(true, true), true);
  assert.equal(brandingVisible(true, false), false);
});
