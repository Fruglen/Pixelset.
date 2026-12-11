// M72: saved email templates (StudioEmailTemplate). Client-safe helpers for
// the templates screen and the compose box. Filling smart fields happens on
// the server (email-template-fill.ts), where the contact's data lives.

export const TEMPLATE_CATEGORIES: { id: string; label: string }[] = [
  { id: "GENERAL", label: "General" },
  { id: "INQUIRY", label: "Inquiry reply" },
  { id: "BOOKING", label: "Booking" },
  { id: "SESSION_PREP", label: "Session prep" },
  { id: "DELIVERY", label: "Gallery delivery" },
  { id: "PAYMENT", label: "Payment" },
  { id: "FOLLOW_UP", label: "Follow up" },
];

export function categoryLabel(id: string): string {
  return TEMPLATE_CATEGORIES.find((c) => c.id === id)?.label ?? "General";
}

export const TEMPLATE_LIMITS = { name: 120, subject: 300, body: 20000, perUser: 200 };

export interface TemplateInput {
  name: string;
  subject: string;
  body: string;
  category: string;
}

/** Validate a create / edit body; partial=true for edits that send only some fields. */
export function validateTemplateInput(raw: unknown, partial = false): { error: string } | { data: Partial<TemplateInput> } {
  const o = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const data: Partial<TemplateInput> = {};
  if (o.name !== undefined || !partial) {
    const name = typeof o.name === "string" ? o.name.trim() : "";
    if (!name) return { error: "Give the template a name" };
    if (name.length > TEMPLATE_LIMITS.name) return { error: `Keep the name under ${TEMPLATE_LIMITS.name} characters` };
    data.name = name;
  }
  if (o.subject !== undefined || !partial) {
    const subject = typeof o.subject === "string" ? o.subject.trim() : "";
    if (subject.length > TEMPLATE_LIMITS.subject) return { error: `Keep the subject under ${TEMPLATE_LIMITS.subject} characters` };
    data.subject = subject;
  }
  if (o.body !== undefined || !partial) {
    const body = typeof o.body === "string" ? o.body : "";
    if (!body.trim()) return { error: "Write the email body" };
    if (body.length > TEMPLATE_LIMITS.body) return { error: "That email is too long" };
    data.body = body;
  }
  if (o.category !== undefined || !partial) {
    const c = typeof o.category === "string" ? o.category : "GENERAL";
    data.category = TEMPLATE_CATEGORIES.some((x) => x.id === c) ? c : "GENERAL";
  }
  return { data };
}

/** "Welcome" -> "Welcome (copy)", then "Welcome (copy 2)"... avoiding names already used. */
export function duplicateName(name: string, existing: string[]): string {
  const base = name.replace(/ \(copy(?: \d+)?\)$/, "");
  const taken = new Set(existing.map((n) => n.toLowerCase()));
  let candidate = `${base} (copy)`;
  for (let i = 2; taken.has(candidate.toLowerCase()); i++) candidate = `${base} (copy ${i})`;
  return candidate.slice(0, TEMPLATE_LIMITS.name);
}

/** Smart field tokens still in a text after filling (nothing known for them). */
export function unresolvedTokens(text: string): string[] {
  const out = new Set<string>();
  for (const m of Array.from(text.matchAll(/\{\{\s*([a-z_]+(?:\.[a-z0-9_]+)?)\s*\}\}/g))) out.add(m[1]);
  return Array.from(out);
}

/** Insert a token at the cursor of a text field value. */
export function insertAt(value: string, token: string, start: number | null, end: number | null): { value: string; cursor: number } {
  const s = start ?? value.length;
  const e = end ?? s;
  return { value: value.slice(0, s) + token + value.slice(e), cursor: s + token.length };
}
