// Website batch 2 (W36/W37): contact form custom questions, the redirect
// after sending, the marketing opt in, and the CSV export of submissions.
// Client safe (no database access).

export const FORM_FIELD_TYPES = [
  { value: "text", label: "Short answer" },
  { value: "textarea", label: "Long answer" },
  { value: "select", label: "Dropdown" },
  { value: "checkbox", label: "Tick box" },
  { value: "date", label: "Date" },
];

export interface FormFieldDef {
  key: string; // f0, f1, … (position in the block's list)
  label: string;
  type: "text" | "textarea" | "select" | "checkbox" | "date";
  required: boolean;
  options: string[];
}

export const MAX_FORM_FIELDS = 15;

export function parseFormFields(raw: unknown): FormFieldDef[] {
  if (!Array.isArray(raw)) return [];
  const out: FormFieldDef[] = [];
  raw.slice(0, MAX_FORM_FIELDS).forEach((r, i) => {
    if (!r || typeof r !== "object") return;
    const o = r as Record<string, unknown>;
    const label = String(o.label ?? "").trim().slice(0, 120);
    if (!label) return;
    const t = String(o.type ?? "text");
    const type = (["text", "textarea", "select", "checkbox", "date"].includes(t) ? t : "text") as FormFieldDef["type"];
    const options = String(o.options ?? "")
      .split("\n")
      .map((x) => x.trim())
      .filter(Boolean)
      .slice(0, 30);
    out.push({ key: `f${i}`, label, type: type === "select" && options.length === 0 ? "text" : type, required: o.required === true, options });
  });
  return out;
}

export interface FieldAnswer {
  label: string;
  value: string;
}

/** Check a visitor's answers against the block's questions. Unknown keys are
 *  ignored, so a visitor cannot add fields the photographer did not ask. */
export function validateAnswers(defs: FormFieldDef[], raw: unknown): { ok: true; answers: FieldAnswer[] } | { ok: false; error: string } {
  const given = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const answers: FieldAnswer[] = [];
  for (const d of defs) {
    const v = given[d.key];
    let value = typeof v === "boolean" ? (v ? "Yes" : "") : typeof v === "string" ? v.trim().slice(0, d.type === "textarea" ? 3000 : 300) : "";
    if (d.type === "checkbox") value = value && value !== "false" ? "Yes" : "";
    if (d.type === "select" && value && !d.options.includes(value)) return { ok: false, error: `Pick one of the choices for "${d.label}"` };
    if (d.type === "date" && value && !/^\d{4}-\d{2}-\d{2}$/.test(value)) return { ok: false, error: `Enter a date for "${d.label}"` };
    if (d.required && !value) return { ok: false, error: `"${d.label}" is required` };
    answers.push({ label: d.label, value: d.type === "checkbox" ? value || "No" : value });
  }
  return { ok: true, answers };
}

/** A redirect target is a page on the site ("/thank-you") or an https link. */
export function safeRedirect(raw: unknown): string {
  const v = String(raw ?? "").trim();
  if (!v) return "";
  if (/^\/(?!\/)[^\s"'<>\\]*$/.test(v)) return v.slice(0, 300);
  if (/^https:\/\/[^\s"'<>\\]+$/i.test(v)) return v.slice(0, 500);
  return "";
}

export function parseStoredFields(raw: string): FieldAnswer[] {
  try {
    const v = JSON.parse(raw || "[]");
    return Array.isArray(v) ? v.filter((x) => x && typeof x.label === "string").map((x) => ({ label: String(x.label), value: String(x.value ?? "") })) : [];
  } catch {
    return [];
  }
}

function csvCell(v: string): string {
  // Neutralise spreadsheet formulas, then quote.
  const safe = /^[=+\-@\t\r]/.test(v) ? `'${v}` : v;
  return `"${safe.replace(/"/g, '""')}"`;
}

export function messagesToCsv(
  rows: { createdAt: Date | string; kind: string; name: string; email: string; phone: string; subject: string; body: string; meta: string; fields: string; optIn: boolean }[]
): string {
  const extra: string[] = [];
  for (const r of rows) for (const f of parseStoredFields(r.fields)) if (!extra.includes(f.label)) extra.push(f.label);
  const head = ["Date", "Type", "Name", "Email", "Phone", "Subject", "Message", "Details", "Mailing list", ...extra];
  const lines = [head.map(csvCell).join(",")];
  for (const r of rows) {
    const f = parseStoredFields(r.fields);
    const by = new Map(f.map((x) => [x.label, x.value]));
    const date = typeof r.createdAt === "string" ? r.createdAt : r.createdAt.toISOString();
    lines.push(
      [date, r.kind, r.name, r.email, r.phone, r.subject, r.body, r.meta, r.optIn ? "Yes" : "No", ...extra.map((l) => by.get(l) ?? "")].map(csvCell).join(",")
    );
  }
  return lines.join("\r\n") + "\r\n";
}
