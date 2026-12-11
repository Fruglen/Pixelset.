import { test } from "node:test";
import assert from "node:assert/strict";
import {
  formatRenditions,
  neededRenditions,
  parseRange,
  parseRenditions,
  qualityOptions,
  resolveQuality,
  signedFilmUrl,
  verifyFilmSignature,
} from "../src/lib/video-stream";
import { startingQuality } from "../src/app/g/[slug]/gallery-extras";

// G12: film playback (quality switch, cookie-free links for AirPlay/Chromecast)

function sigParts(url: string) {
  const u = new URL(url, "http://x");
  return { q: u.searchParams.get("q")!, exp: Number(u.searchParams.get("exp")), sig: u.searchParams.get("sig")! };
}

test("signed film links verify for the same film and quality only", () => {
  const now = Date.UTC(2026, 11, 11, 12);
  const url = signedFilmUrl("film1", "720", now);
  assert.match(url, /^\/api\/video\/film1\?/);
  const { exp, sig } = sigParts(url);
  assert.equal(verifyFilmSignature("film1", "720", exp, sig, now), true);
  assert.equal(verifyFilmSignature("film2", "720", exp, sig, now), false);
  assert.equal(verifyFilmSignature("film1", "orig", exp, sig, now), false);
  assert.equal(verifyFilmSignature("film1", "720", exp + 1, sig, now), false);
});

test("signed film links stop working after they expire", () => {
  const now = Date.UTC(2026, 11, 11, 12);
  const { exp, sig } = sigParts(signedFilmUrl("film1", "orig", now, 60));
  assert.equal(verifyFilmSignature("film1", "orig", exp, sig, now + 59_000), true);
  assert.equal(verifyFilmSignature("film1", "orig", exp, sig, now + 61_000), false);
});

test("copies are built only below the film's own size", () => {
  assert.deepEqual(neededRenditions(3840, 2160), [1080, 720]);
  assert.deepEqual(neededRenditions(1920, 1080), [720]);
  assert.deepEqual(neededRenditions(1080, 1920), [720]); // vertical film: short edge counts
  assert.deepEqual(neededRenditions(1280, 720), []);
  assert.deepEqual(parseRenditions(formatRenditions([720, 1080, 720])), [1080, 720]);
});

test("quality choices list the stored file first, then ready copies", () => {
  const film = { width: 3840, height: 2160, renditions: "1080,720" };
  assert.deepEqual(
    qualityOptions(film, true).map((o) => o.q),
    ["orig", "1080", "720"]
  );
  assert.equal(qualityOptions(film, true)[0].label, "4K");
  assert.deepEqual(qualityOptions({ width: 1920, height: 1080, renditions: "" }, true).map((o) => o.q), ["orig"]);
});

test("a quality that is not ready yet falls back to the stored file", () => {
  const film = { width: 1920, height: 1080, renditions: "" };
  assert.deepEqual(resolveQuality("720", film, true), { kind: "original" });
  assert.deepEqual(resolveQuality("720", { ...film, renditions: "720" }, true), { kind: "rendition", height: 720 });
});

test("byte ranges for seeking", () => {
  assert.deepEqual(parseRange("bytes=0-99", 1000), { start: 0, end: 99 });
  assert.deepEqual(parseRange("bytes=900-", 1000), { start: 900, end: 999 });
  assert.deepEqual(parseRange("bytes=-100", 1000), { start: 900, end: 999 });
  assert.equal(parseRange("bytes=2000-", 1000), "invalid");
  assert.equal(parseRange(null, 1000), null);
});

test("films start in the saved quality, or the data saver on a metered phone", () => {
  const sources = [
    { q: "orig", label: "1080p HD", url: "a" },
    { q: "720", label: "720p Data saver", url: "b" },
  ];
  assert.equal(startingQuality(sources, null, false), "orig");
  assert.equal(startingQuality(sources, null, true), "720");
  assert.equal(startingQuality(sources, "720", false), "720");
  assert.equal(startingQuality(sources, "1080", false), "orig"); // saved choice this film lacks
  assert.equal(startingQuality([], null, true), "");
});

// ---------- TV mode slideshow ----------
import { DEFAULT_SLIDE_SPEED, SLIDE_SPEEDS, slidesToPreload, stepSlideSpeed, wrapSlide } from "../src/lib/tv-slides";

test("TV slideshow wraps both ways and preloads the next photos", () => {
  assert.equal(wrapSlide(4, 1, 5), 0);
  assert.equal(wrapSlide(0, -1, 5), 4);
  assert.equal(wrapSlide(2, 1, 0), 0);
  assert.deepEqual(slidesToPreload(4, 5), [0, 1]);
  assert.deepEqual(slidesToPreload(0, 2), [1]);
  assert.deepEqual(slidesToPreload(0, 1), []);
});

test("TV slideshow speed steps stay inside the list", () => {
  assert.equal(stepSlideSpeed(DEFAULT_SLIDE_SPEED, -1), 3);
  assert.equal(stepSlideSpeed(3, -1), 3);
  assert.equal(stepSlideSpeed(SLIDE_SPEEDS[SLIDE_SPEEDS.length - 1], 1), 12);
  assert.equal(stepSlideSpeed(7, 1), 8);
});
