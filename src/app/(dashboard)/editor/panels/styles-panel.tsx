"use client";

// E15/E16/E17/E18 Styles: Pixora's built-in AI styles and the photographer's
// own styles, applied with a strength to this photo or as an AI batch edit
// to the selection or every photo in Edit. A style adapts to each photo
// (adaptToStyle on its 256 px thumbnail), so a dark and a bright frame both
// end up in the same look. Crops, masks and retouching stay as they are.

import { useEffect, useMemo, useState } from "react";
import { BUILTIN_STYLES, adaptToStyle, type EditorStyleData } from "@/lib/editor/style";
import { thumbStats } from "../render-client";
import { getStore, updateStates, useEditorStore, type Project, type StoreShape } from "../editor-store";
import { keepPhotoSpecific, planBatch, sampleIds, type BatchScope, type SliderDef } from "../edit-logic";
import { useEdit } from "./edit-context";
import { Chip, Note, Progress, Slider, Toggle, jsonFetch } from "./ui";

const STRENGTH: SliderDef = { path: "strength", label: "Strength", min: 0, max: 100, step: 1, def: 100, unit: "%" };
const NO_PROJECTS: Project[] = [];
type Source = "gallery" | "references" | "edits";

export default function StylesPanel() {
  const { item, applyTo, notice } = useEdit();
  const items = useEditorStore((s) => s.items);
  const selected = useEditorStore((s) => s.selected);
  const projectId = useEditorStore((s) => s.projectId);
  const storeProjects = useEditorStore((s) => (s as StoreShape & { projects?: Project[] }).projects ?? NO_PROJECTS);
  const [personal, setPersonal] = useState<EditorStyleData[]>([]);
  const [loadMsg, setLoadMsg] = useState("");
  const [styleId, setStyleId] = useState<string | null>(item.state.styleId ?? null);
  const [strength, setStrength] = useState(100);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [creating, setCreating] = useState<Source | null>(null);
  const [name, setName] = useState("");
  const [picked, setPicked] = useState<string[]>([]);
  const [createBusy, setCreateBusy] = useState(false);
  const [createMsg, setCreateMsg] = useState("");

  useEffect(() => {
    let live = true;
    jsonFetch<{ styles: EditorStyleData[] }>("/api/editor/styles").then((r) => {
      if (!live) return;
      if (r.ok) setPersonal(Array.isArray(r.data.styles) ? r.data.styles : []);
      else if (r.status !== 401) setLoadMsg("Your own styles could not be loaded. Built-in styles still work.");
    });
    return () => {
      live = false;
    };
  }, []);

  const all = useMemo(() => [...personal, ...BUILTIN_STYLES], [personal]);
  const style = all.find((s) => s.id === styleId) ?? null;
  const projects = storeProjects.length ? storeProjects : projectId ? [{ id: projectId, name: "This project", photoCount: items.length, sets: [] }] : NO_PROJECTS;

  async function applyStyle(scope: BatchScope) {
    if (!style) return;
    const s = getStore();
    const plan = planBatch(s.items, scope, { currentId: s.currentId, selected: s.selected });
    if (!plan.ids.length) {
      notice(plan.locked ? "Those photos are locked. Unlock them in Sync to change them." : "No photos to edit.");
      return;
    }
    setProgress({ done: 0, total: plan.ids.length });
    let done = 0, failed = 0;
    for (const id of plan.ids) {
      const it = getStore().items.find((i) => i.photo.id === id);
      if (!it) continue;
      try {
        const { thumb } = await thumbStats(it.photo);
        const adapted = adaptToStyle(thumb, style, strength);
        applyTo(id, keepPhotoSpecific(it.state.recipe, adapted), { styleId: style.id });
      } catch {
        failed++;
      }
      done++;
      setProgress({ done, total: plan.ids.length });
    }
    setProgress(null);
    const okCount = plan.ids.length - failed;
    notice(
      `${style.name} applied to ${okCount} photo${okCount === 1 ? "" : "s"}` +
        (plan.locked ? `, ${plan.locked} locked skipped` : "") +
        (failed ? `, ${failed} could not be read` : "") +
        ".",
    );
  }

  async function createStyle() {
    if (!creating) return;
    const n = name.trim();
    if (!n) {
      setCreateMsg("Give the style a name.");
      return;
    }
    setCreateBusy(true);
    setCreateMsg("");
    try {
      let body: Record<string, unknown>;
      if (creating === "gallery") {
        if (!picked.length) {
          setCreateMsg("Choose at least one gallery.");
          return;
        }
        body = { name: n, source: "gallery", collectionIds: picked };
        setCreateMsg("Learning from your galleries. This can take a minute.");
      } else {
        const ids = sampleIds(getStore().items, creating).slice(0, 300);
        if (!ids.length) {
          setCreateMsg(creating === "references" ? "Mark some photos as reference photos first (switch below)." : "Edit some photos in this project first.");
          return;
        }
        const samples: { stats: unknown; recipe?: unknown }[] = [];
        for (const id of ids) {
          const it = getStore().items.find((i) => i.photo.id === id);
          if (!it) continue;
          try {
            const { stats } = await thumbStats(it.photo);
            samples.push({ stats, recipe: it.state.recipe ?? undefined });
          } catch {
            // skip unreadable photos
          }
          setCreateMsg(`Reading photos ${samples.length}/${ids.length}…`);
        }
        if (!samples.length) {
          setCreateMsg("Could not read those photos.");
          return;
        }
        body = { name: n, source: creating, samples };
      }
      const res = await jsonFetch<{ style: EditorStyleData }>("/api/editor/styles", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      });
      if (!res.ok) {
        setCreateMsg(res.error);
        return;
      }
      setPersonal((p) => [res.data.style, ...p]);
      setStyleId(res.data.style.id);
      setCreating(null);
      setName("");
      setPicked([]);
      setCreateMsg("");
      notice(`Style "${res.data.style.name}" is ready.`);
    } finally {
      setCreateBusy(false);
    }
  }

  async function deleteStyle(s: EditorStyleData) {
    if (!window.confirm(`Delete the style "${s.name}"? Photos edited with it keep their edits.`)) return;
    const res = await jsonFetch<{ ok: true }>(`/api/editor/styles?id=${encodeURIComponent(s.id)}`, { method: "DELETE" });
    if (!res.ok) return notice(res.error);
    setPersonal((p) => p.filter((x) => x.id !== s.id));
    if (styleId === s.id) setStyleId(null);
  }

  const selCount = selected.length;
  const inEditCount = planBatch(items, "inEdit", { currentId: null, selected: [] }).ids.length;

  return (
    <div className="space-y-3 py-2">
      {loadMsg && <Note tone="warn">{loadMsg}</Note>}
      <ul className="border-t border-neutral-200" aria-label="Styles">
        {all.map((s) => {
          const own = s.source !== "builtin";
          return (
            <li key={s.id} className={`flex items-center border-b border-neutral-200 ${s.id === styleId ? "bg-neutral-50" : ""}`}>
              <button type="button" className="flex min-h-[52px] flex-1 flex-col items-start justify-center px-1 text-left" onClick={() => setStyleId(s.id === styleId ? null : s.id)} aria-pressed={s.id === styleId}>
                <span className={`text-[14px] ${s.id === styleId ? "font-bold" : ""}`}>
                  {s.name}
                  {item.state.styleId === s.id && <span className="ml-2 font-mono text-[10px] uppercase text-neutral-500">on this photo</span>}
                </span>
                <span className="font-mono text-[10px] uppercase tracking-wide text-neutral-500">
                  {own ? `Yours · from ${s.source === "gallery" ? "galleries" : s.source} · ${s.samples} photos` : "Built in"}
                </span>
                {s.description && <span className="text-[12px] text-neutral-600">{s.description}</span>}
              </button>
              {own && (
                <button type="button" className="h-11 w-11 text-neutral-500 hover:text-ink" aria-label={`Delete ${s.name}`} title="Delete style" onClick={() => deleteStyle(s)}>
                  ×
                </button>
              )}
            </li>
          );
        })}
      </ul>

      {style && (
        <div className="space-y-2">
          <Slider def={STRENGTH} value={strength} onChange={setStrength} />
          <button type="button" className="btn-primary w-full" disabled={!!progress} onClick={() => applyStyle("current")}>
            Apply to this photo
          </button>
          <div className="grid grid-cols-2 gap-2">
            <button type="button" className="btn-secondary" disabled={!!progress || selCount < 2} onClick={() => applyStyle("selected")}>
              Selected ({selCount})
            </button>
            <button type="button" className="btn-secondary" disabled={!!progress} onClick={() => applyStyle("inEdit")}>
              All in Edit ({inEditCount})
            </button>
          </div>
          {progress && <Progress done={progress.done} total={progress.total} label="Editing" />}
          <Note>Each photo gets its own exposure and colour to match the look. Crops, masks and retouching are kept. Locked photos are skipped.</Note>
        </div>
      )}

      <div className="border-t border-neutral-200 pt-3">
        <Toggle
          checked={item.state.reference}
          onChange={(v) => updateStates([item.photo.id], { reference: v })}
          label="Reference photo"
        />
        <Note>When you save an edit on a reference photo, Pixora refines the style it was edited with, so the style keeps learning your taste.</Note>
      </div>

      <div className="border-t border-neutral-200 pt-3">
        <span className="sheet-label">Create a style</span>
        <div className="mt-2 flex flex-wrap gap-1.5">
          <Chip active={creating === "gallery"} onClick={() => setCreating(creating === "gallery" ? null : "gallery")}>
            From past galleries
          </Chip>
          <Chip active={creating === "references"} onClick={() => setCreating(creating === "references" ? null : "references")}>
            From reference photos
          </Chip>
          <Chip active={creating === "edits"} onClick={() => setCreating(creating === "edits" ? null : "edits")}>
            From my edits
          </Chip>
        </div>
        {creating && (
          <div className="mt-3 space-y-2">
            <div>
              <label className="label" htmlFor="style-name">
                Style name
              </label>
              <input id="style-name" className="input" value={name} maxLength={60} onChange={(e) => setName(e.target.value)} placeholder="e.g. My wedding look" />
            </div>
            {creating === "gallery" && (
              <fieldset>
                <legend className="label">Galleries to learn from</legend>
                <ul className="max-h-56 overflow-auto border border-neutral-200">
                  {projects.map((p) => (
                    <li key={p.id} className="border-b border-neutral-200 last:border-b-0">
                      <label className="flex min-h-[44px] cursor-pointer items-center gap-2 px-2 text-[13px]">
                        <input
                          type="checkbox"
                          className="h-4 w-4 accent-neutral-900"
                          checked={picked.includes(p.id)}
                          onChange={() => setPicked(picked.includes(p.id) ? picked.filter((x) => x !== p.id) : [...picked, p.id])}
                        />
                        <span className="flex-1">{p.name}</span>
                        <span className="frame-no">{p.photoCount}</span>
                      </label>
                    </li>
                  ))}
                </ul>
                <Note>Pick delivered galleries that show the look you want. Pixora measures up to 300 finished photos.</Note>
              </fieldset>
            )}
            {creating === "references" && <Note>Uses the photos marked as reference in this project ({sampleIds(items, "references").length}) and their edits.</Note>}
            {creating === "edits" && <Note>Uses the photos you have edited in this project ({sampleIds(items, "edits").length}).</Note>}
            <button type="button" className="btn-primary w-full" onClick={createStyle} disabled={createBusy}>
              {createBusy ? "Creating…" : "Create style"}
            </button>
            {createMsg && <Note tone={createBusy ? "plain" : "warn"}>{createMsg}</Note>}
          </div>
        )}
      </div>
    </div>
  );
}
