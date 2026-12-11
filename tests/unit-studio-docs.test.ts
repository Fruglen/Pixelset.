// Unit tests for Studio Manager documents: quote quantities (M50), question
// fields (M52), contract fields and signing (M58, M59), document variables (M60).
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  answerFormatError,
  answersAsText,
  formatAnswer,
  normalizeQuestionFields,
  parseQuestionFields,
  validateAnswers,
  type QuestionField,
} from "../src/lib/form-fields";
import {
  applyQuantities,
  itemsJsonWithQuantities,
  normalizeQuoteItemsJson,
  parseQuantities,
  parseQuoteItemsWithQty,
  quoteTotals,
  validateQuoteQuantities,
} from "../src/lib/quote-qty";
import {
  contractDisplayStatus,
  initialFieldValues,
  missingRequiredFields,
  normalizeContractFields,
  renderContractText,
  signingState,
  splitContractBody,
  validateFieldValues,
  type ContractField,
} from "../src/lib/contract-docs";
import { addressLine, customVariableContext, normalizeCustomVariables, unresolvedVariables, variableKeyFrom } from "../src/lib/contract-vars";
import { SMART_FIELDS, renderSmartFields, selectedQuoteItems } from "../src/lib/studio";

// ---------------------------------------------------------------- M52 question fields

const Q: QuestionField[] = [
  { id: "intro", type: "explanation", label: "Before you start", options: "", required: false, description: "Takes 2 minutes" },
  { id: "name", type: "text", label: "Partner name", options: "", required: true },
  { id: "mail", type: "email", label: "Planner email", options: "", required: false },
  { id: "tel", type: "phone", label: "Day-of phone", options: "", required: false },
  { id: "guests", type: "number", label: "Guests", options: "", required: false },
  { id: "when", type: "datetime", label: "Ceremony", options: "", required: false },
  { id: "day", type: "date", label: "Date", options: "", required: false },
  { id: "style", type: "choice", label: "Style", options: "Classic, Candid", required: false },
  { id: "shots", type: "checkboxes", label: "Must-have shots", options: "Rings, First look, Exit", required: true },
];

test("M52 required questions are enforced, explanations never are", () => {
  const r = validateAnswers(Q, { shots: "Rings" });
  assert.equal(r.ok, false);
  if (!r.ok) {
    assert.equal(r.fieldId, "name");
    assert.match(r.error, /Partner name/);
  }
  const ok = validateAnswers(Q, { name: "Sam", shots: ["Rings", "Exit"], intro: "ignored" });
  assert.equal(ok.ok, true);
  if (ok.ok) {
    assert.deepEqual(ok.answers, { name: "Sam", shots: "Rings, Exit" });
    assert.equal("intro" in ok.answers, false);
  }
});

test("M52 answer formats are checked per type", () => {
  const f = (id: string) => Q.find((x) => x.id === id)!;
  assert.equal(answerFormatError(f("mail"), "planner@example.com"), "");
  assert.notEqual(answerFormatError(f("mail"), "not-an-email"), "");
  assert.equal(answerFormatError(f("tel"), "+1 (512) 555-0100"), "");
  assert.notEqual(answerFormatError(f("tel"), "12"), "");
  assert.equal(answerFormatError(f("guests"), "120"), "");
  assert.equal(answerFormatError(f("guests"), "-2.5"), "");
  assert.notEqual(answerFormatError(f("guests"), "lots"), "");
  assert.equal(answerFormatError(f("when"), "2027-06-05T16:30"), "");
  assert.notEqual(answerFormatError(f("when"), "2027-06-05"), "");
  assert.notEqual(answerFormatError(f("day"), "2027-02-30"), "");
  assert.notEqual(answerFormatError(f("style"), "Moody"), "");
  assert.notEqual(answerFormatError(f("shots"), "Rings, Cake"), "");
  const bad = validateAnswers(Q, { name: "Sam", shots: "Rings", mail: "nope" });
  assert.equal(bad.ok, false);
  if (!bad.ok) assert.equal(bad.fieldId, "mail");
});

test("M52 drafts skip required and format checks but still drop unknown keys", () => {
  const r = validateAnswers(Q, { mail: "half@", other: "x" }, { draft: true });
  assert.equal(r.ok, true);
  if (r.ok) assert.deepEqual(r.answers, { mail: "half@" });
});

test("M52 builder normalisation keeps new types and drops empty questions", () => {
  const out = normalizeQuestionFields([
    { id: "a", type: "checkboxes", label: " Pick ", options: "A, B", required: true },
    { id: "b", type: "explanation", label: "", description: "Read me", required: true },
    { id: "c", type: "bogus", label: "Falls back" },
    { id: "d", type: "text", label: "   " },
  ]);
  assert.deepEqual(
    out.map((f) => [f.id, f.type, f.required]),
    [
      ["a", "checkboxes", true],
      ["b", "explanation", false],
      ["c", "text", false],
    ]
  );
  assert.equal(parseQuestionFields(JSON.stringify(out)).length, 3);
  assert.deepEqual(parseQuestionFields("not json"), []);
});

test("M52 answers read nicely in the inbox", () => {
  assert.equal(formatAnswer({ type: "datetime" }, "2027-06-05T16:30"), "Jun 5, 2027, 4:30 PM");
  assert.equal(formatAnswer({ type: "date" }, "2027-01-09"), "Jan 9, 2027");
  assert.equal(answersAsText(Q, { name: "Sam", shots: "Rings" }), "Partner name\nSam\n\nMust-have shots\nRings");
});

// ---------------------------------------------------------------- M50 quote quantities

const ITEMS = JSON.stringify([
  { description: "Coverage", qty: 1, unitCents: 200000, kind: "fixed" },
  { description: "Prints", qty: 2, unitCents: 1500, kind: "fixed", qtyAdjustable: true, minQty: 1, maxQty: 20 },
  { description: "Album", qty: 1, unitCents: 50000, kind: "optional", qtyAdjustable: true, minQty: 1, maxQty: 3 },
]);

test("M50 quantity rules survive save and clamp the default", () => {
  const saved = normalizeQuoteItemsJson([
    { description: "Prints", qty: 50, unitCents: 100, kind: "fixed", qtyAdjustable: true, minQty: 5, maxQty: 10 },
    { description: "Plain", qty: 1, unitCents: 100, kind: "fixed", qtyAdjustable: false, minQty: 3 },
  ]);
  const items = parseQuoteItemsWithQty(saved);
  assert.equal(items[0].qtyAdjustable, true);
  assert.equal(items[0].qty, 10);
  assert.equal(items[0].minQty, 5);
  assert.equal(items[1].qtyAdjustable, false);
  assert.equal("minQty" in JSON.parse(saved)[1], false);
});

test("M50 client quantities are validated against min and max", () => {
  const items = parseQuoteItemsWithQty(ITEMS);
  const ok = validateQuoteQuantities(items, { 1: 6, 0: 99 });
  assert.equal(ok.ok, true);
  if (ok.ok) assert.deepEqual(ok.quantities, { 1: 6, 2: 1 }); // item 0 is not adjustable, ignored
  assert.equal(validateQuoteQuantities(items, { 1: 21 }).ok, false);
  assert.equal(validateQuoteQuantities(items, { 2: 0 }).ok, false);
  assert.equal(validateQuoteQuantities(items, { 1: 2.5 }).ok, false);
});

test("M50 totals update with chosen quantities and selection", () => {
  // Coverage 2000 + 6 prints x 15 + 2 albums x 500, 10% off, 8% tax
  const t = quoteTotals(ITEMS, [0, 1, 2], { 1: 6, 2: 2 }, 8, "PERCENT", 10);
  assert.equal(t.subtotal, 200000 + 9000 + 100000);
  assert.equal(t.discount, 30900);
  assert.equal(t.tax, Math.round((309000 - 30900) * 0.08));
  assert.equal(t.total, 309000 - 30900 + t.tax);
  // Album not chosen: its quantity does not count
  assert.equal(quoteTotals(ITEMS, [0, 1], { 1: 6, 2: 3 }, 0, "NONE", 0).total, 209000);
});

test("M50 chosen quantities carry into the invoice items", () => {
  const json = itemsJsonWithQuantities(ITEMS, JSON.stringify({ 1: 7 }));
  const items = parseQuoteItemsWithQty(json);
  const lines = selectedQuoteItems(items, [0, 1]);
  assert.deepEqual(
    lines.map((l) => [l.description, l.qty]),
    [
      ["Coverage", 1],
      ["Prints", 7],
    ]
  );
  assert.equal(itemsJsonWithQuantities(ITEMS, ""), ITEMS);
  assert.deepEqual(parseQuantities('{"1":"3","x":2}'), { 1: 3 });
  assert.equal(applyQuantities(parseQuoteItemsWithQty(ITEMS), { 1: 500 })[1].qty, 20);
});

// ---------------------------------------------------------------- M59 contract fields

const CF: ContractField[] = normalizeContractFields([
  { id: "guests", label: "Number of guests", type: "text", required: true, signer: "CLIENT" },
  { id: "init", label: "Initials, cancellation clause", type: "initials", required: true, signer: "CLIENT" },
  { id: "photo", label: "Photo release", type: "checkbox", required: false, signer: "CLIENT", defaultValue: "yes" },
  { id: "deposit", label: "Deposit received on", type: "date", required: true, signer: "BUSINESS" },
]);

test("M59 field definitions are cleaned", () => {
  const f = normalizeContractFields([{ label: "No id", type: "weird", signer: "x" }, { label: "" }]);
  assert.equal(f.length, 1);
  assert.equal(f[0].type, "text");
  assert.equal(f[0].signer, "CLIENT");
  assert.match(f[0].id, /^[A-Za-z0-9_-]+$/);
});

test("M59 required client fields block signing; business fields are untouched", () => {
  const missing = validateFieldValues(CF, "CLIENT", { guests: "80" }, {});
  assert.equal(missing.ok, false);
  if (!missing.ok) assert.equal(missing.fieldId, "init");
  const ok = validateFieldValues(CF, "CLIENT", { guests: "80", init: "jd", deposit: "2020-01-01" }, { deposit: "2027-01-02" });
  assert.equal(ok.ok, true);
  if (ok.ok) assert.deepEqual(ok.values, { guests: "80", init: "jd", photo: "yes", deposit: "2027-01-02" });
  assert.equal(validateFieldValues(CF, "CLIENT", { guests: "80", init: "12" }, {}).ok, false);
  const biz = validateFieldValues(CF, "BUSINESS", { deposit: "2027-13-01" }, {});
  assert.equal(biz.ok, false);
  const partial = validateFieldValues(CF, "BUSINESS", {}, {}, { enforceRequired: false });
  assert.equal(partial.ok, true);
  assert.deepEqual(missingRequiredFields(CF, "BUSINESS", {}).map((f) => f.id), ["deposit"]);
  assert.deepEqual(initialFieldValues(CF, {}), { photo: "yes" });
});

test("M59 filled values render in the final contract", () => {
  const body = "Guests: {{field:guests}}\n{{field:photo}}\nInitials {{field:init}} {{field:nope}}";
  const { segments, unplaced } = splitContractBody(body, CF);
  assert.equal(segments.filter((s) => s.kind === "field").length, 3);
  assert.deepEqual(unplaced.map((f) => f.id), ["deposit"]);
  assert.equal(renderContractText(body, CF, { guests: "80", photo: "yes" }), "Guests: 80\n☑ Photo release\nInitials ________ {{field:nope}}");
});

// ---------------------------------------------------------------- M58 signing completeness

const base = {
  status: "SENT",
  signedAt: null as Date | null,
  secondSignerEmail: "",
  secondSignedAt: null as Date | null,
  requireBusinessSignature: true,
  businessSignedAt: null as Date | null,
  expiresAt: null,
  scheduledSendAt: null,
};

test("M58 a contract is fully signed only when every required signer signed", () => {
  const now = new Date();
  assert.deepEqual(signingState(base).waitingOn, ["CLIENT", "BUSINESS"]);
  assert.equal(signingState({ ...base, signedAt: now }).complete, false);
  assert.equal(contractDisplayStatus({ ...base, signedAt: now }), "AWAITING_BUSINESS");
  assert.equal(signingState({ ...base, signedAt: now, businessSignedAt: now }).complete, true);
  assert.equal(contractDisplayStatus({ ...base, status: "SIGNED", signedAt: now, businessSignedAt: now }), "SIGNED");
  // business pre-signed, client still to sign
  assert.equal(contractDisplayStatus({ ...base, businessSignedAt: now }), "SENT");
  // second signer and business both required
  const both = { ...base, secondSignerEmail: "p@example.com", signedAt: now, businessSignedAt: now };
  assert.equal(signingState(both).complete, false);
  assert.equal(contractDisplayStatus(both), "AWAITING_SECOND");
  assert.equal(signingState({ ...both, secondSignedAt: now }).complete, true);
  // not required: client alone completes it
  assert.equal(signingState({ ...base, requireBusinessSignature: false, signedAt: now }).complete, true);
  // a stale SIGNED status without the business signature is not shown as fully signed
  assert.equal(contractDisplayStatus({ ...base, status: "SIGNED", signedAt: now }), "AWAITING_BUSINESS");
  assert.equal(contractDisplayStatus({ ...base, expiresAt: new Date(Date.now() - 1000) }), "EXPIRED");
});

// ---------------------------------------------------------------- M60 variables

test("M60 address and custom variables render; unknown ones stay visible", () => {
  assert.ok(SMART_FIELDS.some((f) => f.token === "{{client_address}}"));
  assert.ok(SMART_FIELDS.some((f) => f.token === "{{business_address}}"));
  const vars = normalizeCustomVariables([
    { label: "Travel fee", value: "$0.65 per mile" },
    { label: "Travel fee", value: "dup" },
    { key: "Second Shooter!", label: "Second shooter", value: "Alex" },
    { label: "", value: "x" },
  ]);
  assert.deepEqual(
    vars.map((v) => v.key),
    ["travel_fee", "travel_fee_2", "second_shooter"]
  );
  const out = renderSmartFields("{{client_name}} at {{client_address}}; {{business_address}}; fee {{custom.travel_fee}}; {{custom.missing}} {{field:x}}", {
    client_name: "Jo",
    client_address: addressLine("12 Elm St\nAustin, TX 78701"),
    business_address: "1 Main St",
    ...customVariableContext(vars),
  });
  assert.equal(out, "Jo at 12 Elm St, Austin, TX 78701; 1 Main St; fee $0.65 per mile; {{custom.missing}} {{field:x}}");
  assert.deepEqual(unresolvedVariables(out), ["custom.missing"]);
  assert.equal(variableKeyFrom("Café Fee (per hr)"), "cafe_fee_per_hr");
});
