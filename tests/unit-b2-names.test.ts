import { test } from "node:test";
import assert from "node:assert/strict";
import { b2Setting, b2Missing } from "../src/lib/storage";

test("B2 settings are read under the app's names first", () => {
  const env = { B2_BUCKET: "a", B2_BUCKET_NAME: "b", B2_ENDPOINT: "s3.us-east-005.backblazeb2.com", B2_KEY_ID: "k", B2_APP_KEY: "s" };
  assert.equal(b2Setting("bucket", env), "a");
  assert.deepEqual(b2Missing(env), []);
});

test("B2 settings also work under Backblaze's own names", () => {
  const env = { B2_BUCKET_NAME: "photos", B2_S3_ENDPOINT: "https://s3.us-west-004.backblazeb2.com", B2_APPLICATION_KEY_ID: "kid", B2_APPLICATION_KEY: "secret" };
  assert.equal(b2Setting("bucket", env), "photos");
  assert.equal(b2Setting("keyId", env), "kid");
  assert.equal(b2Setting("appKey", env), "secret");
  assert.deepEqual(b2Missing(env), []);
});

test("missing settings are named, never their values", () => {
  assert.deepEqual(b2Missing({ B2_BUCKET: "x", B2_KEY_ID: " " }), ["B2_ENDPOINT", "B2_KEY_ID", "B2_APP_KEY"]);
});
