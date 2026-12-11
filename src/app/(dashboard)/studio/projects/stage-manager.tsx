"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { colorClasses, PROTECTED_STAGE_KEYS, STAGE_COLORS, type ProjectTypeDef, type StageDef } from "@/lib/project-stages";

interface DraftStage {
  key?: string;
  label: string;
  color: string;
}

function ColorSelect({ value, onChange, label }: { value: string; onChange: (v: string) => void; label: string }) {
  return (
    <div className="relative shrink-0">
      <span className={`pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 w-3 h-3 rounded-full ${colorClasses(value).dot}`} />
      <select aria-label={label} className="input min-h-[44px] !w-[112px] !pl-8" value={value} onChange={(e) => onChange(e.target.value)}>
        {STAGE_COLORS.map((c) => (
          <option key={c.id} value={c.id}>
            {c.label}
          </option>
        ))}
      </select>
    </div>
  );
}

// M75: rename, recolour, reorder, add and delete stages (a stage in use asks
// where its projects go), and manage project types. The first save copies the
// built-in stages into the photographer's own list; keys never change, so
// existing projects keep their place.
export function StageManager({
  stages,
  types,
  projects,
  onClose,
}: {
  stages: StageDef[];
  types: ProjectTypeDef[];
  projects: { stage: string; typeId: string }[];
  onClose: () => void;
}) {
  const router = useRouter();
  const [tab, setTab] = useState<"stages" | "types">("stages");
  const [draft, setDraft] = useState<DraftStage[]>(stages.map((s) => ({ key: s.key, label: s.label, color: s.color })));
  const [deleting, setDeleting] = useState<{ key: string; moveTo: string } | null>(null);
  const [newType, setNewType] = useState({ name: "", color: "slate" });
  const [typeDraft, setTypeDraft] = useState<ProjectTypeDef[]>(types);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const countIn = (key: string) => projects.filter((p) => p.stage === key).length;
  const dirty = JSON.stringify(draft) !== JSON.stringify(stages.map((s) => ({ key: s.key, label: s.label, color: s.color })));

  function flash(m: string) {
    setNotice(m);
    setTimeout(() => setNotice(""), 4000);
  }

  function move(i: number, dir: -1 | 1) {
    const j = i + dir;
    if (j < 0 || j >= draft.length) return;
    const next = [...draft];
    [next[i], next[j]] = [next[j], next[i]];
    setDraft(next);
  }

  async function saveStages() {
    setBusy(true);
    setError("");
    const res = await fetch("/api/studio/project-stages", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ stages: draft }),
    });
    const out = await res.json().catch(() => ({}));
    setBusy(false);
    if (!res.ok) return setError(out.error ?? "Could not save");
    setDraft(out.stages.map((s: StageDef) => ({ key: s.key, label: s.label, color: s.color })));
    flash("Stages saved");
    router.refresh();
  }

  async function deleteStage(key: string, moveTo: string) {
    if (dirty && !confirm("Delete now? Unsaved changes to other stages will be lost.")) return;
    setBusy(true);
    setError("");
    const res = await fetch(`/api/studio/project-stages/${encodeURIComponent(key)}?moveTo=${encodeURIComponent(moveTo)}`, { method: "DELETE" });
    const out = await res.json().catch(() => ({}));
    setBusy(false);
    if (!res.ok) return setError(out.error ?? "Could not delete");
    setDeleting(null);
    setDraft(out.stages.map((s: StageDef) => ({ key: s.key, label: s.label, color: s.color })));
    flash(out.moved ? `Stage deleted; ${out.moved} project${out.moved === 1 ? "" : "s"} moved` : "Stage deleted");
    router.refresh();
  }

  async function typeRequest(url: string, method: string, body?: unknown) {
    setBusy(true);
    setError("");
    const res = await fetch(url, { method, headers: { "Content-Type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
    const out = await res.json().catch(() => ({}));
    setBusy(false);
    if (!res.ok) {
      setError(out.error ?? "Could not save");
      return null;
    }
    router.refresh();
    return out;
  }

  async function addType() {
    const out = await typeRequest("/api/studio/project-types", "POST", newType);
    if (out) {
      setTypeDraft([...typeDraft, out.type]);
      setNewType({ name: "", color: "slate" });
    }
  }

  async function moveType(i: number, dir: -1 | 1) {
    const j = i + dir;
    if (j < 0 || j >= typeDraft.length) return;
    const next = [...typeDraft];
    [next[i], next[j]] = [next[j], next[i]];
    setTypeDraft(next);
    await typeRequest("/api/studio/project-types", "PUT", { ids: next.map((t) => t.id) });
  }

  async function removeType(t: ProjectTypeDef) {
    const n = projects.filter((p) => p.typeId === t.id).length;
    if (!confirm(n ? `Delete "${t.name}"? ${n} project${n === 1 ? "" : "s"} will keep everything else and have no type.` : `Delete "${t.name}"?`)) return;
    const out = await typeRequest(`/api/studio/project-types/${t.id}`, "DELETE");
    if (out) setTypeDraft(typeDraft.filter((x) => x.id !== t.id));
  }

  return (
    <div className="fixed inset-0 bg-black/40 z-40 flex items-end sm:items-center justify-center sm:p-4" onClick={onClose}>
      <div className="bg-white rounded-t-xl sm:rounded-lg w-full max-w-xl max-h-[94vh] flex flex-col" onClick={(e) => e.stopPropagation()} role="dialog" aria-label="Stages and types">
        <div className="px-5 pt-5 border-b border-neutral-100">
          <h3 className="font-display text-lg">Stages & types</h3>
          <div className="flex gap-6 mt-2">
            {(["stages", "types"] as const).map((t) => (
              <button key={t} className={`pb-2.5 text-sm min-h-[44px] ${tab === t ? "tab-active" : "tab-inactive"}`} onClick={() => { setTab(t); setError(""); }}>
                {t === "stages" ? "Stages" : "Project types"}
              </button>
            ))}
          </div>
        </div>

        <div className="px-5 py-4 overflow-y-auto flex-1 space-y-3">
          {error ? <p className="text-sm text-red-600">{error}</p> : null}
          {notice ? <p className="text-sm text-emerald-700">{notice}</p> : null}

          {tab === "stages" ? (
            <>
              <p className="text-xs text-neutral-500">Your workflow from first inquiry to final delivery. Reorder with the arrows; colours show on the board and list.</p>
              {draft.map((s, i) => {
                const n = s.key ? countIn(s.key) : 0;
                const protectedStage = s.key ? PROTECTED_STAGE_KEYS.includes(s.key) : false;
                return (
                  <div key={s.key ?? `new-${i}`} className="border border-neutral-200 rounded-md p-2 space-y-2">
                    <div className="flex items-center gap-2">
                      <ColorSelect value={s.color} label={`Colour for ${s.label || "stage"}`} onChange={(v) => setDraft(draft.map((x, j) => (j === i ? { ...x, color: v } : x)))} />
                      <input
                        className="input min-h-[44px] flex-1 min-w-0"
                        aria-label="Stage name"
                        value={s.label}
                        maxLength={40}
                        onChange={(e) => setDraft(draft.map((x, j) => (j === i ? { ...x, label: e.target.value } : x)))}
                      />
                      <button className="min-w-[44px] min-h-[44px] text-neutral-500 disabled:opacity-30" aria-label="Move up" disabled={i === 0} onClick={() => move(i, -1)}>
                        ↑
                      </button>
                      <button className="min-w-[44px] min-h-[44px] text-neutral-500 disabled:opacity-30" aria-label="Move down" disabled={i === draft.length - 1} onClick={() => move(i, 1)}>
                        ↓
                      </button>
                    </div>
                    <div className="flex items-center justify-between gap-2 text-xs text-neutral-500 px-1">
                      <span>
                        {s.key ? `${n} project${n === 1 ? "" : "s"}` : "New, not saved yet"}
                        {protectedStage ? ` · new ${s.key === "INQUIRY" ? "inquiries" : "bookings"} land here, so it can't be deleted` : ""}
                      </span>
                      {protectedStage ? null : (
                        <button
                          className="underline text-red-600 min-h-[44px] px-1"
                          onClick={() => {
                            if (!s.key) return setDraft(draft.filter((_, j) => j !== i));
                            if (n === 0) {
                              if (confirm(`Delete the stage "${s.label}"?`)) deleteStage(s.key, "");
                              return;
                            }
                            setDeleting({ key: s.key, moveTo: draft.find((x) => x.key && x.key !== s.key)?.key ?? "" });
                          }}
                        >
                          Delete
                        </button>
                      )}
                    </div>
                    {deleting && deleting.key === s.key ? (
                      <div className="bg-red-50 rounded-md p-3 space-y-2">
                        <p className="text-sm text-red-800">
                          Move its {n} project{n === 1 ? "" : "s"} (archived ones included) to:
                        </p>
                        <div className="flex gap-2 flex-wrap">
                          <select className="input min-h-[44px] !w-auto flex-1" value={deleting.moveTo} onChange={(e) => setDeleting({ ...deleting, moveTo: e.target.value })} aria-label="Move projects to">
                            {draft
                              .filter((x) => x.key && x.key !== s.key)
                              .map((x) => (
                                <option key={x.key} value={x.key}>
                                  {x.label}
                                </option>
                              ))}
                          </select>
                          <button className="btn-danger min-h-[44px]" disabled={busy || !deleting.moveTo} onClick={() => deleteStage(deleting.key, deleting.moveTo)}>
                            Move and delete
                          </button>
                          <button className="btn-secondary min-h-[44px]" onClick={() => setDeleting(null)}>
                            Cancel
                          </button>
                        </div>
                      </div>
                    ) : null}
                  </div>
                );
              })}
              <button className="btn-secondary min-h-[44px] w-full" disabled={draft.length >= 20} onClick={() => setDraft([...draft, { label: "", color: "slate" }])}>
                + Add a stage
              </button>
            </>
          ) : (
            <>
              <p className="text-xs text-neutral-500">Label projects by kind of work (Wedding, Family, Brand) to filter the board and list.</p>
              {typeDraft.length === 0 ? <p className="text-sm text-neutral-400">No project types yet.</p> : null}
              {typeDraft.map((t, i) => (
                <div key={t.id} className="flex items-center gap-2">
                  <ColorSelect
                    value={t.color || "slate"}
                    label={`Colour for ${t.name}`}
                    onChange={(v) => {
                      setTypeDraft(typeDraft.map((x) => (x.id === t.id ? { ...x, color: v } : x)));
                      typeRequest(`/api/studio/project-types/${t.id}`, "PATCH", { color: v });
                    }}
                  />
                  <input
                    className="input min-h-[44px] flex-1 min-w-0"
                    aria-label="Type name"
                    value={t.name}
                    maxLength={60}
                    onChange={(e) => setTypeDraft(typeDraft.map((x) => (x.id === t.id ? { ...x, name: e.target.value } : x)))}
                    onBlur={(e) => {
                      const orig = types.find((x) => x.id === t.id)?.name;
                      if (e.target.value.trim() && e.target.value.trim() !== orig) typeRequest(`/api/studio/project-types/${t.id}`, "PATCH", { name: e.target.value });
                    }}
                  />
                  <button className="min-w-[44px] min-h-[44px] text-neutral-500 disabled:opacity-30" aria-label="Move up" disabled={i === 0 || busy} onClick={() => moveType(i, -1)}>
                    ↑
                  </button>
                  <button className="min-w-[44px] min-h-[44px] text-neutral-500 disabled:opacity-30" aria-label="Move down" disabled={i === typeDraft.length - 1 || busy} onClick={() => moveType(i, 1)}>
                    ↓
                  </button>
                  <button className="min-w-[44px] min-h-[44px] text-red-600" aria-label={`Delete ${t.name}`} onClick={() => removeType(t)}>
                    ✕
                  </button>
                </div>
              ))}
              <div className="flex items-center gap-2 pt-2 border-t border-neutral-100">
                <ColorSelect value={newType.color} label="Colour for the new type" onChange={(v) => setNewType({ ...newType, color: v })} />
                <input
                  className="input min-h-[44px] flex-1 min-w-0"
                  placeholder="New type, e.g. Wedding"
                  value={newType.name}
                  maxLength={60}
                  onChange={(e) => setNewType({ ...newType, name: e.target.value })}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && newType.name.trim()) addType();
                  }}
                />
                <button className="btn-primary min-h-[44px]" disabled={busy || !newType.name.trim()} onClick={addType}>
                  Add
                </button>
              </div>
            </>
          )}
        </div>

        <div className="px-5 py-3 border-t border-neutral-100 flex justify-end gap-2">
          <button className="btn-secondary min-h-[44px]" onClick={onClose}>
            {tab === "stages" && dirty ? "Cancel" : "Close"}
          </button>
          {tab === "stages" ? (
            <button className="btn-primary min-h-[44px]" disabled={busy || !dirty || draft.some((d) => !d.label.trim())} onClick={saveStages}>
              {busy ? "Saving…" : "Save stages"}
            </button>
          ) : null}
        </div>
      </div>
    </div>
  );
}
