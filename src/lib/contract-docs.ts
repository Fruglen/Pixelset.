// M58 + M59: business countersignature and fillable contract fields.
// Pure helpers (no database, no studio.ts import) so they can run in the
// browser for live previews and on the server for enforcement.

export const CONTRACT_FIELD_TYPES = [
  { v: "text", label: "Text" },
  { v: "date", label: "Date" },
  { v: "initials", label: "Initials" },
  { v: "checkbox", label: "Checkbox" },
] as const;

export type ContractFieldType = "text" | "date" | "initials" | "checkbox";
export type ContractSigner = "CLIENT" | "BUSINESS";

export interface ContractField {
  id: string;
  label: string;
  type: ContractFieldType;
  required: boolean;
  signer: ContractSigner;
  defaultValue?: string; // prefilled, the signer can change it
}

export const MAX_CONTRACT_FIELDS = 40;
const TYPE_IDS = CONTRACT_FIELD_TYPES.map((t) => t.v) as string[];

export function fieldToken(id: string): string {
  return `{{field:${id}}}`;
}

function cleanValue(type: ContractFieldType, v: unknown): string {
  if (type === "checkbox") return v === true || v === "yes" || v === "true" || v === "on" ? "yes" : "";
  if (typeof v !== "string" && typeof v !== "number") return "";
  const s = String(v).trim();
  if (type === "initials") return s.slice(0, 6);
  if (type === "date") return s.slice(0, 10);
  return s.slice(0, 500);
}

export function normalizeContractField(raw: unknown, i = 0): ContractField | null {
  if (!raw || typeof raw !== "object") return null;
  const f = raw as Record<string, unknown>;
  const label = typeof f.label === "string" ? f.label.trim().slice(0, 120) : "";
  if (!label) return null;
  const type = (TYPE_IDS.includes(String(f.type)) ? String(f.type) : "text") as ContractFieldType;
  const id = typeof f.id === "string" && /^[A-Za-z0-9_-]{1,40}$/.test(f.id) ? f.id : `fld${Date.now().toString(36)}${i}`;
  const out: ContractField = {
    id,
    label,
    type,
    required: f.required === true,
    signer: f.signer === "BUSINESS" ? "BUSINESS" : "CLIENT",
  };
  const def = cleanValue(type, f.defaultValue);
  if (def) out.defaultValue = def;
  return out;
}

export function normalizeContractFields(raw: unknown): ContractField[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: ContractField[] = [];
  raw.slice(0, MAX_CONTRACT_FIELDS).forEach((r, i) => {
    const f = normalizeContractField(r, i);
    if (!f || seen.has(f.id)) return;
    seen.add(f.id);
    out.push(f);
  });
  return out;
}

export function parseContractFields(json: string | null | undefined): ContractField[] {
  try {
    return normalizeContractFields(JSON.parse(json || "[]"));
  } catch {
    return [];
  }
}

export function parseFieldValues(json: string | null | undefined): Record<string, string> {
  try {
    const v = JSON.parse(json || "{}");
    if (!v || typeof v !== "object" || Array.isArray(v)) return {};
    const out: Record<string, string> = {};
    for (const [k, val] of Object.entries(v)) if (typeof val === "string") out[k] = val;
    return out;
  } catch {
    return {};
  }
}

/** Values to show for a signer before they type: what is saved, else the default. */
export function initialFieldValues(fields: ContractField[], saved: Record<string, string>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const f of fields) {
    const v = saved[f.id] ?? f.defaultValue ?? "";
    if (v) out[f.id] = v;
  }
  return out;
}

function validDate(v: string): boolean {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v);
  if (!m) return false;
  const mo = Number(m[2]);
  const d = Number(m[3]);
  if (mo < 1 || mo > 12 || d < 1) return false;
  return d <= new Date(Date.UTC(Number(m[1]), mo, 0)).getUTCDate();
}

export type FieldValueCheck =
  | { ok: true; values: Record<string, string> }
  | { ok: false; error: string; fieldId: string };

/**
 * Validate the values one signer submits for their own fields and merge them
 * into the saved values. Values for the other signer's fields are ignored, so
 * a client can never overwrite what the business filled in (or the reverse).
 * With { enforceRequired: false } (saving progress) required fields may stay blank.
 */
export function validateFieldValues(
  fields: ContractField[],
  signer: ContractSigner,
  raw: unknown,
  saved: Record<string, string>,
  opts: { enforceRequired?: boolean } = {}
): FieldValueCheck {
  const enforce = opts.enforceRequired !== false;
  const src = raw && typeof raw === "object" && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
  const values: Record<string, string> = { ...saved };
  for (const f of fields) {
    if (f.signer !== signer) continue;
    const given = f.id in src ? cleanValue(f.type, src[f.id]) : saved[f.id] ?? f.defaultValue ?? "";
    if (!given) {
      delete values[f.id];
      if (f.required && enforce) {
        const verb = f.type === "checkbox" ? "Tick" : f.type === "initials" ? "Add your initials for" : "Fill in";
        return { ok: false, error: `${verb}: ${f.label}`, fieldId: f.id };
      }
      continue;
    }
    if (f.type === "date" && !validDate(given)) return { ok: false, error: `${f.label}: pick a valid date.`, fieldId: f.id };
    if (f.type === "initials" && !/^[A-Za-z\u00C0-\u024F][A-Za-z\u00C0-\u024F.\s-]{0,5}$/.test(given)) {
      return { ok: false, error: `${f.label}: use letters only for initials.`, fieldId: f.id };
    }
    values[f.id] = given;
  }
  return { ok: true, values };
}

/** Required fields of one signer that are still blank. */
export function missingRequiredFields(fields: ContractField[], signer: ContractSigner, values: Record<string, string>): ContractField[] {
  return fields.filter((f) => f.signer === signer && f.required && !values[f.id]);
}

export type BodySegment = { kind: "text"; text: string } | { kind: "field"; field: ContractField };

/**
 * Split a contract body into text and field placeholders ({{field:ID}}).
 * Unknown field ids stay as plain text so a typo is visible, never silently
 * dropped. Fields that are not placed in the text are returned in `unplaced`
 * so they can be shown under the text instead of disappearing.
 */
export function splitContractBody(body: string, fields: ContractField[]): { segments: BodySegment[]; unplaced: ContractField[] } {
  const byId = new Map(fields.map((f) => [f.id, f]));
  const placed = new Set<string>();
  const segments: BodySegment[] = [];
  const re = /\{\{\s*field:([A-Za-z0-9_-]+)\s*\}\}/g;
  let last = 0;
  let m: RegExpExecArray | null;
  while ((m = re.exec(body))) {
    const f = byId.get(m[1]);
    if (!f) continue;
    if (m.index > last) segments.push({ kind: "text", text: body.slice(last, m.index) });
    segments.push({ kind: "field", field: f });
    placed.add(f.id);
    last = m.index + m[0].length;
  }
  if (last < body.length) segments.push({ kind: "text", text: body.slice(last) });
  return { segments, unplaced: fields.filter((f) => !placed.has(f.id)) };
}

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

export function displayFieldValue(field: ContractField, value: string): string {
  if (!value) return "";
  if (field.type === "checkbox") return value === "yes" ? "☑" : "☐";
  if (field.type === "date") {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
    if (m) return `${MONTHS[Number(m[2]) - 1]} ${Number(m[3])}, ${m[1]}`;
  }
  return value;
}

/** Plain text of the contract with field values filled in (blank fields as a line). */
export function renderContractText(body: string, fields: ContractField[], values: Record<string, string>): string {
  const { segments } = splitContractBody(body, fields);
  return segments
    .map((s) => {
      if (s.kind === "text") return s.text;
      const v = values[s.field.id] ?? "";
      if (s.field.type === "checkbox") return `${v === "yes" ? "☑" : "☐"} ${s.field.label}`;
      return v ? displayFieldValue(s.field, v) : "________";
    })
    .join("");
}

// ---------------------------------------------------------------- signing state

export interface SigningInput {
  status: string;
  signedAt: Date | string | null;
  secondSignerEmail: string;
  secondSignedAt: Date | string | null;
  requireBusinessSignature: boolean;
  businessSignedAt: Date | string | null;
  expiresAt?: Date | string | null;
  scheduledSendAt?: Date | string | null;
}

export interface SigningState {
  clientSigned: boolean;
  secondNeeded: boolean;
  secondSigned: boolean;
  businessNeeded: boolean;
  businessSigned: boolean;
  /** Every required signer has signed. */
  complete: boolean;
  /** Who still has to sign, in plain words. */
  waitingOn: ("CLIENT" | "SECOND" | "BUSINESS")[];
}

export function signingState(c: SigningInput): SigningState {
  const clientSigned = !!c.signedAt;
  const secondNeeded = !!c.secondSignerEmail;
  const secondSigned = !!c.secondSignedAt;
  const businessNeeded = !!c.requireBusinessSignature;
  const businessSigned = !!c.businessSignedAt;
  const waitingOn: SigningState["waitingOn"] = [];
  if (!clientSigned) waitingOn.push("CLIENT");
  if (secondNeeded && !secondSigned) waitingOn.push("SECOND");
  if (businessNeeded && !businessSigned) waitingOn.push("BUSINESS");
  return { clientSigned, secondNeeded, secondSigned, businessNeeded, businessSigned, complete: waitingOn.length === 0, waitingOn };
}

function ms(d: Date | string | null | undefined): number | null {
  if (!d) return null;
  const t = new Date(d).getTime();
  return Number.isFinite(t) ? t : null;
}

/**
 * The status to show: DRAFT | SCHEDULED | SENT | AWAITING_SECOND |
 * AWAITING_BUSINESS | EXPIRED | SIGNED. SIGNED only when every required
 * signer has signed.
 */
export function contractDisplayStatus(c: SigningInput, now = Date.now()): string {
  const s = signingState(c);
  if (c.status === "SIGNED" && s.complete) return "SIGNED";
  if (c.status === "DRAFT") {
    const sched = ms(c.scheduledSendAt);
    return sched && sched > now ? "SCHEDULED" : "DRAFT";
  }
  const exp = ms(c.expiresAt);
  if (exp && exp < now && !s.complete) return "EXPIRED";
  if (s.clientSigned && s.secondNeeded && !s.secondSigned) return "AWAITING_SECOND";
  if (s.clientSigned && s.businessNeeded && !s.businessSigned) return "AWAITING_BUSINESS";
  if (s.complete) return "SIGNED";
  return c.status;
}

export const CONTRACT_STATUS_LABELS: Record<string, string> = {
  DRAFT: "Draft",
  SCHEDULED: "Scheduled",
  SENT: "Awaiting client",
  AWAITING_SECOND: "Awaiting second signer",
  AWAITING_BUSINESS: "Needs your signature",
  EXPIRED: "Expired",
  SIGNED: "Fully signed",
};
