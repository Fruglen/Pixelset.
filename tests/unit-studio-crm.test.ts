// Unit tests for the Studio Manager CRM rows: contact import presets and CSV
// parsing (M66), inbox attachment limits (M70), saved email templates (M72),
// projects list, custom stages and archive (M74, M75, M78). No database needed.
// Run: node --import tsx --test tests/unit-studio-crm.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  analyzeCsv,
  autoMapColumns,
  buildContact,
  buildContacts,
  detectPreset,
  importNoteText,
  mergeContact,
  normHeader,
  parseCsv,
  parseImportDate,
  planImport,
  presetById,
  sanitizeMapping,
} from "../src/lib/contact-import";
import {
  attachmentAllowed,
  attachmentLine,
  checkAttachmentTotal,
  formatBytes,
  MAX_MESSAGE_ATTACHMENT_BYTES,
  ownsAttachmentUrl,
  parseMessageBody,
} from "../src/lib/inbox-attachments";
import { duplicateName, insertAt, unresolvedTokens, validateTemplateInput } from "../src/lib/email-templates";
import { buildEmailContext, fillTemplate } from "../src/lib/email-template-fill";
import {
  countByStage,
  DEFAULT_STAGES,
  filterProjects,
  neighbourStage,
  normalizeStageList,
  planStageDelete,
  resolveStages,
  restoreStage,
  sortProjects,
  stageForProject,
  stageKeyFromLabel,
  type ProjectListRow,
} from "../src/lib/project-stages";
import { PROJECT_STAGES, STAGE_LABELS } from "../src/lib/studio";

// ---------------------------------------------------------------- M66 CSV parsing

test("CSV parser handles quoted commas, doubled quotes, newlines in quotes, BOM and CRLF", () => {
  const text = '﻿Name,Email,Notes\r\n"Doe, Jane",jane@x.com,"Said ""hi""\r\nsecond line"\r\nBob,bob@x.com,\r\n\r\n';
  const rows = parseCsv(text);
  assert.equal(rows.length, 3);
  assert.deepEqual(rows[0], ["Name", "Email", "Notes"]);
  assert.equal(rows[1][0], "Doe, Jane");
  assert.equal(rows[1][2], 'Said "hi"\r\nsecond line');
  assert.deepEqual(rows[2], ["Bob", "bob@x.com", ""]);
});

test("CSV parser detects semicolon and tab delimiters", () => {
  assert.deepEqual(parseCsv("Name;Email\nAna;ana@x.com")[1], ["Ana", "ana@x.com"]);
  assert.deepEqual(parseCsv("Name\tEmail\nAna\tana@x.com")[1], ["Ana", "ana@x.com"]);
  // a semicolon inside a quoted comma file does not switch the delimiter
  assert.deepEqual(parseCsv('Name,Note\n"A","x;y;z"')[1], ["A", "x;y;z"]);
});

test("headers are normalized for matching", () => {
  assert.equal(normHeader("E-mail 1 - Value"), "e mail 1 value");
  assert.equal(normHeader("Contact #"), "contact number");
  assert.equal(normHeader("﻿Zip/Postal"), "zip postal");
});

// ---------------------------------------------------------------- M66 presets

test("presets are detected from each CRM's header row", () => {
  const cases: [string, string[]][] = [
    ["google", ["Name", "Given Name", "Family Name", "Group Membership", "E-mail 1 - Type", "E-mail 1 - Value", "Phone 1 - Value"]],
    ["outlook", ["First Name", "Last Name", "E-mail Address", "Business Street", "Business City", "Mobile Phone", "Categories"]],
    ["dubsado", ["First Name", "Last Name", "Email", "Phone", "Address Line 1", "Address Line 2", "City", "State/Province", "Zip/Postal"]],
    ["studio-ninja", ["Date Added", "First Name", "Phone", "Email", "Company Name", "Street Address", "Suburb/Town", "Postcode/Zip", "Client Notes"]],
    ["17hats", ["Contact #", "First Name", "Last Name", "Email", "Mobile Phone", "Person Referred By", "Web Page"]],
    ["honeybook", ["Full Name", "Email", "Phone Number", "Project Type", "Date Created"]],
    ["tave", ["First Name", "Last Name", "Email", "Mobile Phone", "Home Phone", "Work Phone", "Brand", "Contact Kind", "Job Lead Source"]],
    ["sprout", ["First Name", "Last Name", "Email", "Province/State", "Postal/Zip Code", "Created At"]],
    ["generic", ["Name", "Email", "Phone"]],
    // the Pixora template and plain sheets with one unusual column stay generic
    ["generic", ["Name", "Email", "Phone", "Company", "Address", "Tags", "Lead source", "Notes", "Date added"]],
    ["generic", ["Name", "Email", "Mobile Phone"]],
  ];
  for (const [id, headers] of cases) assert.equal(detectPreset(headers).id, id, `expected ${id}`);
});

test("columns map to Pixora fields; single fields take the best column", () => {
  const outlook = ["First Name", "Last Name", "E-mail Address", "E-mail 2 Address", "Business Phone", "Mobile Phone", "Categories", "Notes"];
  const m = autoMapColumns(outlook, presetById("outlook"));
  assert.deepEqual(m, ["firstName", "lastName", "email", "skip", "skip", "phone", "tags", "notes"]);

  const ninja = ["Date Added", "First Name", "Phone", "Email", "Street Address", "Suburb/Town", "State", "Postcode/Zip", "Country", "Client Notes", "Total number of open Leads"];
  assert.deepEqual(autoMapColumns(ninja, presetById("studio-ninja")), [
    "createdAt", "firstName", "phone", "email", "street", "city", "state", "zip", "country", "notes", "skip",
  ]);
});

test("a mapping from the browser is cleaned: unknown fields skipped, single fields used once", () => {
  assert.deepEqual(sanitizeMapping(["email", "email", "bogus", "tags", "tags"], 6), ["email", "skip", "skip", "tags", "tags", "skip"]);
  assert.equal(sanitizeMapping("nope", 2), null);
});

test("analyzeCsv finds the header row, or assumes name, email, phone without one", () => {
  const a = analyzeCsv("Full Name,Email,Project Type\nAna Ruiz,ana@x.com,Wedding\n");
  assert.equal(a.hasHeader, true);
  assert.equal(a.preset.id, "honeybook");
  assert.equal(a.rows.length, 1);
  const b = analyzeCsv("Ana Ruiz,ana@x.com,555\nBo Li,bo@x.com,556");
  assert.equal(b.hasHeader, false);
  assert.deepEqual(b.mapping, ["name", "email", "phone"]);
  assert.equal(b.rows.length, 2);
  // a forced preset wins over detection
  assert.equal(analyzeCsv("Name,Email\nA,a@x.com", "dubsado").preset.id, "dubsado");
});

test("rows build full contacts: names, address parts, tags, Google multi-values, notes and dates", () => {
  const headers = ["Given Name", "Family Name", "E-mail 1 - Value", "Phone 1 - Value", "Address 1 - Street", "Address 1 - City", "Address 1 - Region", "Address 1 - Postal Code", "Labels", "Notes", "Lead Source", "Created"];
  const mapping = autoMapColumns(headers, presetById("google"));
  const c = buildContact(
    ["Jane", "Doe", "Jane@X.com ::: other@x.com", "555 ::: 666", "12 Oak St", "Austin", "TX", "78701", "* myContacts ::: Wedding ::: VIP", "Loves film", "Instagram", "2024-03-15"],
    headers,
    mapping,
    2
  );
  assert.equal(c.name, "Jane Doe");
  assert.equal(c.email, "jane@x.com");
  assert.equal(c.phone, "555");
  assert.equal(c.address, "12 Oak St, Austin, TX 78701");
  assert.deepEqual(c.tags, ["Wedding", "VIP"]);
  assert.equal(c.leadSource, "Instagram");
  assert.equal(c.createdAt?.toISOString().slice(0, 10), "2024-03-15");
  assert.match(importNoteText(c, "Google Contacts"), /^Lead source: Instagram\nLoves film\n\(Imported from Google Contacts\)$/);
});

test("invalid emails are left out with a warning, not silently kept", () => {
  const c = buildContact(["Ana", "not-an-email"], ["Name", "Email"], ["name", "email"], 2);
  assert.equal(c.email, "");
  assert.equal(c.warnings.length, 1);
});

test("import dates: ISO, US order, day-first when obvious, rejects nonsense and the future", () => {
  const now = new Date("2026-12-11T00:00:00Z");
  assert.equal(parseImportDate("03/04/2024", now)?.toISOString().slice(0, 10), "2024-03-04");
  assert.equal(parseImportDate("25/04/2024", now)?.toISOString().slice(0, 10), "2024-04-25");
  assert.equal(parseImportDate("2023-07-01T10:00:00Z", now)?.toISOString(), "2023-07-01T10:00:00.000Z");
  assert.equal(parseImportDate("Mar 5, 2022", now)?.getFullYear(), 2022);
  assert.equal(parseImportDate("13/13/2024", now), null);
  assert.equal(parseImportDate("2030-01-01", now), null);
  assert.equal(parseImportDate("yesterday", now), null);
});

// ---------------------------------------------------------------- M66 dedupe

test("dedupe: existing email is skipped or updated, file duplicates and blanks are skipped with reasons", () => {
  const a = { rows: [["Ana", "ana@x.com"], ["Bo", "BO@x.com"], ["Bo again", "bo@x.com"], ["", ""], ["Cy", ""], ["Dee", ""]], headers: ["Name", "Email"], hasHeader: true };
  const rows = buildContacts(a, ["name", "email"]);
  const existing = [
    { id: "c1", name: "Ana A", email: "ana@x.com" },
    { id: "c2", name: "Dee", email: "" },
  ];
  const skip = planImport(rows, existing, "skip");
  assert.deepEqual(skip.map((d) => d.action), ["skip", "add", "skip", "skip", "add", "skip"]);
  assert.match(skip[0].reason, /Already in your contacts/);
  assert.match(skip[2].reason, /line 3/);
  assert.equal(skip[3].reason, "No name or email");
  const upd = planImport(rows, existing, "update");
  assert.deepEqual(upd.map((d) => d.action), ["update", "add", "skip", "skip", "add", "update"]);
  assert.equal(upd[0].existingId, "c1");
});

test("updating merges: non-empty values win, tags are added without duplicates", () => {
  const incoming = buildContact(["Ana Ruiz", "ana@x.com", "", "wedding, VIP"], ["Name", "Email", "Phone", "Tags"], ["name", "email", "phone", "tags"], 2);
  const patch = mergeContact({ name: "Ana", email: "ana@x.com", phone: "555", address: "", company: "", tags: "Wedding" }, incoming);
  assert.deepEqual(patch, { name: "Ana Ruiz", tags: "Wedding, VIP" });
  assert.deepEqual(mergeContact({ name: "Ana Ruiz", email: "ana@x.com", phone: "", address: "", company: "", tags: "wedding, vip" }, incoming), {});
});

// ---------------------------------------------------------------- M70 attachments

test("attachments: 25 MB per message in total, up to 10 files", () => {
  const mb = 1024 * 1024;
  assert.equal(MAX_MESSAGE_ATTACHMENT_BYTES, 25 * mb);
  assert.equal(checkAttachmentTotal([10 * mb, 15 * mb]).ok, true);
  const over = checkAttachmentTotal([20 * mb, 6 * mb]);
  assert.equal(over.ok, false);
  assert.match((over as { error: string }).error, /26 MB; the limit is 25 MB per message/);
  assert.equal(checkAttachmentTotal(Array(11).fill(1)).ok, false);
});

test("attachments: many types allowed, script-capable ones refused", () => {
  for (const n of ["contract.pdf", "board.JPG", "raw.NEF", "sheet.xlsx", "clip.mov", "set.zip", "plan.docx", "photo.heic"]) assert.ok(attachmentAllowed(n), n);
  for (const n of ["page.html", "logo.svg", "run.exe", "noext"]) assert.ok(!attachmentAllowed(n), n);
});

test("attachment lines round-trip with sizes, and older lines without sizes still parse", () => {
  const line = attachmentLine({ name: "Timeline - final.pdf", url: "/uploads/inbox/u1/1-a-Timeline.pdf", size: 1536 * 1024 });
  assert.equal(line, "Attachment: Timeline - final.pdf (1.5 MB) - /uploads/inbox/u1/1-a-Timeline.pdf");
  const body = `Hi Ana\n\nAttachments:\n${line}\nAttachment: old.pdf - /uploads/inbox/u1/old.pdf`;
  const parsed = parseMessageBody(body);
  assert.equal(parsed.text, "Hi Ana");
  assert.deepEqual(parsed.attachments, [
    { name: "Timeline - final.pdf", size: "1.5 MB", url: "/uploads/inbox/u1/1-a-Timeline.pdf" },
    { name: "old.pdf", size: "", url: "/uploads/inbox/u1/old.pdf" },
  ]);
  assert.equal(formatBytes(900), "900 B");
  assert.equal(formatBytes(20 * 1024 * 1024), "20 MB");
});

test("only the photographer's own inbox files can be attached", () => {
  assert.ok(ownsAttachmentUrl("/uploads/inbox/u1/a.pdf", "u1"));
  assert.ok(ownsAttachmentUrl("/media/uploads/inbox/u1/a.pdf", "u1"));
  assert.ok(!ownsAttachmentUrl("/uploads/inbox/u2/a.pdf", "u1"));
  assert.ok(!ownsAttachmentUrl("/uploads/inbox/u1/../u2/a.pdf", "u1"));
});

// ---------------------------------------------------------------- M72 templates

test("template input is validated; edits may send only some fields", () => {
  assert.deepEqual(validateTemplateInput({ name: "", body: "x" }), { error: "Give the template a name" });
  assert.deepEqual(validateTemplateInput({ name: "A", body: " " }), { error: "Write the email body" });
  const ok = validateTemplateInput({ name: " Inquiry ", subject: "Hi", body: "Body", category: "WHATEVER" });
  assert.deepEqual(ok, { data: { name: "Inquiry", subject: "Hi", body: "Body", category: "GENERAL" } });
  assert.deepEqual(validateTemplateInput({ subject: "New" }, true), { data: { subject: "New" } });
});

test("duplicate names count up", () => {
  assert.equal(duplicateName("Welcome", ["Welcome"]), "Welcome (copy)");
  assert.equal(duplicateName("Welcome", ["Welcome", "Welcome (copy)"]), "Welcome (copy 2)");
  assert.equal(duplicateName("Welcome (copy)", ["Welcome", "Welcome (copy)", "Welcome (copy 2)"]), "Welcome (copy 3)");
});

test("templates fill smart fields for the contact and report what is left", () => {
  const ctx = buildEmailContext({
    contact: { name: "Ana Ruiz", email: "ana@x.com", phone: "555", address: "" },
    booking: { title: "Engagement", startsAt: new Date("2027-05-04T17:30:00"), location: "Zilker Park", totalCents: 65000, retainerCents: 20000 },
    business: { name: "Lumen Studio", photographerName: "Sam", email: "hi@lumen.test", phone: "", address: "" },
    custom: { "custom.travel_fee": "$50" },
    now: new Date("2026-12-11T12:00:00"),
  });
  const out = fillTemplate(
    { subject: "Your {{session_type}} with {{business_name}}", body: "Hi {{client_first_name}}, see you {{session_date}} at {{session_location}}. Travel {{custom.travel_fee}}. Total {{session_price}}. Gate code {{gate_code}}. Phone {{business_phone}}" },
    ctx
  );
  assert.equal(out.subject, "Your Engagement with Lumen Studio");
  assert.match(out.body, /^Hi Ana, see you May 4, 2027 at 5:30 PM at Zilker Park\. Travel \$50\. Total \$650\.00\./);
  assert.deepEqual(out.missing.sort(), ["business_phone", "gate_code"]);
  assert.deepEqual(unresolvedTokens("{{ a }} {{a}} {{b.c}}"), ["a", "b.c"]);
});

test("insertAt puts a token at the cursor", () => {
  assert.deepEqual(insertAt("Hi ,", "{{client_name}}", 3, 3), { value: "Hi {{client_name}},", cursor: 18 });
  assert.deepEqual(insertAt("abc", "X", null, null), { value: "abcX", cursor: 4 });
});

// ---------------------------------------------------------------- M75 stages

test("built-in stages match the original fixed stage keys and labels", () => {
  assert.deepEqual(DEFAULT_STAGES.map((s) => s.key), [...PROJECT_STAGES]);
  for (const s of DEFAULT_STAGES) assert.equal(s.label, STAGE_LABELS[s.key]);
});

test("stage list resolves to the built-ins until customised, then the photographer's order", () => {
  assert.deepEqual(resolveStages([]).map((s) => s.key), [...PROJECT_STAGES]);
  const custom = resolveStages([
    { key: "BOOKED", label: "Signed", color: "", order: 2 },
    { key: "INQUIRY", label: "Lead", color: "rose", order: 0 },
    { key: "CUSTOM_EDITING", label: "Editing", color: "violet", order: 3 },
  ]);
  assert.deepEqual(custom.map((s) => `${s.key}:${s.label}:${s.color}:${s.order}`), ["INQUIRY:Lead:rose:0", "BOOKED:Signed:sky:1", "CUSTOM_EDITING:Editing:violet:2"]);
  // protected stages come back if a row is missing
  assert.ok(resolveStages([{ key: "CUSTOM_X", label: "X", color: "", order: 0 }]).some((s) => s.key === "BOOKED"));
});

test("unknown stages fall back to the first stage; neighbours follow the order", () => {
  const stages = resolveStages([]);
  assert.equal(stageForProject(stages, "GONE"), "INQUIRY");
  assert.equal(stageForProject(stages, "DELIVERED"), "DELIVERED");
  assert.equal(neighbourStage(stages, "BOOKED", 1), "IN_PROGRESS");
  assert.equal(neighbourStage(stages, "INQUIRY", -1), null);
  assert.equal(restoreStage(stages, "GONE"), "INQUIRY");
});

test("new stage keys are stable and unique", () => {
  assert.equal(stageKeyFromLabel("Editing & Culling", []), "CUSTOM_EDITING_CULLING");
  assert.equal(stageKeyFromLabel("Editing", ["CUSTOM_EDITING"]), "CUSTOM_EDITING_2");
  assert.equal(stageKeyFromLabel("Álbum", []), "CUSTOM_ALBUM");
});

test("saving the stage list: rename, recolour, reorder and add; removals must go through delete", () => {
  const current = resolveStages([]);
  const r = normalizeStageList(
    [
      { key: "BOOKED", label: "Signed", color: "rose" },
      { key: "INQUIRY", label: "Lead", color: "nope" },
      { key: "IN_PROGRESS", label: "Shooting" },
      { label: "Editing", color: "violet" },
      { key: "DELIVERED", label: "Delivered" },
      { key: "COMPLETE", label: "Complete" },
    ],
    current
  );
  assert.ok("stages" in r);
  if ("stages" in r) {
    assert.deepEqual(r.stages.map((s) => s.key), ["BOOKED", "INQUIRY", "IN_PROGRESS", "CUSTOM_EDITING", "DELIVERED", "COMPLETE"]);
    assert.equal(r.stages[1].color, "slate");
  }
  assert.match((normalizeStageList([{ key: "INQUIRY", label: "A" }], current) as { error: string }).error, /one at a time/);
  assert.match((normalizeStageList([{ key: "INQUIRY", label: "A" }, { key: "BOOKED", label: "a" }], current) as { error: string }).error, /Two stages/);
  assert.match((normalizeStageList([{ key: "HACKED", label: "A" }], current) as { error: string }).error, /no longer exists/);
});

test("deleting a stage in use needs a destination; protected stages can't be deleted", () => {
  const stages = resolveStages([]);
  assert.match((planStageDelete(stages, "BOOKED", "INQUIRY", 0) as { error: string }).error, /can't|not be deleted|renamed/);
  assert.match((planStageDelete(stages, "DELIVERED", null, 3) as { error: string }).error, /Choose the stage/);
  assert.match((planStageDelete(stages, "DELIVERED", "DELIVERED", 3) as { error: string }).error, /Choose the stage/);
  const ok = planStageDelete(stages, "DELIVERED", "COMPLETE", 3);
  assert.ok("remaining" in ok && ok.moveTo === "COMPLETE" && ok.remaining.length === 4);
  const empty = planStageDelete(stages, "IN_PROGRESS", null, 0);
  assert.ok("remaining" in empty && empty.moveTo === null);
});

// ---------------------------------------------------------------- M74 / M78 list and archive

function row(p: Partial<ProjectListRow> & { id: string }): ProjectListRow {
  return {
    name: p.id,
    stage: "INQUIRY",
    typeId: "",
    typeName: "",
    contactName: "",
    sessionDate: "",
    valueCents: null,
    lastActivity: "2026-12-01T00:00:00Z",
    createdAt: "2026-11-01T00:00:00Z",
    archivedAt: "",
    ...p,
  };
}

const ROWS = [
  row({ id: "a", name: "Ana wedding", stage: "BOOKED", contactName: "Ana Ruiz", typeId: "t1", typeName: "Wedding", sessionDate: "2027-05-01T00:00:00Z", valueCents: 500000, lastActivity: "2026-12-10T00:00:00Z" }),
  row({ id: "b", name: "Bo family", stage: "INQUIRY", contactName: "Bo Li", lastActivity: "2026-12-05T00:00:00Z" }),
  row({ id: "c", name: "Cy brand", stage: "COMPLETE", contactName: "", typeId: "t2", typeName: "Brand", valueCents: 120000, archivedAt: "2026-12-02T00:00:00Z" }),
  row({ id: "d", name: "Dee newborn", stage: "IN_PROGRESS", sessionDate: "2027-01-01T00:00:00Z", valueCents: 90000 }),
];

test("archived projects are hidden from the active view and listed in Archived", () => {
  assert.deepEqual(filterProjects(ROWS, { view: "active" }).map((r) => r.id), ["a", "b", "d"]);
  assert.deepEqual(filterProjects(ROWS, { view: "archived" }).map((r) => r.id), ["c"]);
  assert.equal(filterProjects(ROWS, { view: "all" }).length, 4);
  const counts = countByStage(ROWS, resolveStages([]));
  assert.equal(counts.COMPLETE, 0);
  assert.equal(counts.BOOKED, 1);
});

test("list search and stage / type filters", () => {
  assert.deepEqual(filterProjects(ROWS, { view: "active", q: "li" }).map((r) => r.id), ["b"]);
  assert.deepEqual(filterProjects(ROWS, { view: "all", q: "wedding" }).map((r) => r.id), ["a"]);
  assert.deepEqual(filterProjects(ROWS, { view: "active", stage: "IN_PROGRESS" }).map((r) => r.id), ["d"]);
  assert.deepEqual(filterProjects(ROWS, { view: "all", typeId: "t2" }).map((r) => r.id), ["c"]);
  assert.deepEqual(filterProjects(ROWS, { view: "active", typeId: "none" }).map((r) => r.id), ["b", "d"]);
});

test("list sorting by each column, blanks last, stage by workflow order", () => {
  const stages = resolveStages([]);
  const ids = (k: Parameters<typeof sortProjects>[1], d: "asc" | "desc") => sortProjects(ROWS, k, d, stages).map((r) => r.id).join("");
  assert.equal(ids("name", "asc"), "abcd");
  assert.equal(ids("name", "desc"), "dcba");
  assert.equal(ids("stage", "asc"), "badc");
  assert.equal(ids("session", "asc"), "dabc");
  assert.equal(ids("value", "desc"), "acdb");
  assert.equal(ids("client", "asc"), "abcd");
  assert.equal(ids("type", "asc"), "cabd");
  assert.equal(ids("activity", "desc"), "abcd"); // c and d tie, then by name
});
