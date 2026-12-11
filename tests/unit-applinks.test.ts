// Gallery links opening in the phone app: the two files Apple and Google read.
// Run: node --import tsx --test tests/unit-applinks.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { androidAssetLinks, appleAppSiteAssociation } from "../src/lib/app-links";

test("app links stay off until the developer account keys are set", () => {
  assert.equal(appleAppSiteAssociation({}), null);
  assert.equal(appleAppSiteAssociation({ APPLE_TEAM_ID: "short" }), null);
  assert.equal(androidAssetLinks({}), null);
  assert.equal(androidAssetLinks({ ANDROID_CERT_SHA256: "not-a-print" }), null);
});

test("apple-app-site-association covers /g/ links for the gallery app", () => {
  const a = appleAppSiteAssociation({ APPLE_TEAM_ID: "abcde12345" })!;
  assert.deepEqual(a.applinks.details[0].appIDs, ["ABCDE12345.com.pixora.gallery"]);
  assert.equal(a.applinks.details[0].components[0]["/"], "/g/*");
  const b = appleAppSiteAssociation({ APPLE_TEAM_ID: "ABCDE12345", PIXORA_GALLERY_IOS_ID: "com.example.gal" })!;
  assert.deepEqual(b.applinks.details[0].appIDs, ["ABCDE12345.com.example.gal"]);
});

test("assetlinks.json lists every valid signing print", () => {
  const p = Array.from({ length: 32 }, () => "AB").join(":");
  const q = Array.from({ length: 32 }, () => "0c").join(":");
  const a = androidAssetLinks({ ANDROID_CERT_SHA256: `${p}, junk ,${q}` })!;
  assert.equal(a[0].target.package_name, "com.pixora.gallery");
  assert.deepEqual(a[0].target.sha256_cert_fingerprints, [p, q.toUpperCase()]);
  assert.deepEqual(a[0].relation, ["delegate_permission/common.handle_all_urls"]);
});
