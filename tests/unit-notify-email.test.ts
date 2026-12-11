import test from "node:test";
import assert from "node:assert/strict";
import { emailKeyForKind, galleryKeyForActivity, wantsEmail, wantsGalleryEmail } from "../src/lib/notify-email";

test("bell kinds map to the Settings > Notifications email toggles", () => {
  assert.equal(emailKeyForKind("ORDER"), "newOrder");
  assert.equal(emailKeyForKind("MESSAGE"), "newMessage");
  assert.equal(emailKeyForKind("FORM_SUBMISSION"), "newMessage");
  assert.equal(emailKeyForKind("CONTRACT_SIGNED"), "contractCompleted");
  assert.equal(emailKeyForKind("QUESTIONNAIRE_COMPLETED"), "questionnaireCompleted");
  assert.equal(emailKeyForKind("BOOKING"), "newBooking");
  assert.equal(emailKeyForKind("INVOICE_OVERDUE"), "invoiceOverdue");
  assert.equal(emailKeyForKind("SYSTEM"), null);
});

test("gallery activity maps to the gallery Email On toggles", () => {
  assert.equal(galleryKeyForActivity("COMMENT"), "newComment");
  assert.equal(galleryKeyForActivity("FAVORITE"), "newFavorite");
  assert.equal(galleryKeyForActivity("DOWNLOAD"), "newDownload");
  assert.equal(galleryKeyForActivity("DOWNLOAD_ALL"), "newDownload");
  assert.equal(galleryKeyForActivity("EMAIL_REGISTRATION"), "newRegistration");
  assert.equal(galleryKeyForActivity("UNFAVORITE"), null);
});

test("toggles default on and switching one off stops only that email", () => {
  assert.equal(wantsEmail(null, "BOOKING"), true);
  assert.equal(wantsEmail({ email: { newBooking: false } }, "BOOKING"), false);
  assert.equal(wantsEmail({ email: { newBooking: false } }, "ORDER"), true);
  assert.equal(wantsEmail(null, "SYSTEM"), false);
  assert.equal(wantsGalleryEmail(undefined, "FAVORITE"), true);
  assert.equal(wantsGalleryEmail({ gallery: { newFavorite: false } }, "FAVORITE"), false);
  assert.equal(wantsGalleryEmail({ gallery: { newFavorite: false } }, "COMMENT"), true);
});
