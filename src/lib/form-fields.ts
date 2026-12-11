// M52: one question schema for questionnaires, booking questions, lead forms
// and public questionnaire links. Pure (no database), so it runs on the
// server for validation and in the browser for instant feedback.
//
// Every answer is stored as a string so existing readers keep working:
// checkboxes join the picked options with ", " (options themselves are
// entered comma separated, so they never contain a comma), date and time is
// "YYYY-MM-DDTHH:MM", number is the plain number text.

export const QUESTION_TYPES = [
  { v: "text", label: "Short text" },
  { v: "textarea", label: "Long text" },
  { v: "choice", label: "Multiple choice (pick one)" },
  { v: "checkboxes", label: "Checkboxes (pick any)" },
  { v: "email", label: "Email" },
  { v: "phone", label: "Phone" },
  { v: "number", label: "Number" },
  { v: "date", label: "Date" },
  { v: "datetime", label: "Date and time" },
  { v: "explanation", label: "Explanation (text, no answer)" },
] as const;

export type QuestionType = (typeof QUESTION_TYPES)[number]["v"];

export const QUESTION_TYPE_IDS: string[] = QUESTION_TYPES.map((t) => t.v);

export interface QuestionField {
  id: string;
  type: string;
  label: string;
  options: string; // comma separated, for choice and checkboxes
  required: boolean;
  description?: string; // help text under the label; the body of an explanation block
}

export const MAX_ANSWER_LENGTH = 4000;
export const MAX_FIELDS = 60;

/** Types that hold an answer (everything except explanation blocks). */
export function isAnswerable(field: Pick<QuestionField, "type">): boolean {
  return field.type !== "explanation";
}

export function fieldOptions(field: Pick<QuestionField, "options">): string[] {
  return Array.from(
    new Set(
      String(field.options ?? "")
        .split(",")
        .map((o) => o.trim())
        .filter(Boolean)
    )
  );
}

/** Split a stored checkbox answer back into the picked options. */
export function splitMulti(value: string): string[] {
  return String(value ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
}

export function joinMulti(values: string[]): string {
  return values.map((v) => v.trim()).filter(Boolean).join(", ");
}

/** Clean one field coming from a builder (photographer side). Returns null to drop it. */
export function normalizeQuestionField(raw: unknown, i = 0): QuestionField | null {
  if (!raw || typeof raw !== "object") return null;
  const f = raw as Record<string, unknown>;
  const type = QUESTION_TYPE_IDS.includes(String(f.type)) ? String(f.type) : "text";
  const label = typeof f.label === "string" ? f.label.trim().slice(0, 300) : "";
  const description = typeof f.description === "string" ? f.description.trim().slice(0, 2000) : "";
  // An explanation may be just a block of text; everything else needs a label.
  if (!label && !(type === "explanation" && description)) return null;
  const id = typeof f.id === "string" && /^[A-Za-z0-9_-]{1,60}$/.test(f.id) ? f.id : `f${Date.now()}_${i}`;
  const out: QuestionField = {
    id,
    type,
    label,
    options: type === "choice" || type === "checkboxes" ? (typeof f.options === "string" ? f.options.slice(0, 2000) : "") : "",
    required: type === "explanation" ? false : f.required === true,
  };
  if (description) out.description = description;
  return out;
}

export function normalizeQuestionFields(raw: unknown): QuestionField[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: QuestionField[] = [];
  raw.slice(0, MAX_FIELDS).forEach((r, i) => {
    const f = normalizeQuestionField(r, i);
    if (!f) return;
    if (seen.has(f.id)) f.id = `${f.id}_${i}`;
    seen.add(f.id);
    out.push(f);
  });
  return out;
}

/** Read a stored fields JSON string (questionnaire.fields, leadForm.fields). */
export function parseQuestionFields(json: string | null | undefined): QuestionField[] {
  try {
    const v = JSON.parse(json || "[]");
    if (!Array.isArray(v)) return [];
    return v
      .filter((f) => f && typeof f === "object" && typeof f.id === "string")
      .map((f) => ({
        id: String(f.id),
        type: QUESTION_TYPE_IDS.includes(String(f.type)) ? String(f.type) : "text",
        label: String(f.label ?? ""),
        options: String(f.options ?? ""),
        required: f.required === true && f.type !== "explanation",
        ...(typeof f.description === "string" && f.description ? { description: f.description } : {}),
      }));
  } catch {
    return [];
  }
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function validDate(v: string): boolean {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v);
  if (!m) return false;
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  if (mo < 1 || mo > 12 || d < 1) return false;
  const days = new Date(Date.UTC(y, mo, 0)).getUTCDate();
  return d <= days;
}

/** Check one non-empty answer's format. Returns an error message or "". */
export function answerFormatError(field: QuestionField, value: string): string {
  const v = value.trim();
  const name = field.label || "This question";
  switch (field.type) {
    case "email":
      return EMAIL_RE.test(v) ? "" : `${name}: enter a valid email address.`;
    case "phone": {
      const digits = v.replace(/\D/g, "");
      return /^[+\d\s().\-]+$/.test(v) && digits.length >= 7 && digits.length <= 15 ? "" : `${name}: enter a valid phone number.`;
    }
    case "number":
      return /^-?\d+(\.\d+)?$/.test(v.replace(/,/g, "")) ? "" : `${name}: enter a number.`;
    case "date":
      return validDate(v) ? "" : `${name}: pick a date.`;
    case "datetime": {
      const m = /^(\d{4}-\d{2}-\d{2})T(\d{2}):(\d{2})$/.exec(v);
      return m && validDate(m[1]) && Number(m[2]) < 24 && Number(m[3]) < 60 ? "" : `${name}: pick a date and a time.`;
    }
    case "choice": {
      const opts = fieldOptions(field);
      return opts.length === 0 || opts.includes(v) ? "" : `${name}: choose one of the options.`;
    }
    case "checkboxes": {
      const opts = fieldOptions(field);
      const picked = splitMulti(v);
      return opts.length === 0 || picked.every((p) => opts.includes(p)) ? "" : `${name}: choose from the options shown.`;
    }
    default:
      return "";
  }
}

export type AnswerCheck =
  | { ok: true; answers: Record<string, string> }
  | { ok: false; error: string; fieldId: string };

/**
 * Validate and clean answers against the fields. Unknown keys are dropped,
 * answers are trimmed and capped. With { draft: true } (autosave) nothing is
 * required and formats are not checked, only cleaned.
 */
export function validateAnswers(fields: QuestionField[], raw: unknown, opts: { draft?: boolean; maxLength?: number } = {}): AnswerCheck {
  const src = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const max = opts.maxLength ?? MAX_ANSWER_LENGTH;
  const answers: Record<string, string> = {};
  for (const f of fields) {
    if (!isAnswerable(f)) continue;
    let v = src[f.id];
    if (Array.isArray(v)) v = joinMulti(v.map(String));
    const s = typeof v === "string" || typeof v === "number" ? String(v).trim().slice(0, max) : "";
    if (!s) {
      if (f.required && !opts.draft) return { ok: false, error: `Please answer: ${f.label || "a required question"}`, fieldId: f.id };
      continue;
    }
    if (!opts.draft) {
      const err = answerFormatError(f, s);
      if (err) return { ok: false, error: err, fieldId: f.id };
    }
    answers[f.id] = f.type === "checkboxes" ? joinMulti(splitMulti(s)) : s;
  }
  return { ok: true, answers };
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

function prettyDate(v: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v);
  if (!m) return v;
  return `${MONTHS[Number(m[2]) - 1] ?? m[2]} ${Number(m[3])}, ${m[1]}`;
}

/** Human-readable answer for inbox logs and response views. */
export function formatAnswer(field: Pick<QuestionField, "type">, value: string): string {
  if (!value) return "";
  if (field.type === "date") return prettyDate(value);
  if (field.type === "datetime") {
    const m = /^(\d{4}-\d{2}-\d{2})T(\d{2}):(\d{2})$/.exec(value);
    if (!m) return value;
    const h = Number(m[2]);
    const ampm = h >= 12 ? "PM" : "AM";
    const h12 = h % 12 === 0 ? 12 : h % 12;
    return `${prettyDate(m[1])}, ${h12}:${m[3]} ${ampm}`;
  }
  return value;
}

/** "Label\nAnswer" blocks for the Studio inbox, in question order. */
export function answersAsText(fields: QuestionField[], answers: Record<string, string>): string {
  return fields
    .filter((f) => isAnswerable(f) && answers[f.id])
    .map((f) => `${f.label}\n${formatAnswer(f, answers[f.id])}`)
    .join("\n\n");
}
