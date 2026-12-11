"use client";

// E19 Presets: built-in looks plus the photographer's saved presets. A preset
// is a recipe and the groups of settings it applies; applying never touches
// crop, masks or retouching unless the preset was saved with them.

import { useEffect, useState } from "react";
import { DEFAULT_SYNC_GROUPS, SYNC_GROUPS, neutralRecipe, type Recipe, type SyncGroup } from "@/lib/editor/recipe";
import { getStore, useEditorStore } from "../editor-store";
import { BUILTIN_PRESETS, applyPresetTo, planBatch } from "../edit-logic";
import { useEdit } from "./edit-context";
import { GroupPicker, Note, jsonFetch } from "./ui";

interface SavedPreset {
  id: string;
  name: string;
  recipe: Recipe;
  groups: SyncGroup[];
}

interface Row {
  id: string;
  name: string;
  recipe: Recipe;
  groups: SyncGroup[];
  description?: string;
  saved?: boolean;
}

export default function PresetsPanel() {
  const { recipe, apply, applyTo, item, notice } = useEdit();
  const selected = useEditorStore((s) => s.selected);
  const [saved, setSaved] = useState<SavedPreset[]>([]);
  const [loadMsg, setLoadMsg] = useState("");
  const [saving, setSaving] = useState(false);
  const [showSave, setShowSave] = useState(false);
  const [name, setName] = useState("");
  const [groups, setGroups] = useState<SyncGroup[]>(DEFAULT_SYNC_GROUPS);
  const [openId, setOpenId] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    jsonFetch<{ presets: SavedPreset[] }>("/api/editor/presets").then((r) => {
      if (!live) return;
      if (r.ok) setSaved(Array.isArray(r.data.presets) ? r.data.presets : []);
      else if (r.status !== 401) setLoadMsg("Your saved presets could not be loaded.");
    });
    return () => {
      live = false;
    };
  }, []);

  const rows: Row[] = [...saved.map((p) => ({ ...p, saved: true })), ...BUILTIN_PRESETS];

  function applyRow(row: Row, toSelection: boolean) {
    if (!toSelection) {
      apply(applyPresetTo(recipe, row.recipe, row.groups));
      notice(`${row.name} applied.`);
      return;
    }
    const s = getStore();
    const plan = planBatch(s.items, "selected", { currentId: s.currentId, selected: s.selected });
    for (const id of plan.ids) {
      const it = s.items.find((i) => i.photo.id === id);
      if (it) applyTo(id, applyPresetTo(it.state.recipe ?? neutralRecipe(), row.recipe, row.groups));
    }
    notice(`${row.name} applied to ${plan.ids.length} photo${plan.ids.length === 1 ? "" : "s"}${plan.locked ? `, ${plan.locked} locked skipped` : ""}.`);
  }

  async function savePreset() {
    const n = name.trim();
    if (!n) return notice("Give the preset a name.");
    if (!groups.length) return notice("Choose at least one group of settings.");
    setSaving(true);
    const res = await jsonFetch<{ preset: SavedPreset }>("/api/editor/presets", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ name: n, recipe, groups }),
    });
    setSaving(false);
    if (!res.ok) return notice(res.error);
    setSaved((p) => [res.data.preset, ...p].sort((a, b) => a.name.localeCompare(b.name)));
    setShowSave(false);
    setName("");
    notice(`Preset "${res.data.preset.name}" saved.`);
  }

  async function rename(p: Row) {
    const n = window.prompt("New name for this preset", p.name);
    if (!n || !n.trim() || n.trim() === p.name) return;
    const res = await jsonFetch<{ preset: SavedPreset }>("/api/editor/presets", { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ id: p.id, name: n.trim() }) });
    if (!res.ok) return notice(res.error);
    setSaved((list) => list.map((x) => (x.id === p.id ? res.data.preset : x)));
  }

  async function update(p: Row) {
    if (!window.confirm(`Replace the settings in "${p.name}" with this photo's settings?`)) return;
    const res = await jsonFetch<{ preset: SavedPreset }>("/api/editor/presets", { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ id: p.id, recipe }) });
    if (!res.ok) return notice(res.error);
    setSaved((list) => list.map((x) => (x.id === p.id ? res.data.preset : x)));
    notice(`"${p.name}" updated.`);
  }

  async function remove(p: Row) {
    if (!window.confirm(`Delete the preset "${p.name}"?`)) return;
    const res = await jsonFetch<{ ok: true }>(`/api/editor/presets?id=${encodeURIComponent(p.id)}`, { method: "DELETE" });
    if (!res.ok) return notice(res.error);
    setSaved((list) => list.filter((x) => x.id !== p.id));
  }

  const groupLabel = (g: SyncGroup[]) => (g.length === SYNC_GROUPS.length ? "All settings" : SYNC_GROUPS.filter((x) => g.includes(x.id)).map((x) => x.label.split(" (")[0]).join(", "));

  return (
    <div className="space-y-3 py-2">
      {loadMsg && <Note tone="warn">{loadMsg}</Note>}
      <ul className="border-t border-neutral-200" aria-label="Presets">
        {rows.map((p) => {
          const open = openId === p.id;
          return (
            <li key={p.id} className="border-b border-neutral-200">
              <div className="flex items-center">
                <button type="button" className="flex min-h-[52px] flex-1 flex-col items-start justify-center px-1 text-left" onClick={() => setOpenId(open ? null : p.id)} aria-expanded={open}>
                  <span className="text-[14px] font-medium">{p.name}</span>
                  <span className="font-mono text-[10px] uppercase tracking-wide text-neutral-500">{p.saved ? "Saved" : "Built in"} · {groupLabel(p.groups)}</span>
                </button>
                <button type="button" className="btn-secondary !px-3 !py-1.5" onClick={() => applyRow(p, false)}>
                  Apply
                </button>
              </div>
              {open && (
                <div className="flex flex-wrap gap-x-4 pb-2 pl-1">
                  {p.description && <p className="w-full text-[12px] text-neutral-600">{p.description}</p>}
                  <button type="button" className="min-h-[44px] font-mono text-[11px] uppercase text-neutral-600 hover:text-ink disabled:opacity-40" disabled={selected.length < 2} onClick={() => applyRow(p, true)}>
                    Apply to selected ({selected.length})
                  </button>
                  {p.saved && (
                    <>
                      <button type="button" className="min-h-[44px] font-mono text-[11px] uppercase text-neutral-600 hover:text-ink" onClick={() => rename(p)}>
                        Rename
                      </button>
                      <button type="button" className="min-h-[44px] font-mono text-[11px] uppercase text-neutral-600 hover:text-ink" onClick={() => update(p)}>
                        Update from photo
                      </button>
                      <button type="button" className="min-h-[44px] font-mono text-[11px] uppercase text-neutral-600 hover:text-ink" onClick={() => remove(p)}>
                        Delete
                      </button>
                    </>
                  )}
                </div>
              )}
            </li>
          );
        })}
      </ul>

      {!showSave ? (
        <button type="button" className="btn-secondary w-full" onClick={() => setShowSave(true)}>
          Save this photo&apos;s settings as a preset
        </button>
      ) : (
        <div className="space-y-2 border border-neutral-200 p-3">
          <div>
            <label className="label" htmlFor="preset-name">
              Preset name
            </label>
            <input id="preset-name" className="input" value={name} maxLength={60} onChange={(e) => setName(e.target.value)} placeholder={`e.g. ${item.photo.filename.replace(/\.[^.]+$/, "")} look`} />
          </div>
          <GroupPicker value={groups} onChange={setGroups} />
          <div className="flex gap-2">
            <button type="button" className="btn-secondary flex-1" onClick={() => setShowSave(false)}>
              Cancel
            </button>
            <button type="button" className="btn-primary flex-1" onClick={savePreset} disabled={saving}>
              {saving ? "Saving…" : "Save preset"}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
