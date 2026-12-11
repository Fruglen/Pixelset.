// M66: contact import. Pure helpers (no database) shared by the contacts page
// preview and the import route: CSV parsing, named presets for the studio CRMs
// photographers move from, column auto-mapping, row building and dedupe.

export type ContactField =
  | "skip"
  | "name"
  | "firstName"
  | "lastName"
  | "email"
  | "phone"
  | "address"
  | "street"
  | "street2"
  | "city"
  | "state"
  | "zip"
  | "country"
  | "company"
  | "notes"
  | "tags"
  | "leadSource"
  | "createdAt";

export const CONTACT_FIELDS: { id: ContactField; label: string }[] = [
  { id: "skip", label: "Skip this column" },
  { id: "name", label: "Full name" },
  { id: "firstName", label: "First name" },
  { id: "lastName", label: "Last name" },
  { id: "email", label: "Email" },
  { id: "phone", label: "Phone" },
  { id: "address", label: "Address (full)" },
  { id: "street", label: "Address: street" },
  { id: "street2", label: "Address: line 2" },
  { id: "city", label: "Address: city" },
  { id: "state", label: "Address: state / region" },
  { id: "zip", label: "Address: zip / postal code" },
  { id: "country", label: "Address: country" },
  { id: "company", label: "Company" },
  { id: "notes", label: "Notes" },
  { id: "tags", label: "Tags" },
  { id: "leadSource", label: "Lead source" },
  { id: "createdAt", label: "Date added" },
];

// Fields that may take several columns (their values are combined).
const MULTI_FIELDS: ContactField[] = ["notes", "tags", "skip"];

export const MAX_IMPORT_ROWS = 5000;

// ---------------------------------------------------------------- CSV parsing

/** Pick the delimiter used in the first line: comma, semicolon or tab. */
export function detectDelimiter(text: string): string {
  const counts: Record<string, number> = { ",": 0, ";": 0, "\t": 0 };
  let inQuotes = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch === '"') inQuotes = !inQuotes;
    else if (!inQuotes && (ch === "\n" || ch === "\r")) break;
    else if (!inQuotes && ch in counts) counts[ch]++;
  }
  let best = ",";
  for (const d of [";", "\t"]) if (counts[d] > counts[best]) best = d;
  return best;
}

/**
 * CSV parser: quoted fields (with commas, newlines and doubled quotes), a
 * leading byte order mark, CRLF / CR / LF line ends, and comma, semicolon or
 * tab delimiters (spreadsheets in many locales save with semicolons).
 */
export function parseCsv(input: string): string[][] {
  const text = input.replace(/^﻿/, "");
  const delim = detectDelimiter(text);
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let inQuotes = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else inQuotes = false;
      } else field += ch;
    } else if (ch === '"' && field.trim() === "") {
      field = "";
      inQuotes = true;
    } else if (ch === delim) {
      row.push(field);
      field = "";
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && text[i + 1] === "\n") i++;
      row.push(field);
      field = "";
      if (row.some((f) => f.trim() !== "")) rows.push(row);
      row = [];
    } else field += ch;
  }
  row.push(field);
  if (row.some((f) => f.trim() !== "")) rows.push(row);
  return rows;
}

/** Lowercase, "#" as "number", every other run of punctuation as one space. */
export function normHeader(h: string): string {
  return h
    .replace(/^﻿/, "")
    .toLowerCase()
    .replace(/#/g, " number ")
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

// ---------------------------------------------------------------- presets

const GENERIC_ALIASES: Record<Exclude<ContactField, "skip">, string[]> = {
  name: ["name", "full name", "client name", "client", "contact name", "contact", "display name", "primary contact", "customer name", "customer"],
  firstName: ["first name", "firstname", "first", "given name", "given", "client first name", "contact first name"],
  lastName: ["last name", "lastname", "last", "surname", "family name", "client last name", "contact last name"],
  email: ["email", "e mail", "email address", "e mail address", "e mail 1 value", "primary email", "client email", "email 1", "contact email"],
  phone: ["phone", "phone number", "mobile", "mobile phone", "cell", "cell phone", "tel", "telephone", "phone 1 value", "primary phone", "home phone", "business phone", "work phone", "client phone"],
  address: ["address", "mailing address", "full address", "address 1 formatted", "home address", "postal address"],
  street: ["street", "street address", "address line 1", "address 1", "address1", "business street", "home street", "address 1 street"],
  street2: ["address line 2", "address 2", "street 2", "address2", "address 1 extended address", "business street 2", "home street 2"],
  city: ["city", "town", "suburb", "suburb town", "business city", "home city", "address 1 city"],
  state: ["state", "province", "region", "state province", "province state", "business state", "home state", "address 1 region"],
  zip: ["zip", "zip code", "postal code", "postcode", "postcode zip", "zip postal", "postal zip code", "zip postal code", "business postal code", "home postal code", "address 1 postal code"],
  country: ["country", "country region", "business country region", "home country region", "address 1 country"],
  company: ["company", "company name", "business", "business name", "organization", "organisation", "organization 1 name", "organization name"],
  notes: ["notes", "note", "client notes", "comments", "comment", "description", "about"],
  tags: ["tags", "tag", "labels", "label", "categories", "category", "group membership", "groups"],
  leadSource: ["lead source", "source", "referral source", "how did you hear about us", "how did you hear about me", "referred by", "person referred by", "job lead source", "referral"],
  createdAt: ["date created", "created", "created at", "created date", "created on", "date added", "added", "creation date", "client since"],
};

export interface ImportPreset {
  id: string;
  label: string;
  /** Headers that only this tool's export tends to have (normalized). */
  distinctive: string[];
  /** Extra header aliases, checked before the generic ones. */
  aliases: Partial<Record<ContactField, string[]>>;
  howTo: string;
}

export const IMPORT_PRESETS: ImportPreset[] = [
  {
    id: "generic",
    label: "Spreadsheet or Pixora template",
    distinctive: [],
    aliases: {},
    howTo: "Any CSV with a header row. Save Excel, Numbers or Google Sheets files as CSV first.",
  },
  {
    id: "dubsado",
    label: "Dubsado",
    distinctive: ["address line 1", "address line 2", "state province", "zip postal", "custom mapped client fields"],
    aliases: { state: ["state province"], zip: ["zip postal"] },
    howTo: "Export your client list as a CSV from Dubsado, then upload that file here.",
  },
  {
    id: "honeybook",
    label: "HoneyBook",
    distinctive: ["full name", "client type", "project type", "project date", "contact type"],
    aliases: { name: ["full name"], createdAt: ["date created", "created"] },
    howTo: "Download your contacts list from HoneyBook (it comes as a CSV), then upload it here.",
  },
  {
    id: "17hats",
    label: "17hats",
    distinctive: ["contact number", "person referred by", "web page", "company main phone", "assistant s phone", "middlename", "street 2"],
    aliases: { leadSource: ["person referred by"], phone: ["mobile phone", "primary phone", "business phone", "home phone"] },
    howTo: "Export your contact list to CSV from 17hats, then upload it here.",
  },
  {
    id: "studio-ninja",
    label: "Studio Ninja",
    distinctive: ["business number", "suburb town", "postcode zip", "client notes", "consent added by me", "total number of open leads"],
    aliases: { createdAt: ["date added"], street: ["street address"], city: ["suburb town"], zip: ["postcode zip"], notes: ["client notes"] },
    howTo: "Export your client list from Studio Ninja as a CSV, then upload it here.",
  },
  {
    id: "tave",
    label: "Táve",
    distinctive: ["contact kind", "brand", "job lead source", "job type", "job role", "work phone"],
    aliases: { leadSource: ["job lead source", "lead source"], phone: ["mobile phone", "home phone", "work phone"] },
    howTo: "Run a contacts report in Táve, export it as CSV, then upload it here.",
  },
  {
    id: "sprout",
    label: "Sprout Studio",
    distinctive: ["province state", "postal zip code", "postal zip"],
    aliases: { state: ["province state"], zip: ["postal zip code", "postal zip"] },
    howTo: "Export your contacts from Sprout Studio as CSV, then upload it here.",
  },
  {
    id: "google",
    label: "Google Contacts",
    distinctive: [
      "given name",
      "family name",
      "additional name",
      "group membership",
      "e mail 1 value",
      "e mail 1 type",
      "e mail 1 label",
      "phone 1 value",
      "phone 1 label",
      "address 1 formatted",
      "organization 1 name",
      "organization name",
    ],
    aliases: { email: ["e mail 1 value"], phone: ["phone 1 value"], address: ["address 1 formatted"], company: ["organization 1 name", "organization name"], tags: ["labels", "group membership"] },
    howTo: "In Google Contacts choose Export, then Google CSV, and upload that file here.",
  },
  {
    id: "outlook",
    label: "Outlook",
    distinctive: [
      "e mail address",
      "e mail 2 address",
      "business street",
      "business city",
      "business postal code",
      "home country region",
      "business country region",
      "categories",
      "job title",
      "mobile phone",
    ],
    aliases: { email: ["e mail address"], phone: ["mobile phone", "primary phone", "business phone", "home phone"], tags: ["categories"] },
    howTo: "In Outlook choose Manage contacts, Export contacts (CSV), then upload that file here.",
  },
];

export function presetById(id: string | undefined | null): ImportPreset {
  return IMPORT_PRESETS.find((p) => p.id === id) ?? IMPORT_PRESETS[0];
}

/**
 * Pick the preset whose distinctive headers best match this header row. Two
 * matches are needed, so a plain spreadsheet with one unusual column stays a
 * spreadsheet.
 */
export function detectPreset(headers: string[]): ImportPreset {
  const set = new Set(headers.map(normHeader));
  let best = IMPORT_PRESETS[0];
  let bestScore = 1;
  for (const p of IMPORT_PRESETS) {
    const score = p.distinctive.filter((h) => set.has(h)).length;
    if (score > bestScore) {
      best = p;
      bestScore = score;
    }
  }
  return best;
}

/**
 * Map each header to a Pixora field. A single-value field (email, phone...)
 * goes to the column whose header is its best-ranked alias (so Outlook's
 * "Mobile Phone" wins over "Business Phone"); notes and tags take every
 * matching column.
 */
export function autoMapColumns(headers: string[], preset: ImportPreset = IMPORT_PRESETS[0]): ContactField[] {
  const norm = headers.map(normHeader);
  const result: ContactField[] = headers.map(() => "skip");
  const fields = CONTACT_FIELDS.map((f) => f.id).filter((f) => f !== "skip") as Exclude<ContactField, "skip">[];
  const aliasesFor = (f: Exclude<ContactField, "skip">) => [...(preset.aliases[f] ?? []), ...GENERIC_ALIASES[f]];
  for (const f of fields) {
    if (MULTI_FIELDS.includes(f)) continue;
    const list = aliasesFor(f);
    let best = -1;
    let rank = Infinity;
    norm.forEach((h, i) => {
      if (!h || result[i] !== "skip") return;
      const r = list.indexOf(h);
      if (r >= 0 && r < rank) {
        rank = r;
        best = i;
      }
    });
    if (best >= 0) result[best] = f;
  }
  for (const f of fields) {
    if (!MULTI_FIELDS.includes(f)) continue;
    const list = aliasesFor(f);
    norm.forEach((h, i) => {
      if (h && result[i] === "skip" && list.includes(h)) result[i] = f;
    });
  }
  return result;
}

/** Clean a mapping that came from the browser: known fields only, single fields once. */
export function sanitizeMapping(raw: unknown, width: number): ContactField[] | null {
  if (!Array.isArray(raw)) return null;
  const known = new Set(CONTACT_FIELDS.map((f) => f.id));
  const used = new Set<ContactField>();
  const out: ContactField[] = [];
  for (let i = 0; i < width; i++) {
    const v = raw[i];
    let f: ContactField = typeof v === "string" && known.has(v as ContactField) ? (v as ContactField) : "skip";
    if (!MULTI_FIELDS.includes(f) && used.has(f)) f = "skip";
    used.add(f);
    out.push(f);
  }
  return out;
}

export interface CsvAnalysis {
  headers: string[];
  rows: string[][];
  hasHeader: boolean;
  preset: ImportPreset;
  mapping: ContactField[];
  truncated: boolean;
}

/** Parse, decide whether there is a header row, detect the preset and map the columns. */
export function analyzeCsv(text: string, presetId?: string): CsvAnalysis {
  const all = parseCsv(text);
  const first = all[0] ?? [];
  const width = all.reduce((n, r) => Math.max(n, r.length), 0);
  const guess = autoMapColumns(first, presetById(presetId ?? "generic"));
  const genericGuess = autoMapColumns(first);
  const looksLikeData = first.some((c) => /.+@.+\..+/.test(c.trim()));
  const hasHeader = !looksLikeData && (guess.some((f) => f !== "skip") || genericGuess.some((f) => f !== "skip"));
  let headers: string[];
  let rows: string[][];
  let preset: ImportPreset;
  let mapping: ContactField[];
  if (hasHeader) {
    headers = Array.from({ length: width }, (_, i) => (first[i] ?? "").trim() || `Column ${i + 1}`);
    rows = all.slice(1);
    preset = presetId ? presetById(presetId) : detectPreset(headers);
    mapping = autoMapColumns(headers, preset);
  } else {
    // No header row: assume name, email, phone (the old import's behaviour).
    headers = Array.from({ length: width }, (_, i) => `Column ${i + 1}`);
    rows = all;
    preset = presetById(presetId ?? "generic");
    const defaults: ContactField[] = ["name", "email", "phone"];
    mapping = headers.map((_, i) => defaults[i] ?? "skip");
  }
  const truncated = rows.length > MAX_IMPORT_ROWS;
  return { headers, rows: rows.slice(0, MAX_IMPORT_ROWS), hasHeader, preset, mapping, truncated };
}

// ---------------------------------------------------------------- rows

export interface ImportedContact {
  line: number; // line in the file (1 = header)
  name: string;
  email: string;
  phone: string;
  address: string;
  company: string;
  notes: string;
  tags: string[];
  leadSource: string;
  createdAt: Date | null;
  warnings: string[];
}

export const EMAIL_RE = /^[^\s@,;]+@[^\s@,;]+\.[^\s@,;]+$/;

/** Dates as exports write them: ISO, M/D/YYYY (D/M/YYYY when the day is over 12), or a month name. */
export function parseImportDate(raw: string, now = new Date()): Date | null {
  const s = raw.trim();
  if (!s) return null;
  let d: Date | null = null;
  const iso = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  const slash = s.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})/);
  if (iso) {
    d = /T\d|\s\d/.test(s) ? new Date(s) : new Date(Date.UTC(+iso[1], +iso[2] - 1, +iso[3], 12));
  } else if (slash) {
    let a = +slash[1];
    let b = +slash[2];
    let y = +slash[3];
    if (y < 100) y += y < 70 ? 2000 : 1900;
    if (a > 12 && b <= 12) [a, b] = [b, a]; // day first
    if (a < 1 || a > 12 || b < 1 || b > 31) return null;
    d = new Date(Date.UTC(y, a - 1, b, 12));
  } else {
    const t = Date.parse(s);
    d = isNaN(t) ? null : new Date(t);
  }
  if (!d || isNaN(d.getTime())) return null;
  if (d.getUTCFullYear() < 1990 || d.getTime() > now.getTime() + 86_400_000) return null;
  return d;
}

function splitTags(v: string): string[] {
  return v
    .split(/:::|[,;|]/)
    .map((t) => t.replace(/^\*\s*/, "").trim())
    .filter((t) => t && !/^(mycontacts|starred)$/i.test(t));
}

/** Build one contact from a CSV row using the column mapping. */
export function buildContact(row: string[], headers: string[], mapping: ContactField[], line: number): ImportedContact {
  const vals: Partial<Record<ContactField, string[]>> = {};
  mapping.forEach((f, i) => {
    if (f === "skip") return;
    const v = (row[i] ?? "").trim();
    if (!v) return;
    (vals[f] ??= []).push(f === "notes" && mapping.filter((m) => m === "notes").length > 1 ? `${headers[i]}: ${v}` : v);
  });
  const one = (f: ContactField) => (vals[f]?.[0] ?? "").trim();
  const warnings: string[] = [];
  // Google packs several values into one cell with ":::".
  const firstOf = (v: string) => v.split(":::")[0].trim();

  let name = one("name");
  if (!name) name = [one("firstName"), one("lastName")].filter(Boolean).join(" ");
  let email = firstOf(one("email")).toLowerCase().replace(/^mailto:/, "");
  if (email && !EMAIL_RE.test(email)) {
    warnings.push(`Email "${email}" looked invalid and was left out`);
    email = "";
  }
  let address = one("address");
  if (!address) {
    const cityLine = [one("city"), [one("state"), one("zip")].filter(Boolean).join(" ")].filter(Boolean).join(", ");
    address = [one("street"), one("street2"), cityLine, one("country")].filter(Boolean).join(", ");
  }
  const createdRaw = one("createdAt");
  const createdAt = createdRaw ? parseImportDate(createdRaw) : null;
  if (createdRaw && !createdAt) warnings.push(`Date "${createdRaw}" was not understood; today's date was used`);
  const tags = Array.from(new Set((vals.tags ?? []).flatMap(splitTags)));
  return {
    line,
    name: name.slice(0, 200),
    email: email.slice(0, 320),
    phone: firstOf(one("phone")).slice(0, 60),
    address: address.slice(0, 500),
    company: one("company").slice(0, 200),
    notes: (vals.notes ?? []).join("\n").slice(0, 10000),
    tags,
    leadSource: one("leadSource").slice(0, 200),
    createdAt,
    warnings,
  };
}

export function buildContacts(a: Pick<CsvAnalysis, "rows" | "headers" | "hasHeader">, mapping: ContactField[]): ImportedContact[] {
  const offset = a.hasHeader ? 2 : 1;
  return a.rows.map((r, i) => buildContact(r, a.headers, mapping, i + offset));
}

// ---------------------------------------------------------------- dedupe

export type DedupeMode = "update" | "skip";

export interface ExistingContact {
  id: string;
  name: string;
  email: string;
}

export interface ImportDecision {
  line: number;
  action: "add" | "update" | "skip";
  reason: string;
  existingId?: string;
}

/** Decide what happens to each row: add, update the matching contact, or skip (with a reason). */
export function planImport(rows: ImportedContact[], existing: ExistingContact[], mode: DedupeMode): ImportDecision[] {
  const byEmail = new Map<string, ExistingContact>();
  const byName = new Map<string, ExistingContact>();
  for (const c of existing) {
    if (c.email) byEmail.set(c.email.toLowerCase(), c);
    else if (c.name) byName.set(c.name.trim().toLowerCase(), c);
  }
  const seenEmail = new Map<string, number>();
  const seenName = new Map<string, number>();
  return rows.map((r) => {
    if (!r.name && !r.email) return { line: r.line, action: "skip", reason: "No name or email" };
    const nameKey = r.name.trim().toLowerCase();
    const prior = r.email ? seenEmail.get(r.email) : seenName.get(nameKey);
    if (prior) return { line: r.line, action: "skip", reason: `Same ${r.email ? "email" : "name"} as line ${prior} of this file` };
    if (r.email) seenEmail.set(r.email, r.line);
    else seenName.set(nameKey, r.line);
    const match = r.email ? byEmail.get(r.email) : byName.get(nameKey);
    if (match) {
      if (mode === "skip") return { line: r.line, action: "skip", reason: r.email ? "Already in your contacts (same email)" : "Already in your contacts (same name, no email)", existingId: match.id };
      return { line: r.line, action: "update", reason: "Matched an existing contact", existingId: match.id };
    }
    return { line: r.line, action: "add", reason: "" };
  });
}

export interface ContactCore {
  name: string;
  email: string;
  phone: string;
  address: string;
  company: string;
  tags: string; // csv
}

/** Fields to change on an existing contact: non-empty imported values win, tags are merged. */
export function mergeContact(existing: ContactCore, incoming: ImportedContact): Partial<ContactCore> {
  const patch: Partial<ContactCore> = {};
  if (incoming.name && incoming.name !== existing.name) patch.name = incoming.name;
  for (const k of ["phone", "address", "company"] as const) {
    if (incoming[k] && incoming[k] !== existing[k]) patch[k] = incoming[k];
  }
  const have = existing.tags.split(",").map((t) => t.trim()).filter(Boolean);
  const lower = new Set(have.map((t) => t.toLowerCase()));
  const add = incoming.tags.filter((t) => !lower.has(t.toLowerCase()));
  if (add.length) patch.tags = [...have, ...add].join(", ");
  return patch;
}

/** Text for the contact note an import writes (notes and lead source have no columns of their own). */
export function importNoteText(c: ImportedContact, presetLabel: string): string {
  const parts: string[] = [];
  if (c.leadSource) parts.push(`Lead source: ${c.leadSource}`);
  if (c.notes) parts.push(c.notes);
  if (!parts.length) return "";
  return `${parts.join("\n")}\n(Imported from ${presetLabel})`;
}
