// Pixora Photo Editor: the pure logic behind the Cull view.
//
// No React, no DOM, no fetch: filtering, the keyboard map, smart culling
// (on-device stats + optional AI face results), stacks of near-duplicates,
// applying suggestions as flags, merging AI answers and a small task pool.
// Unit tested in tests/unit-editor-cull.test.ts.

import {
  cull,
  exposureIssues,
  exposureRecoverable,
  rejectThreshold,
  type CullInput,
  type CullResult,
  type ExposureIssue,
  type ImageStats,
} from "../../../lib/editor/analysis";
import type { ColorLabel, EditorItem, EditorState, Flag } from "./editor-store";

// ---------------------------------------------------------------- AI info

/** One face found by the AI check. Box in 0..1 of the photo. */
export interface AiFace {
  x: number;
  y: number;
  w: number;
  h: number;
  eyesClosed: boolean;
  looking: boolean;
  expression: string;
}

/** What POST /api/editor/ai-faces stores per photo (analysis.ai). */
export interface AiInfo {
  faces: AiFace[];
  eyesClosed: boolean;
  subject: string;
  scene: string;
  focusOnFace: boolean;
  score: number;
  verdict: "keep" | "maybe" | "reject";
  reason: string;
  at: string;
}

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);

/** On-device stats saved in state.analysis.stats, or null when the photo was not analysed yet. */
export function statsOf(state: EditorState): ImageStats | null {
  const a = state.analysis;
  if (!isObj(a) || !isObj(a.stats)) return null;
  const s = a.stats as unknown as ImageStats;
  if (typeof s.subjectSharpness !== "number" || typeof s.brightness !== "number" || typeof s.hash !== "string") return null;
  if (!Array.isArray(s.hist)) return null;
  return s;
}

/** AI face check result saved in state.analysis.ai, or null. */
export function aiOf(state: EditorState): AiInfo | null {
  const a = state.analysis;
  if (!isObj(a) || !isObj(a.ai)) return null;
  const ai = a.ai as unknown as AiInfo;
  if (!Array.isArray(ai.faces)) return null;
  return ai;
}

/** New analysis object with the stats stored (other keys such as ai are kept). */
export function withStats(state: EditorState, stats: ImageStats): Record<string, unknown> {
  return { ...(isObj(state.analysis) ? state.analysis : {}), stats, statsAt: new Date().toISOString() };
}

/** New analysis object with the AI result stored (other keys such as stats are kept). */
export function withAi(state: EditorState, ai: AiInfo): Record<string, unknown> {
  return { ...(isObj(state.analysis) ? state.analysis : {}), ai };
}

/**
 * Merge an ai-faces response into the current states. Returns one patch per
 * photo that got a result: { photoId: newAnalysis }.
 */
export function mergeAiResults(items: EditorItem[], results: Record<string, unknown>): Record<string, Record<string, unknown>> {
  const out: Record<string, Record<string, unknown>> = {};
  for (let i = 0; i < items.length; i++) {
    const it = items[i];
    const r = results[it.photo.id];
    if (!isObj(r) || !Array.isArray(r.faces)) continue;
    out[it.photo.id] = withAi(it.state, r as unknown as AiInfo);
  }
  return out;
}

// ---------------------------------------------------------------- smart cull

export interface CullSettings {
  /** 0..100, higher is stricter. */
  sensitivity: number;
  /** 0 = automatic (best of each group). */
  topPicks: number;
}

export interface CullInfo extends CullResult {
  /** Final score shown to the photographer (on-device score blended with the AI score). */
  finalScore: number;
  /** Number of photos in this near-duplicate group. */
  groupSize: number;
  blurry: boolean;
  eyesClosed: boolean;
  faceSoft: boolean;
  /** Exposure problems that matter for culling (under/over, blown, crushed). */
  exposure: ExposureIssue[];
  recoverable: boolean;
  aiScore: number | null;
}

const EXPOSURE_PROBLEMS: ExposureIssue[] = ["underexposed", "overexposed", "blown highlights", "crushed shadows"];

/** Faces as the analysis cull() wants them, from the AI result. */
export function facesForCull(ai: AiInfo | null): CullInput["faces"] {
  if (!ai || !ai.faces.length) return null;
  const closed = ai.faces.filter((f) => f.eyesClosed).length;
  return { count: ai.faces.length, eyesClosed: closed, faceSharp: ai.focusOnFace ? 0.9 : 0.1 };
}

/** Share of the AI score in the final score, when an AI score exists. */
export const AI_WEIGHT = 0.3;

/**
 * Smart cull on every analysed photo. Photos without stats are left out.
 * Returns a lookup by photo id.
 */
export function computeCull(items: EditorItem[], settings: CullSettings): Record<string, CullInfo> {
  const inputs: CullInput[] = [];
  const statsById: Record<string, ImageStats> = {};
  const aiById: Record<string, AiInfo | null> = {};
  for (let i = 0; i < items.length; i++) {
    const st = statsOf(items[i].state);
    if (!st) continue;
    const id = items[i].photo.id;
    const ai = aiOf(items[i].state);
    statsById[id] = st;
    aiById[id] = ai;
    inputs.push({ id, stats: st, faces: facesForCull(ai) });
  }
  if (!inputs.length) return {};
  const results = cull(inputs, { sensitivity: settings.sensitivity, topPicks: settings.topPicks });
  const sizes: Record<number, number> = {};
  for (let i = 0; i < results.length; i++) sizes[results[i].group] = (sizes[results[i].group] ?? 0) + 1;
  const threshold = rejectThreshold(settings.sensitivity);

  const out: Record<string, CullInfo> = {};
  for (let i = 0; i < results.length; i++) {
    const r = results[i];
    const st = statsById[r.id];
    const ai = aiById[r.id];
    const aiScore = ai && ai.score > 0 ? ai.score : null;
    const finalScore = aiScore == null ? r.score : Math.round((1 - AI_WEIGHT) * r.score + AI_WEIGHT * aiScore);
    let tier = r.tier;
    const reasons = r.reasons.slice();
    if (tier !== "reject" && aiScore != null && finalScore < threshold) {
      tier = "reject";
      const t = reasons.indexOf("Top pick");
      if (t >= 0) reasons.splice(t, 1);
      reasons.push("AI rated it weak");
    }
    out[r.id] = {
      ...r,
      tier,
      reasons,
      finalScore,
      groupSize: sizes[r.group] ?? 1,
      blurry: reasons.includes("Blurry"),
      faceSoft: reasons.includes("Face out of focus"),
      eyesClosed: reasons.includes("Eyes closed") || !!ai?.eyesClosed,
      exposure: exposureIssues(st).filter((x) => EXPOSURE_PROBLEMS.includes(x)),
      recoverable: exposureRecoverable(st),
      aiScore,
    };
  }
  return out;
}

/** Plain-English reasons for one photo, deduplicated, without "Top pick" (the tier badge says that). */
export function reasonsFor(info: CullInfo | undefined): string[] {
  if (!info) return [];
  const out: string[] = [];
  for (let i = 0; i < info.reasons.length; i++) {
    const r = info.reasons[i];
    if (r === "Top pick" || out.includes(r)) continue;
    out.push(r);
  }
  return out;
}

export const TIER_LABEL: Record<CullResult["tier"], string> = { top: "Top pick", candidate: "Candidate", reject: "Reject" };

// ---------------------------------------------------------------- filters

export type FlagFilter = "all" | "picks" | "rejects" | "unflagged";
export type LabelFilter = "any" | "none" | Exclude<ColorLabel, "">;
export type AiFilter = "all" | "top" | "candidate" | "reject" | "issues" | "blur" | "eyes" | "exposure" | "inEdit" | "unanalysed";

export interface CullFilter {
  flag: FlagFilter;
  minStars: number;
  label: LabelFilter;
  ai: AiFilter;
}

export const DEFAULT_FILTER: CullFilter = { flag: "all", minStars: 0, label: "any", ai: "all" };

export function isDefaultFilter(f: CullFilter): boolean {
  return f.flag === "all" && f.minStars === 0 && f.label === "any" && f.ai === "all";
}

export function hasIssue(info: CullInfo | undefined, kind: "blur" | "eyes" | "exposure" | "any"): boolean {
  if (!info) return false;
  const blur = info.blurry || info.faceSoft;
  const eyes = info.eyesClosed;
  const exposure = info.exposure.length > 0 || !info.recoverable;
  if (kind === "blur") return blur;
  if (kind === "eyes") return eyes;
  if (kind === "exposure") return exposure;
  return blur || eyes || exposure;
}

export function matchesFilter(item: EditorItem, f: CullFilter, info: CullInfo | undefined): boolean {
  const s = item.state;
  if (f.flag === "picks" && s.flag !== "PICK") return false;
  if (f.flag === "rejects" && s.flag !== "REJECT") return false;
  if (f.flag === "unflagged" && s.flag !== "NONE") return false;
  if (f.minStars > 0 && s.rating < f.minStars) return false;
  if (f.label === "none" && s.label !== "") return false;
  if (f.label !== "any" && f.label !== "none" && s.label !== f.label) return false;
  switch (f.ai) {
    case "all":
      return true;
    case "top":
    case "candidate":
    case "reject":
      return !!info && info.tier === f.ai;
    case "issues":
      return hasIssue(info, "any");
    case "blur":
      return hasIssue(info, "blur");
    case "eyes":
      return hasIssue(info, "eyes");
    case "exposure":
      return hasIssue(info, "exposure");
    case "inEdit":
      return s.inEdit;
    case "unanalysed":
      return !info;
  }
  return true;
}

export function filterItems(items: EditorItem[], f: CullFilter, cullMap: Record<string, CullInfo>): EditorItem[] {
  return items.filter((it) => matchesFilter(it, f, cullMap[it.photo.id]));
}

// ---------------------------------------------------------------- stacks

export interface Tile {
  item: EditorItem;
  /** 1-based frame number in the whole project. */
  frame: number;
  /** Set when this tile stands for (or belongs to) a stack of near-duplicates. */
  stack: { group: number; size: number; expanded: boolean; best: boolean } | null;
}

/**
 * Grid tiles for the visible photos. With stacking on, each near-duplicate
 * group shows only its best frame (with a count) unless the group is expanded,
 * in which case every member shows, in place, the best one marked.
 */
export function buildTiles(
  visible: EditorItem[],
  allItems: EditorItem[],
  cullMap: Record<string, CullInfo>,
  opts: { stack: boolean; expanded: number[] },
): Tile[] {
  const frameOf: Record<string, number> = {};
  for (let i = 0; i < allItems.length; i++) frameOf[allItems[i].photo.id] = i + 1;
  if (!opts.stack) return visible.map((item) => ({ item, frame: frameOf[item.photo.id] ?? 0, stack: null }));

  // Group sizes among the visible photos, and which one represents the group.
  const members: Record<number, EditorItem[]> = {};
  for (let i = 0; i < visible.length; i++) {
    const info = cullMap[visible[i].photo.id];
    if (!info) continue;
    (members[info.group] = members[info.group] ?? []).push(visible[i]);
  }
  const rep: Record<number, string> = {};
  const groups = Object.keys(members);
  for (let g = 0; g < groups.length; g++) {
    const list = members[Number(groups[g])];
    const best = list.find((it) => cullMap[it.photo.id]?.groupBest) ?? list[0];
    rep[Number(groups[g])] = best.photo.id;
  }

  const tiles: Tile[] = [];
  const shown: Record<number, boolean> = {};
  for (let i = 0; i < visible.length; i++) {
    const item = visible[i];
    const info = cullMap[item.photo.id];
    const list = info ? members[info.group] : null;
    if (!info || !list || list.length < 2) {
      tiles.push({ item, frame: frameOf[item.photo.id] ?? 0, stack: null });
      continue;
    }
    const expanded = opts.expanded.includes(info.group);
    const isBest = rep[info.group] === item.photo.id;
    if (expanded) {
      tiles.push({ item, frame: frameOf[item.photo.id] ?? 0, stack: { group: info.group, size: list.length, expanded: true, best: isBest } });
      continue;
    }
    if (shown[info.group]) continue;
    shown[info.group] = true;
    const repItem = list.find((it) => it.photo.id === rep[info.group]) ?? item;
    tiles.push({ item: repItem, frame: frameOf[repItem.photo.id] ?? 0, stack: { group: info.group, size: list.length, expanded: false, best: true } });
  }
  return tiles;
}

/** Ids a stacked tile stands for (all members of its group among the visible photos). */
export function stackMembers(visible: EditorItem[], cullMap: Record<string, CullInfo>, group: number): string[] {
  return visible.filter((it) => cullMap[it.photo.id]?.group === group).map((it) => it.photo.id);
}

// ---------------------------------------------------------------- applying suggestions

/** Flag a tier suggests. Candidates suggest nothing. */
export function suggestedFlag(info: CullInfo | undefined): Flag | null {
  if (!info) return null;
  if (info.tier === "top") return "PICK";
  if (info.tier === "reject") return "REJECT";
  return null;
}

export interface SuggestionPlan {
  /** Photos whose flag would change: id -> new flag. */
  changes: { id: string; flag: Flag }[];
  /** Photos with a manual flag that the suggestion disagrees with (skipped unless overwrite). */
  conflicts: string[];
}

/**
 * Flags from the cull tiers: top picks become picks, rejects become rejects.
 * Only unflagged photos change unless overwrite is true.
 */
export function planSuggestions(items: EditorItem[], cullMap: Record<string, CullInfo>, overwrite: boolean): SuggestionPlan {
  const changes: { id: string; flag: Flag }[] = [];
  const conflicts: string[] = [];
  for (let i = 0; i < items.length; i++) {
    const it = items[i];
    const want = suggestedFlag(cullMap[it.photo.id]);
    if (!want || it.state.flag === want) continue;
    if (it.state.flag !== "NONE") {
      conflicts.push(it.photo.id);
      if (!overwrite) continue;
    }
    changes.push({ id: it.photo.id, flag: want });
  }
  return { changes, conflicts };
}

// ---------------------------------------------------------------- send to edit

/** Photos to send to Edit: the picks, or the selection when asked (or when there are no picks). */
export function sendToEditTargets(items: EditorItem[], selected: string[], source: "picks" | "selection"): string[] {
  if (source === "selection") return items.filter((it) => selected.includes(it.photo.id)).map((it) => it.photo.id);
  return items.filter((it) => it.state.flag === "PICK").map((it) => it.photo.id);
}

// ---------------------------------------------------------------- keyboard

export type CullAction =
  | { type: "grid" }
  | { type: "focus" }
  | { type: "back" }
  | { type: "move"; dx: number; dy: number; extend: boolean }
  | { type: "flag"; flag: Flag }
  | { type: "rating"; rating: number }
  | { type: "label"; label: ColorLabel }
  | { type: "selectAll" };

export interface KeyLike {
  key: string;
  shiftKey?: boolean;
  metaKey?: boolean;
  ctrlKey?: boolean;
  altKey?: boolean;
}

export const LABEL_KEYS: Record<string, Exclude<ColorLabel, "">> = { "6": "red", "7": "yellow", "8": "green", "9": "blue" };

/**
 * The Cull keyboard map. G grid, D (or Enter / Space) focus, Esc back to the
 * grid, arrows move (Shift extends the selection), P pick, X reject,
 * U unflag, 0-5 stars, 6 red, 7 yellow, 8 green, 9 blue, Backspace / Delete
 * clear the label, Cmd/Ctrl+A select all. Returns null for keys it ignores.
 */
export function keyAction(e: KeyLike, view: "grid" | "focus"): CullAction | null {
  const mod = !!(e.metaKey || e.ctrlKey);
  if (e.altKey) return null;
  const k = e.key;
  if (mod) {
    if (k === "a" || k === "A") return { type: "selectAll" };
    return null;
  }
  switch (k) {
    case "ArrowLeft":
      return { type: "move", dx: -1, dy: 0, extend: !!e.shiftKey };
    case "ArrowRight":
      return { type: "move", dx: 1, dy: 0, extend: !!e.shiftKey };
    case "ArrowUp":
      return view === "grid" ? { type: "move", dx: 0, dy: -1, extend: !!e.shiftKey } : { type: "move", dx: -1, dy: 0, extend: !!e.shiftKey };
    case "ArrowDown":
      return view === "grid" ? { type: "move", dx: 0, dy: 1, extend: !!e.shiftKey } : { type: "move", dx: 1, dy: 0, extend: !!e.shiftKey };
    case "Enter":
    case " ":
      return view === "grid" ? { type: "focus" } : null;
    case "Escape":
      return view === "focus" ? { type: "back" } : null;
    case "Backspace":
    case "Delete":
      return { type: "label", label: "" };
  }
  const lower = k.length === 1 ? k.toLowerCase() : k;
  if (lower === "g") return { type: "grid" };
  if (lower === "d") return { type: "focus" };
  if (lower === "p") return { type: "flag", flag: "PICK" };
  if (lower === "x") return { type: "flag", flag: "REJECT" };
  if (lower === "u") return { type: "flag", flag: "NONE" };
  if (/^[0-5]$/.test(k)) return { type: "rating", rating: Number(k) };
  if (LABEL_KEYS[k]) return { type: "label", label: LABEL_KEYS[k] };
  return null;
}

/** New index after a move in a grid of `cols` columns (clamped to the list). */
export function moveIndex(index: number, length: number, dx: number, dy: number, cols: number): number {
  if (length <= 0) return -1;
  const start = index < 0 ? 0 : index;
  const next = start + dx + dy * Math.max(1, cols);
  return Math.max(0, Math.min(length - 1, next));
}

/** Ids between two positions in an ordered list (inclusive), for Shift selection. */
export function rangeIds(order: string[], fromId: string | null, toId: string): string[] {
  const b = order.indexOf(toId);
  const a = fromId ? order.indexOf(fromId) : -1;
  if (b < 0) return [];
  if (a < 0) return [toId];
  const lo = Math.min(a, b), hi = Math.max(a, b);
  return order.slice(lo, hi + 1);
}

/** Next selection after a click: plain = just this, Shift = range from the anchor, Cmd/Ctrl = toggle. */
export function clickSelection(order: string[], selected: string[], anchor: string | null, id: string, mods: { shift?: boolean; toggle?: boolean }): string[] {
  if (mods.shift) return rangeIds(order, anchor, id);
  if (mods.toggle) {
    const next = selected.includes(id) ? selected.filter((x) => x !== id) : selected.concat(id);
    return next.length ? next : [id];
  }
  return [id];
}

// ---------------------------------------------------------------- counts and helpers

export interface CullCounts {
  total: number;
  picks: number;
  rejects: number;
  unflagged: number;
  analysed: number;
  top: number;
  candidate: number;
  reject: number;
  issues: number;
  inEdit: number;
}

export function countItems(items: EditorItem[], cullMap: Record<string, CullInfo>): CullCounts {
  const c: CullCounts = { total: items.length, picks: 0, rejects: 0, unflagged: 0, analysed: 0, top: 0, candidate: 0, reject: 0, issues: 0, inEdit: 0 };
  for (let i = 0; i < items.length; i++) {
    const s = items[i].state;
    if (s.flag === "PICK") c.picks++;
    else if (s.flag === "REJECT") c.rejects++;
    else c.unflagged++;
    if (s.inEdit) c.inEdit++;
    const info = cullMap[items[i].photo.id];
    if (!info) continue;
    c.analysed++;
    c[info.tier]++;
    if (hasIssue(info, "any")) c.issues++;
  }
  return c;
}

/** Photos still to analyse on the device (no stats yet), or all of them when redo is true. */
export function needsStats(items: EditorItem[], redo = false): EditorItem[] {
  return redo ? items.slice() : items.filter((it) => !statsOf(it.state));
}

export function chunk<T>(list: T[], size: number): T[][] {
  const out: T[][] = [];
  const n = Math.max(1, Math.floor(size));
  for (let i = 0; i < list.length; i += n) out.push(list.slice(i, i + n));
  return out;
}

/** Frame number in proof-sheet style: 1 -> "001". */
export function frameNo(n: number): string {
  return String(Math.max(0, n)).padStart(3, "0");
}

/**
 * Run `task` over `list` with at most `limit` running at once, stopping early
 * when `shouldStop()` turns true. Errors are counted, not thrown.
 */
export async function runPool<T>(
  list: T[],
  limit: number,
  task: (item: T, index: number) => Promise<void>,
  opts: { shouldStop?: () => boolean; onProgress?: (done: number, total: number) => void } = {},
): Promise<{ done: number; failed: number; stopped: boolean }> {
  let next = 0, done = 0, failed = 0;
  const total = list.length;
  const stop = () => !!opts.shouldStop?.();
  const worker = async () => {
    while (next < total && !stop()) {
      const i = next++;
      try {
        await task(list[i], i);
      } catch {
        failed++;
      }
      done++;
      opts.onProgress?.(done, total);
    }
  };
  const n = Math.max(1, Math.min(Math.floor(limit) || 1, total || 1));
  const workers: Promise<void>[] = [];
  for (let i = 0; i < n; i++) workers.push(worker());
  await Promise.all(workers);
  return { done, failed, stopped: stop() && done < total };
}
