// M60: custom document variables. The photographer keeps a short list of
// { key, label, value } on StudioProfile.customVariablesJson and inserts them
// into contracts as {{custom.key}}. Pure helpers (no database).

export interface CustomVariable {
  key: string;
  label: string;
  value: string;
}

export const MAX_CUSTOM_VARIABLES = 40;

/** Turn a label like "Travel fee (per mile)" into a key like "travel_fee_per_mile". */
export function variableKeyFrom(label: string): string {
  return label
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 40);
}

export function normalizeCustomVariables(raw: unknown): CustomVariable[] {
  if (!Array.isArray(raw)) return [];
  const out: CustomVariable[] = [];
  const seen = new Set<string>();
  for (const r of raw.slice(0, MAX_CUSTOM_VARIABLES)) {
    if (!r || typeof r !== "object") continue;
    const v = r as Record<string, unknown>;
    const label = typeof v.label === "string" ? v.label.trim().slice(0, 80) : "";
    let key = typeof v.key === "string" && v.key.trim() ? variableKeyFrom(v.key) : variableKeyFrom(label);
    if (!key) continue;
    if (seen.has(key)) {
      let n = 2;
      while (seen.has(`${key}_${n}`)) n++;
      key = `${key}_${n}`;
    }
    seen.add(key);
    out.push({ key, label: label || key, value: typeof v.value === "string" ? v.value.slice(0, 2000) : "" });
  }
  return out;
}

export function parseCustomVariables(json: string | null | undefined): CustomVariable[] {
  try {
    return normalizeCustomVariables(JSON.parse(json || "[]"));
  } catch {
    return [];
  }
}

export function customVariableToken(key: string): string {
  return `{{custom.${key}}}`;
}

/** Smart field context entries for custom variables: { "custom.key": value }. */
export function customVariableContext(vars: CustomVariable[]): Record<string, string> {
  const ctx: Record<string, string> = {};
  for (const v of vars) if (v.value) ctx[`custom.${v.key}`] = v.value;
  return ctx;
}

/** Collapse a multi-line address into one line for running text. */
export function addressLine(address: string | null | undefined): string {
  return String(address ?? "")
    .split(/\r?\n/)
    .map((s) => s.trim())
    .filter(Boolean)
    .join(", ");
}

/** Smart field tokens still left in a text (not contract fields), e.g. ["client_address"]. */
export function unresolvedVariables(body: string): string[] {
  const out = new Set<string>();
  const re = /\{\{\s*([a-z_]+(?:\.[a-z0-9_]+)?)\s*\}\}/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(body))) out.add(m[1]);
  return Array.from(out);
}
