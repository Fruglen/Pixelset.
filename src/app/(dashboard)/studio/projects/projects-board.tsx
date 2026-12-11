"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { StageManager } from "./stage-manager";
import {
  colorClasses,
  filterProjects,
  formatCents,
  neighbourStage,
  sortProjects,
  stageForProject,
  type ArchiveView,
  type ProjectListRow,
  type ProjectTypeDef,
  type SortKey,
  type StageDef,
} from "@/lib/project-stages";

export interface ProjectRow extends ProjectListRow {
  notes: string;
  typeColor: string;
}

type Layout = "board" | "list";
const VIEW_KEY = "pixora.projects.view";

function shortDate(iso: string, withYear = false) {
  if (!iso) return "";
  return new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", ...(withYear ? { year: "numeric" } : {}) });
}

function relative(iso: string) {
  const days = Math.floor((Date.now() - new Date(iso).getTime()) / 86_400_000);
  if (days <= 0) return "Today";
  if (days === 1) return "Yesterday";
  if (days < 30) return `${days} days ago`;
  return shortDate(iso, true);
}

export function ProjectsBoard({
  projects,
  contacts,
  stages,
  types,
  initialView,
}: {
  projects: ProjectRow[];
  contacts: { id: string; name: string }[];
  stages: StageDef[];
  types: ProjectTypeDef[];
  initialView?: "archived";
}) {
  const router = useRouter();
  const [layout, setLayout] = useState<Layout>("board");
  const [archive, setArchive] = useState<ArchiveView>(initialView === "archived" ? "archived" : "active");
  const [showCreate, setShowCreate] = useState(false);
  const [showStages, setShowStages] = useState(false);
  const [name, setName] = useState("");
  const [contactId, setContactId] = useState("");
  const [stage, setStage] = useState(stages[0]?.key ?? "INQUIRY");
  const [typeId, setTypeId] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [dragId, setDragId] = useState("");
  const [dragOver, setDragOver] = useState("");
  const [toast, setToast] = useState("");

  // list view state
  const [q, setQ] = useState("");
  const [stageFilter, setStageFilter] = useState("");
  const [typeFilter, setTypeFilter] = useState("");
  const [sort, setSort] = useState<{ key: SortKey; dir: "asc" | "desc" }>({ key: "activity", dir: "desc" });
  const [selected, setSelected] = useState<Set<string>>(new Set());

  // M74: remember board or list per browser.
  useEffect(() => {
    const saved = typeof window !== "undefined" ? window.localStorage.getItem(VIEW_KEY) : null;
    if (saved === "list" || saved === "board") setLayout(saved);
  }, []);
  function chooseLayout(l: Layout) {
    setLayout(l);
    try {
      window.localStorage.setItem(VIEW_KEY, l);
    } catch {
      /* private mode */
    }
  }

  const archivedCount = projects.filter((p) => p.archivedAt).length;
  const effectiveLayout: Layout = archive === "archived" ? "list" : layout;
  const rows = useMemo(
    () =>
      sortProjects(
        filterProjects(projects, { view: archive, q, stage: stageFilter, typeId: typeFilter }),
        sort.key,
        sort.dir,
        stages
      ),
    [projects, archive, q, stageFilter, typeFilter, sort, stages]
  );
  const boardRows = useMemo(() => filterProjects(projects, { view: "active", q, typeId: typeFilter }), [projects, q, typeFilter]);

  function flash(m: string) {
    setToast(m);
    setTimeout(() => setToast(""), 5000);
  }

  async function patch(id: string, data: Record<string, unknown>) {
    const res = await fetch(`/api/studio/projects/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(data),
    });
    const out = await res.json().catch(() => ({}));
    if (!res.ok) flash(out.error ?? "Could not save");
    else if (out.feedback) flash(out.feedback);
    router.refresh();
    return res.ok;
  }

  async function bulk(action: "archive" | "restore" | "stage" | "delete", extra: Record<string, unknown> = {}) {
    const ids = Array.from(selected);
    if (!ids.length) return;
    if (action === "delete" && !confirm(`Delete ${ids.length} project${ids.length === 1 ? "" : "s"} for good? This can't be undone.`)) return;
    const res = await fetch("/api/studio/projects/bulk", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ids, action, ...extra }),
    });
    const out = await res.json().catch(() => ({}));
    if (!res.ok) return flash(out.error ?? "Could not update");
    const verb = action === "archive" ? "Archived" : action === "restore" ? "Restored" : action === "delete" ? "Deleted" : "Moved";
    flash(`${verb} ${out.count} project${out.count === 1 ? "" : "s"}`);
    setSelected(new Set());
    router.refresh();
  }

  async function create() {
    setBusy(true);
    setError("");
    const res = await fetch("/api/studio/projects", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name, contactId, stage, typeId: typeId || null }),
    });
    const data = await res.json().catch(() => ({}));
    setBusy(false);
    if (!res.ok) return setError(data.error ?? "Could not create");
    setShowCreate(false);
    setName("");
    setTypeId("");
    router.refresh();
  }

  async function archiveOne(p: ProjectRow) {
    if (await patch(p.id, { archived: true })) flash(`Archived "${p.name}". Find it under Archived.`);
  }

  function toggleSort(key: SortKey) {
    setSort((s) => (s.key === key ? { key, dir: s.dir === "asc" ? "desc" : "asc" } : { key, dir: key === "activity" || key === "value" || key === "session" ? "desc" : "asc" }));
  }

  function toggle(id: string) {
    setSelected((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });
  }

  const allSelected = rows.length > 0 && rows.every((r) => selected.has(r.id));
  const stageChip = (key: string) => {
    const s = stages.find((x) => x.key === key);
    const c = colorClasses(s?.color);
    return <span className={`text-[11px] px-2 py-0.5 rounded-full whitespace-nowrap ${c.chip}`}>{s?.label ?? key}</span>;
  };
  const typeChip = (p: ProjectRow) =>
    p.typeName ? <span className={`text-[10px] px-1.5 py-0.5 rounded-full whitespace-nowrap ${colorClasses(p.typeColor).chip}`}>{p.typeName}</span> : null;

  const SortHeader = ({ k, label, className = "" }: { k: SortKey; label: string; className?: string }) => (
    <th className={`px-3 py-2 font-medium text-left ${className}`} aria-sort={sort.key === k ? (sort.dir === "asc" ? "ascending" : "descending") : "none"}>
      <button className="inline-flex items-center gap-1 min-h-[36px] hover:text-neutral-900" onClick={() => toggleSort(k)}>
        {label}
        <span className="text-neutral-300">{sort.key === k ? (sort.dir === "asc" ? "▲" : "▼") : "↕"}</span>
      </button>
    </th>
  );

  return (
    <div className="space-y-4">
      {toast ? <p className="text-sm text-emerald-700" role="status">{toast}</p> : null}

      <div className="flex items-center justify-between gap-2 flex-wrap">
        <div className="inline-flex rounded-md border border-neutral-300 overflow-hidden text-sm" role="group" aria-label="Layout">
          {(["board", "list"] as const).map((l) => (
            <button
              key={l}
              className={`px-4 min-h-[44px] ${effectiveLayout === l ? "bg-neutral-900 text-white" : "bg-white text-neutral-700"} ${archive === "archived" && l === "board" ? "opacity-40" : ""}`}
              aria-pressed={effectiveLayout === l}
              disabled={archive === "archived" && l === "board"}
              onClick={() => chooseLayout(l)}
            >
              {l === "board" ? "Board" : "List"}
            </button>
          ))}
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          <button
            className={`text-sm px-3 min-h-[44px] rounded-md border ${archive === "archived" ? "bg-neutral-900 text-white border-neutral-900" : "border-neutral-300 text-neutral-700"}`}
            aria-pressed={archive === "archived"}
            onClick={() => {
              setArchive(archive === "archived" ? "active" : "archived");
              setSelected(new Set());
            }}
          >
            {archive === "archived" ? "← Active projects" : `Archived (${archivedCount})`}
          </button>
          <button className="btn-secondary min-h-[44px]" onClick={() => setShowStages(true)}>
            Stages & types
          </button>
          <button className="btn-primary min-h-[44px]" onClick={() => setShowCreate(true)}>
            + Project
          </button>
        </div>
      </div>

      <div className="flex gap-2 flex-wrap">
        <input className="input min-h-[44px] flex-1 min-w-[180px] sm:!w-64 sm:flex-none" placeholder="Search projects or clients" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search projects" />
        {effectiveLayout === "list" ? (
          <select className="input min-h-[44px] !w-auto" value={stageFilter} onChange={(e) => setStageFilter(e.target.value)} aria-label="Filter by stage">
            <option value="">All stages</option>
            {stages.map((s) => (
              <option key={s.key} value={s.key}>
                {s.label}
              </option>
            ))}
          </select>
        ) : null}
        {types.length ? (
          <select className="input min-h-[44px] !w-auto" value={typeFilter} onChange={(e) => setTypeFilter(e.target.value)} aria-label="Filter by type">
            <option value="">All types</option>
            {types.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
            <option value="none">No type</option>
          </select>
        ) : null}
      </div>
      {error ? <p className="text-sm text-red-600">{error}</p> : null}

      {effectiveLayout === "board" ? (
        <>
          <p className="text-sm text-neutral-500">
            Bookings land in <span className="font-medium">{stages.find((s) => s.key === "BOOKED")?.label ?? "Booked"}</span> automatically; drag cards (or use the arrows) to move them through your workflow.
          </p>
          <div className="overflow-x-auto -mx-4 px-4 md:mx-0 md:px-0 pb-2">
            <div className="flex gap-3 min-h-[420px]">
              {stages.map((s, si) => {
                const cards = boardRows.filter((p) => stageForProject(stages, p.stage) === s.key);
                const c = colorClasses(s.color);
                return (
                  <div
                    key={s.key}
                    className={`rounded-lg border p-2.5 flex flex-col gap-2 w-[260px] md:w-auto md:flex-1 md:min-w-[180px] shrink-0 ${
                      dragOver === s.key ? "border-neutral-900 bg-neutral-50" : "border-neutral-200 bg-neutral-50/50"
                    }`}
                    onDragOver={(e) => {
                      e.preventDefault();
                      setDragOver(s.key);
                    }}
                    onDragLeave={() => setDragOver("")}
                    onDrop={(e) => {
                      e.preventDefault();
                      setDragOver("");
                      if (dragId) patch(dragId, { stage: s.key });
                    }}
                  >
                    <p className="text-xs font-semibold uppercase tracking-wide text-neutral-500 px-1 flex items-center gap-1.5">
                      <span className={`w-2 h-2 rounded-full ${c.dot}`} />
                      {s.label} <span className="text-neutral-400 font-normal">({cards.length})</span>
                    </p>
                    {cards.map((p) => (
                      <div
                        key={p.id}
                        draggable
                        onDragStart={() => setDragId(p.id)}
                        onDragEnd={() => setDragId("")}
                        className="card p-3 cursor-grab active:cursor-grabbing bg-white"
                      >
                        <Link href={`/studio/projects/${p.id}`} className="text-sm font-medium leading-snug hover:underline block" draggable={false}>
                          {p.name}
                        </Link>
                        {p.contactName ? <p className="text-xs text-neutral-500 mt-0.5">{p.contactName}</p> : null}
                        <div className="flex items-center gap-1.5 mt-1 flex-wrap">
                          {typeChip(p)}
                          {p.sessionDate ? <span className="text-xs text-neutral-400">{shortDate(p.sessionDate)}</span> : null}
                        </div>
                        <div className="flex items-center justify-between mt-1 text-xs -mx-1">
                          <div className="flex">
                            <button
                              className="min-w-[44px] min-h-[44px] text-neutral-400 hover:text-neutral-900 disabled:opacity-30"
                              disabled={si === 0}
                              aria-label="Move to previous stage"
                              onClick={() => {
                                const k = neighbourStage(stages, s.key, -1);
                                if (k) patch(p.id, { stage: k });
                              }}
                            >
                              ←
                            </button>
                            <button
                              className="min-w-[44px] min-h-[44px] text-neutral-400 hover:text-neutral-900 disabled:opacity-30"
                              disabled={si === stages.length - 1}
                              aria-label="Move to next stage"
                              onClick={() => {
                                const k = neighbourStage(stages, s.key, 1);
                                if (k) patch(p.id, { stage: k });
                              }}
                            >
                              →
                            </button>
                          </div>
                          <button className="min-h-[44px] px-2 text-neutral-400 hover:text-neutral-900 underline" onClick={() => archiveOne(p)}>
                            Archive
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                );
              })}
            </div>
          </div>
        </>
      ) : (
        <>
          {selected.size ? (
            <div className="sticky top-0 z-10 bg-white border border-neutral-200 rounded-md p-2 flex items-center gap-2 flex-wrap shadow-sm">
              <span className="text-sm px-2">{selected.size} selected</span>
              {archive === "archived" ? (
                <>
                  <button className="btn-secondary min-h-[44px]" onClick={() => bulk("restore")}>
                    Restore
                  </button>
                  <button className="btn-danger min-h-[44px]" onClick={() => bulk("delete")}>
                    Delete
                  </button>
                </>
              ) : (
                <>
                  <button className="btn-secondary min-h-[44px]" onClick={() => bulk("archive")}>
                    Archive
                  </button>
                  <select
                    className="input min-h-[44px] !w-auto"
                    value=""
                    aria-label="Move selected to stage"
                    onChange={(e) => {
                      if (e.target.value) bulk("stage", { stage: e.target.value });
                    }}
                  >
                    <option value="">Move to stage…</option>
                    {stages.map((s) => (
                      <option key={s.key} value={s.key}>
                        {s.label}
                      </option>
                    ))}
                  </select>
                </>
              )}
              <button className="text-sm underline text-neutral-500 min-h-[44px] px-2" onClick={() => setSelected(new Set())}>
                Clear
              </button>
            </div>
          ) : null}

          {rows.length === 0 ? (
            <p className="text-sm text-neutral-500 py-10 text-center">
              {archive === "archived" ? "No archived projects. Archive finished work to keep your board tidy; it stays here to restore any time." : projects.length ? "No projects match." : "No projects yet."}
            </p>
          ) : (
            <>
              {/* Phone: cards */}
              <div className="md:hidden space-y-2">
                <label className="flex items-center gap-3 min-h-[44px] text-sm text-neutral-600 px-1">
                  <input type="checkbox" checked={allSelected} onChange={() => setSelected(allSelected ? new Set() : new Set(rows.map((r) => r.id)))} />
                  Select all
                  <select
                    className="input min-h-[44px] !w-auto ml-auto"
                    aria-label="Sort by"
                    value={`${sort.key}:${sort.dir}`}
                    onChange={(e) => {
                      const [key, dir] = e.target.value.split(":") as [SortKey, "asc" | "desc"];
                      setSort({ key, dir });
                    }}
                  >
                    <option value="activity:desc">Recent activity</option>
                    <option value="session:asc">Session date</option>
                    <option value="name:asc">Name A to Z</option>
                    <option value="client:asc">Client A to Z</option>
                    <option value="stage:asc">Stage</option>
                    <option value="value:desc">Value</option>
                  </select>
                </label>
                {rows.map((p) => (
                  <div key={p.id} className="card p-3 flex gap-3">
                    <input type="checkbox" className="mt-1 w-5 h-5" aria-label={`Select ${p.name}`} checked={selected.has(p.id)} onChange={() => toggle(p.id)} />
                    <Link href={`/studio/projects/${p.id}`} className="flex-1 min-w-0">
                      <span className="block text-sm font-medium truncate">{p.name}</span>
                      <span className="block text-xs text-neutral-500 truncate">{p.contactName || "No client"}</span>
                      <span className="flex items-center gap-1.5 mt-1.5 flex-wrap">
                        {stageChip(p.stage)}
                        {typeChip(p)}
                        {p.sessionDate ? <span className="text-xs text-neutral-500">{shortDate(p.sessionDate, true)}</span> : null}
                        {p.valueCents !== null ? <span className="text-xs text-neutral-500">{formatCents(p.valueCents)}</span> : null}
                      </span>
                      <span className="block text-[11px] text-neutral-400 mt-1">Active {relative(p.lastActivity).toLowerCase()}</span>
                    </Link>
                  </div>
                ))}
              </div>

              {/* Wider screens: sortable table */}
              <div className="hidden md:block card overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="text-xs uppercase tracking-wide text-neutral-400 border-b border-neutral-200">
                      <th className="px-3 py-2 w-10">
                        <input
                          type="checkbox"
                          aria-label="Select all"
                          checked={allSelected}
                          onChange={() => setSelected(allSelected ? new Set() : new Set(rows.map((r) => r.id)))}
                        />
                      </th>
                      <SortHeader k="name" label="Project" />
                      <SortHeader k="client" label="Client" />
                      <SortHeader k="stage" label="Stage" />
                      <SortHeader k="type" label="Type" />
                      <SortHeader k="session" label="Session" />
                      <SortHeader k="value" label="Value" className="text-right" />
                      <SortHeader k="activity" label="Last activity" />
                      <th className="px-3 py-2" />
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((p) => (
                      <tr key={p.id} className={`border-b border-neutral-100 hover:bg-neutral-50 ${selected.has(p.id) ? "bg-neutral-50" : ""}`}>
                        <td className="px-3 py-2">
                          <input type="checkbox" aria-label={`Select ${p.name}`} checked={selected.has(p.id)} onChange={() => toggle(p.id)} />
                        </td>
                        <td className="px-3 py-2 font-medium">
                          <Link href={`/studio/projects/${p.id}`} className="hover:underline">
                            {p.name}
                          </Link>
                        </td>
                        <td className="px-3 py-2 text-neutral-600">{p.contactName || <span className="text-neutral-300">None</span>}</td>
                        <td className="px-3 py-2">{stageChip(p.stage)}</td>
                        <td className="px-3 py-2">{typeChip(p) ?? <span className="text-neutral-300">None</span>}</td>
                        <td className="px-3 py-2 whitespace-nowrap text-neutral-600">{p.sessionDate ? shortDate(p.sessionDate, true) : <span className="text-neutral-300">None</span>}</td>
                        <td className="px-3 py-2 text-right whitespace-nowrap">{p.valueCents !== null ? formatCents(p.valueCents) : <span className="text-neutral-300">None</span>}</td>
                        <td className="px-3 py-2 whitespace-nowrap text-neutral-500">{relative(p.lastActivity)}</td>
                        <td className="px-3 py-2 text-right whitespace-nowrap">
                          {p.archivedAt ? (
                            <button className="text-xs underline text-neutral-600 min-h-[36px]" onClick={() => patch(p.id, { archived: false }).then((ok) => ok && flash(`Restored "${p.name}"`))}>
                              Restore
                            </button>
                          ) : (
                            <button className="text-xs underline text-neutral-500 min-h-[36px]" onClick={() => archiveOne(p)}>
                              Archive
                            </button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </>
      )}

      {showStages ? <StageManager stages={stages} types={types} projects={projects} onClose={() => setShowStages(false)} /> : null}

      {showCreate ? (
        <div className="fixed inset-0 bg-black/40 z-40 flex items-end sm:items-center justify-center sm:p-4" onClick={() => setShowCreate(false)}>
          <div className="bg-white rounded-t-xl sm:rounded-lg p-6 w-full max-w-md" onClick={(e) => e.stopPropagation()}>
            <h3 className="font-display text-lg mb-4">New project</h3>
            <div className="space-y-3">
              <div>
                <label className="label" htmlFor="np-name">
                  Name
                </label>
                <input id="np-name" className="input min-h-[44px]" autoFocus value={name} onChange={(e) => setName(e.target.value)} />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="label" htmlFor="np-contact">
                    Contact
                  </label>
                  <select id="np-contact" className="input min-h-[44px]" value={contactId} onChange={(e) => setContactId(e.target.value)}>
                    <option value="">None</option>
                    {contacts.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="label" htmlFor="np-stage">
                    Stage
                  </label>
                  <select id="np-stage" className="input min-h-[44px]" value={stage} onChange={(e) => setStage(e.target.value)}>
                    {stages.map((s) => (
                      <option key={s.key} value={s.key}>
                        {s.label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              <div>
                <label className="label" htmlFor="np-type">
                  Type
                </label>
                <select id="np-type" className="input min-h-[44px]" value={typeId} onChange={(e) => setTypeId(e.target.value)}>
                  <option value="">No type</option>
                  {types.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name}
                    </option>
                  ))}
                </select>
                {types.length === 0 ? <p className="text-xs text-neutral-500 mt-1">Add types like Wedding or Family under Stages & types.</p> : null}
              </div>
              <div className="flex justify-end gap-2 pt-1">
                <button className="btn-secondary min-h-[44px]" onClick={() => setShowCreate(false)}>
                  Cancel
                </button>
                <button className="btn-primary min-h-[44px]" disabled={busy || !name.trim()} onClick={create}>
                  {busy ? "Creating…" : "Create"}
                </button>
              </div>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
