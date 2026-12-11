import { test } from "node:test";
import assert from "node:assert/strict";
import { isHeic } from "../src/lib/heic";
import { mediaTypeFor } from "../src/lib/media";

test("E05: HEIC is spotted by name or type and refused by the server", () => {
  assert.equal(isHeic({ name: "IMG_0001.HEIC" }), true);
  assert.equal(isHeic({ name: "photo", type: "image/heif" }), true);
  assert.equal(isHeic({ name: "IMG_0001.jpg", type: "image/jpeg" }), false);
  assert.equal(mediaTypeFor("IMG_0001.heic", "image/heic"), null);
  assert.equal(mediaTypeFor("IMG_0001.jpg", "image/jpeg"), "IMAGE");
  for (const raw of ["a.PEF", "b.crw", "c.raw", "d.cr3", "e.dng"]) assert.equal(mediaTypeFor(raw, ""), "RAW");
});
