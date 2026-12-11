// M74 / M75 / M78: the photographer's project stages and types, the projects
// list (sort, search, filters) and archive filtering. Pure helpers, safe in
// the browser; database reads and writes live in project-stages-server.ts.

export interface StageDef {
  key: string; // stored on Project.stage
  label: string;
  color: string; // a STAGE_COLORS id
  order: number;
}

export interface ProjectTypeDef {
  id: string;
  name: string;
  color: string;
  order: number;
}

// Literal class names so Tailwind keeps them.
export const STAGE_COLORS: { id: string; label: string; dot: string; chip: string }[] = [
  { id: "slate", label: "Grey", dot: "bg-slate-400", chip: "bg-slate-100 text-slate-700" },
  { id: "amber", label: "Amber", dot: "bg-amber-400", chip: "bg-amber-100 text-amber-800" },
  { id: "orange", label: "Orange", dot: "bg-orange-400", chip: "bg-orange-100 text-orange-800" },
  { id: "rose", label: "Rose", dot: "bg-rose-400", chip: "bg-rose-100 text-rose-700" },
  { id: "violet", label: "Violet", dot: "bg-violet-400", chip: "bg-violet-100 text-violet-700" },
  { id: "indigo", label: "Indigo", dot: "bg-indigo-400", chip: "bg-indigo-100 text-indigo-700" },
  { id: "sky", label: "Sky", dot: "bg-sky-400", chip: "bg-sky-100 text-sky-700" },
  { id: "teal", label: "Teal", dot: "bg-teal-400", chip: "bg-teal-100 text-teal-700" },
  { id: "emerald", label: "Green", dot: "bg-emerald-500", chip: "bg-emerald-100 text-emerald-700" },
];

export function colorClasses(id: string | undefined | null) {
  return STAGE_COLORS.find((c) => c.id === id) ?? STAGE_COLORS[0];
}

// Same keys as PROJECT_STAGES in studio.ts, so existing projects keep working.
export const DEFAULT_STAGES: StageDef[] = [
  { key: "INQUIRY", label: "Inquiry", color: "amber", order: 0 },
  { key: "BOOKED", label: "Booked", color: "sky", order: 1 },
  { key: "IN_PROGRESS", label: "In Progress", color: "violet", order: 2 },
  { key: "DELIVERED", label: "Delivered", color: "teal", order: 3 },
  { key: "COMPLETE", label: "Complete", color: "emerald", order: 4 },
];

/**
 * New inquiries (website and lead forms) and new bookings create cards in
 * these stages, so they can be renamed, recoloured and moved but not deleted.
 */
export const PROTECTED_STAGE_KEYS = ["INQUIRY", "BOOKED"];

export const STAGE_LIMITS = { label: 40, count: 20, typeName: 60, typeCount: 40 };

/** The photographer's stages, or the built-in ones until they customise them. */
export function resolveStages(rows: { key: string; label: string; color: string; order: number }[]): StageDef[] {
  if (!rows.length) return DEFAULT_STAGES.map((s) => ({ ...s }));
  const sorted = [...rows]
    .sort((a, b) => a.order - b.order || a.key.localeCompare(b.key))
    .map((r, i) => ({
      key: r.key,
      label: r.label || DEFAULT_STAGES.find((d) => d.key === r.key)?.label || r.key,
      color: r.color || DEFAULT_STAGES.find((d) => d.key === r.key)?.color || "slate",
      order: i,
    }));
  // The protected stages always exist (automatic cards land there).
  for (const key of PROTECTED_STAGE_KEYS) {
    if (!sorted.some((s) => s.key === key)) {
      const d = DEFAULT_STAGES.find((x) => x.key === key)!;
      sorted.splice(Math.min(d.order, sorted.length), 0, { ...d });
    }
  }
  return sorted.map((s, i) => ({ ...s, order: i }));
}

export function stageLabel(stages: StageDef[], key: string): string {
  return stages.find((s) => s.key === key)?.label ?? DEFAULT_STAGES.find((s) => s.key === key)?.label ?? key;
}

export function isValidStage(stages: StageDef[], key: unknown): key is string {
  return typeof key === "string" && stages.some((s) => s.key === key);
}

/** Where a project shows on the board: its stage, or the first stage if that stage is gone. */
export function stageForProject(stages: StageDef[], key: string): string {
  return stages.some((s) => s.key === key) ? key : stages[0]?.key ?? "INQUIRY";
}

export function neighbourStage(stages: StageDef[], key: string, dir: -1 | 1): string | null {
  const i = stages.findIndex((s) => s.key === key);
  const next = stages[i + dir];
  return i >= 0 && next ? next.key : null;
}

/** A stable key for a new stage: CUSTOM_<LABEL>, made unique. */
export function stageKeyFromLabel(label: string, existing: string[]): string {
  const base =
    "CUSTOM_" +
    (label
      .normalize("NFKD")
      .replace(/[̀-ͯ]/g, "")
      .toUpperCase()
      .replace(/[^A-Z0-9]+/g, "_")
      .replace(/^_+|_+$/g, "")
      .slice(0, 30) || "STAGE");
  const taken = new Set(existing);
  let key = base;
  for (let i = 2; taken.has(key); i++) key = `${base}_${i}`;
  return key;
}

/**
 * Validate a full stage list sent by the stage editor (rename, recolour,
 * reorder, add). Existing keys keep their key; entries without a key are new.
 */
export function normalizeStageList(
  input: unknown,
  current: StageDef[]
): { error: string } | { stages: StageDef[]; removed: string[] } {
  if (!Array.isArray(input) || !input.length) return { error: "Keep at least one stage" };
  if (input.length > STAGE_LIMITS.count) return { error: `Use up to ${STAGE_LIMITS.count} stages` };
  const known = new Set(current.map((s) => s.key));
  const out: StageDef[] = [];
  const keys: string[] = current.map((s) => s.key);
  const labels = new Set<string>();
  for (const raw of input) {
    const o = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
    const label = typeof o.label === "string" ? o.label.trim().slice(0, STAGE_LIMITS.label) : "";
    if (!label) return { error: "Every stage needs a name" };
    if (labels.has(label.toLowerCase())) return { error: `Two stages are called "${label}"` };
    labels.add(label.toLowerCase());
    const color = STAGE_COLORS.some((c) => c.id === o.color) ? String(o.color) : "slate";
    let key = typeof o.key === "string" ? o.key : "";
    if (key && !known.has(key)) return { error: "That stage no longer exists. Reload and try again." };
    if (!key) {
      key = stageKeyFromLabel(label, keys);
      keys.push(key);
    }
    if (out.some((s) => s.key === key)) return { error: "A stage appears twice" };
    out.push({ key, label, color, order: out.length });
  }
  const removed = current.map((s) => s.key).filter((k) => !out.some((s) => s.key === k));
  if (removed.length) return { error: "Delete stages one at a time so you can choose where their projects go" };
  return { stages: out, removed };
}

/** Check a stage delete: the stage exists, isn't protected, and its projects have somewhere to go. */
export function planStageDelete(
  stages: StageDef[],
  key: string,
  moveTo: string | null | undefined,
  projectsInStage: number
): { error: string } | { remaining: StageDef[]; moveTo: string | null } {
  if (!stages.some((s) => s.key === key)) return { error: "That stage doesn't exist" };
  if (PROTECTED_STAGE_KEYS.includes(key)) {
    return { error: `${stageLabel(stages, key)} can be renamed but not deleted: new ${key === "INQUIRY" ? "inquiries" : "bookings"} land there` };
  }
  const remaining = stages.filter((s) => s.key !== key).map((s, i) => ({ ...s, order: i }));
  if (!remaining.length) return { error: "Keep at least one stage" };
  if (projectsInStage > 0) {
    if (!moveTo || moveTo === key || !remaining.some((s) => s.key === moveTo)) {
      return { error: "Choose the stage its projects move to" };
    }
    return { remaining, moveTo };
  }
  return { remaining, moveTo: null };
}

export function normalizeTypeName(v: unknown): string {
  return typeof v === "string" ? v.trim().slice(0, STAGE_LIMITS.typeName) : "";
}

// ---------------------------------------------------------------- projects list

export interface ProjectListRow {
  id: string;
  name: string;
  stage: string;
  typeId: string;
  typeName: string;
  contactName: string;
  sessionDate: string; // ISO or ""
  valueCents: number | null;
  lastActivity: string; // ISO
  createdAt: string; // ISO
  archivedAt: string; // ISO or ""
}

export type ArchiveView = "active" | "archived" | "all";

export interface ProjectFilters {
  view: ArchiveView;
  q?: string;
  stage?: string;
  typeId?: string; // "none" = projects without a type
}

/** Archived projects only show in the Archived view (or All). */
export function filterProjects<T extends ProjectListRow>(rows: T[], f: ProjectFilters): T[] {
  const q = (f.q ?? "").trim().toLowerCase();
  return rows.filter((p) => {
    if (f.view === "active" && p.archivedAt) return false;
    if (f.view === "archived" && !p.archivedAt) return false;
    if (f.stage && p.stage !== f.stage) return false;
    if (f.typeId === "none" ? p.typeId : f.typeId && p.typeId !== f.typeId) return false;
    if (q && !`${p.name} ${p.contactName} ${p.typeName}`.toLowerCase().includes(q)) return false;
    return true;
  });
}

export type SortKey = "name" | "client" | "stage" | "type" | "session" | "value" | "activity";

/** Sort the list; blanks always go last. Stage sorts by the photographer's stage order. */
export function sortProjects<T extends ProjectListRow>(rows: T[], key: SortKey, dir: "asc" | "desc", stages: StageDef[]): T[] {
  const stageIndex = new Map(stages.map((s, i) => [s.key, i]));
  const val = (p: T): string | number | null => {
    switch (key) {
      case "name":
        return p.name.toLowerCase();
      case "client":
        return p.contactName ? p.contactName.toLowerCase() : null;
      case "stage":
        return stageIndex.get(p.stage) ?? 999;
      case "type":
        return p.typeName ? p.typeName.toLowerCase() : null;
      case "session":
        return p.sessionDate ? new Date(p.sessionDate).getTime() : null;
      case "value":
        return p.valueCents;
      case "activity":
        return new Date(p.lastActivity).getTime();
    }
  };
  const sign = dir === "asc" ? 1 : -1;
  return [...rows].sort((a, b) => {
    const x = val(a);
    const y = val(b);
    if (x === null && y === null) return a.name.localeCompare(b.name);
    if (x === null) return 1;
    if (y === null) return -1;
    if (x < y) return -sign;
    if (x > y) return sign;
    return a.name.localeCompare(b.name);
  });
}

/** Count active (not archived) projects per stage, for headers and the studio overview. */
export function countByStage(rows: { stage: string; archivedAt: string | Date | null }[], stages: StageDef[]): Record<string, number> {
  const out: Record<string, number> = Object.fromEntries(stages.map((s) => [s.key, 0]));
  for (const r of rows) {
    if (r.archivedAt) continue;
    const k = stageForProject(stages, r.stage);
    out[k] = (out[k] ?? 0) + 1;
  }
  return out;
}

/** Restoring puts a project back in its own stage, or the first stage if that stage was deleted. */
export function restoreStage(stages: StageDef[], key: string): string {
  return stageForProject(stages, key);
}

/** $1,234.00, the same format as fmtMoney in studio.ts (that file reads the database, so not usable in the browser). */
export function formatCents(cents: number): string {
  const sign = cents < 0 ? "-" : "";
  return `${sign}$${(Math.abs(cents) / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}
