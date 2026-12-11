"use client";

// E24 Sync: copy and paste settings (Ctrl/Cmd+Shift+C / V) with a group
// picker, sync this photo's edit to the selection or to similar photos, in
// Exact mode (same slider values) or Adapt mode (matches the resulting
// brightness and colour on each photo). Locked photos are never changed.

import { useEffect, useState } from "react";
import { DEFAULT_SYNC_GROUPS, neutralRecipe, type Recipe, type SyncGroup } from "@/lib/editor/recipe";
import { similarTo, type ImageStats } from "@/lib/editor/analysis";
import { syncRecipe } from "@/lib/editor/sync";
import { thumbStats } from "../render-client";
import { getStore, updateStates, useEditorStore, type EditorItem, type EditorState } from "../editor-store";
import { copyGroups } from "@/lib/editor/recipe";
import { isLocked, planBatch, type Clipboard } from "../edit-logic";
import { useEdit } from "./edit-context";
import { Chip, GroupPicker, Note, Progress, Toggle } from "./ui";

// Kept for the session (switching photos or tabs keeps them).
let clipboard: Clipboard | null = null;
let lastGroups: SyncGroup[] = DEFAULT_SYNC_GROUPS.slice();
let lastMode: "exact" | "adapt" = "exact";
const clipListeners = new Set<() => void>();

export function copySettings(item: EditorItem, recipe: Recipe, groups: SyncGroup[] = lastGroups) {
  clipboard = { recipe: JSON.parse(JSON.stringify(recipe)) as Recipe, groups: groups.slice(), fromId: item.photo.id };
  clipListeners.forEach((l) => l());
}

/** Paste onto the selection (or the current photo). Returns how many photos changed. */
export function pasteSettings(applyTo: (id: string, next: Recipe, extra?: Partial<EditorState>) => void): { count: number; locked: number } | null {
  if (!clipboard) return null;
  const s = getStore();
  const plan = planBatch(s.items, s.selected.length > 1 ? "selected" : "current", { currentId: s.currentId, selected: s.selected });
  for (const id of plan.ids) {
    const it = s.items.find((i) => i.photo.id === id);
    if (it) applyTo(id, copyGroups(clipboard.recipe, it.state.recipe ?? neutralRecipe(), clipboard.groups));
  }
  return { count: plan.ids.length, locked: plan.locked };
}

/** Stats with a fingerprint and histogram (from the cull analysis), or null. */
function savedStats(st: EditorState): ImageStats | null {
  const a = st.analysis as Record<string, unknown> | null;
  const s = a && typeof a.stats === "object" && a.stats ? (a.stats as ImageStats) : null;
  return s && typeof s.hash === "string" && Array.isArray(s.hist) && Number.isFinite(s.brightness) ? s : null;
}

export default function SyncPanel() {
  const { recipe, item, applyTo, notice } = useEdit();
  const selected = useEditorStore((s) => s.selected);
  const [groups, setGroupsState] = useState<SyncGroup[]>(lastGroups);
  const [mode, setModeState] = useState<"exact" | "adapt">(lastMode);
  const [progress, setProgress] = useState<{ done: number; total: number; label: string } | null>(null);
  const [, bump] = useState(0);
  const setGroups = (g: SyncGroup[]) => {
    lastGroups = g;
    setGroupsState(g);
  };
  const setMode = (m: "exact" | "adapt") => {
    lastMode = m;
    setModeState(m);
  };
  const locked = isLocked(item.state);

  async function syncTo(ids: string[], lockedCount: number, what: string) {
    if (!groups.length) return notice("Choose at least one group of settings.");
    if (!ids.length) return notice(lockedCount ? "Those photos are locked." : "No other photos to sync to.");
    setProgress({ done: 0, total: ids.length, label: "Syncing" });
    let sourceStats: ImageStats | null = null;
    if (mode === "adapt") {
      try {
        sourceStats = (await thumbStats(item.photo)).stats;
      } catch {
        sourceStats = null;
      }
    }
    let done = 0;
    for (const id of ids) {
      const it = getStore().items.find((i) => i.photo.id === id);
      if (!it) continue;
      let thumb = null;
      if (mode === "adapt") {
        try {
          thumb = (await thumbStats(it.photo)).thumb;
        } catch {
          thumb = null;
        }
      }
      const base = it.state.recipe ?? neutralRecipe();
      applyTo(id, syncRecipe(recipe, sourceStats, thumb, groups, mode, base));
      done++;
      setProgress({ done, total: ids.length, label: "Syncing" });
    }
    setProgress(null);
    notice(`Synced to ${done} ${what}${lockedCount ? `, ${lockedCount} locked skipped` : ""}.`);
  }

  async function syncSelected() {
    const s = getStore();
    const plan = planBatch(s.items, "selected", { currentId: s.currentId, selected: s.selected, skipId: item.photo.id });
    await syncTo(plan.ids, plan.locked, `selected photo${plan.ids.length === 1 ? "" : "s"}`);
  }

  async function syncSimilar() {
    const s = getStore();
    const others = s.items.filter((i) => i.photo.id !== item.photo.id).slice(0, 600);
    setProgress({ done: 0, total: others.length + 1, label: "Finding similar photos" });
    const statsOf = async (it: EditorItem): Promise<ImageStats | null> => {
      const saved = savedStats(it.state);
      if (saved) return saved;
      try {
        return (await thumbStats(it.photo)).stats;
      } catch {
        return null;
      }
    };
    const target = await statsOf(item);
    if (!target) {
      setProgress(null);
      return notice("Could not read this photo.");
    }
    const pool: { id: string; stats: ImageStats }[] = [];
    for (let i = 0; i < others.length; i++) {
      const st = await statsOf(others[i]);
      if (st) pool.push({ id: others[i].photo.id, stats: st });
      setProgress({ done: i + 2, total: others.length + 1, label: "Finding similar photos" });
    }
    const ids = similarTo(target, pool, 60);
    setProgress(null);
    if (!ids.length) return notice("No similar photos found in this project.");
    const plan = planBatch(getStore().items, "all", { currentId: null, selected: [], only: ids });
    await syncTo(plan.ids, plan.locked, `similar photo${plan.ids.length === 1 ? "" : "s"}`);
  }

  // Re-render when the clipboard changes (copy from the keyboard).
  useEffect(() => {
    const l = () => bump((n) => n + 1);
    clipListeners.add(l);
    return () => {
      clipListeners.delete(l);
    };
  }, []);

  const sel = planBatch(getStore().items, "selected", { currentId: item.photo.id, selected, skipId: item.photo.id });

  return (
    <div className="space-y-3 py-2">
      <GroupPicker value={groups} onChange={setGroups} />

      <div className="grid grid-cols-2 gap-2 border-t border-neutral-200 pt-3">
        <button
          type="button"
          className="btn-secondary"
          onClick={() => {
            copySettings(item, recipe, groups);
            notice("Settings copied. Paste them on other photos with Ctrl+Shift+V.");
          }}
        >
          Copy settings
        </button>
        <button
          type="button"
          className="btn-secondary"
          disabled={!clipboard}
          onClick={() => {
            const r = pasteSettings(applyTo);
            if (r) notice(`Pasted on ${r.count} photo${r.count === 1 ? "" : "s"}${r.locked ? `, ${r.locked} locked skipped` : ""}.`);
          }}
        >
          Paste settings
        </button>
      </div>
      <p className="font-mono text-[11px] text-neutral-500">Ctrl/Cmd + Shift + C to copy, + V to paste</p>

      <div className="border-t border-neutral-200 pt-3">
        <span className="label">Sync mode</span>
        <div className="grid grid-cols-2 gap-1.5">
          <Chip active={mode === "exact"} onClick={() => setMode("exact")}>
            Exact
          </Chip>
          <Chip active={mode === "adapt"} onClick={() => setMode("adapt")}>
            Adapt
          </Chip>
        </div>
        <Note>{mode === "exact" ? "Copies the same slider values." : "Matches the finished brightness and colour on each photo, so mixed light still looks the same."}</Note>
      </div>

      <div className="grid grid-cols-1 gap-2">
        <button type="button" className="btn-primary" disabled={!!progress || !sel.ids.length} onClick={syncSelected}>
          Sync to selected ({sel.ids.length})
        </button>
        <button type="button" className="btn-secondary" disabled={!!progress} onClick={syncSimilar}>
          Sync to similar photos
        </button>
        {progress && <Progress done={progress.done} total={progress.total} label={progress.label} />}
      </div>

      <div className="border-t border-neutral-200 pt-3">
        <Toggle
          checked={locked}
          onChange={(v) => updateStates([item.photo.id], (st) => ({ analysis: { ...(st.analysis ?? {}), locked: v } }))}
          label="Lock this photo"
        />
        <Note>A locked photo is skipped by sync, paste, presets on a selection and batch styles.</Note>
      </div>

      <div className="border-t border-neutral-200 pt-3">
        <a href="/editor?pro=1" className="btn-secondary w-full">
          Open Pro mode for layers
        </a>
      </div>
    </div>
  );
}
