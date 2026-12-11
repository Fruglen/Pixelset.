"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

interface DraftRow {
  id: string;
  name: string;
  createdAt: string;
  updatedAt: string;
  pages: number;
}

export function VersionsClient({ initial, activeId, unpublished }: { initial: DraftRow[]; activeId: string; unpublished: number }) {
  const router = useRouter();
  const [drafts, setDrafts] = useState(initial);
  const [active, setActive] = useState(activeId);
  const [name, setName] = useState("");
  const [busy, setBusy] = useState("");
  const [msg, setMsg] = useState("");
  const [err, setErr] = useState("");
  const [renaming, setRenaming] = useState<{ id: string; name: string } | null>(null);

  async function act(action: string, extra: Record<string, unknown> = {}, done = "") {
    setBusy(action + (extra.id ?? ""));
    setErr("");
    setMsg("");
    const res = await fetch("/api/website/drafts", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action, ...extra }),
    });
    const data = await res.json().catch(() => ({}));
    setBusy("");
    if (!res.ok) return setErr(data.error ?? "Something went wrong");
    setDrafts((data.drafts ?? []).map((d: DraftRow) => d));
    setActive(data.activeId ?? "");
    if (done) setMsg(done);
    router.refresh();
  }

  const activeDraft = drafts.find((d) => d.id === active);
  return (
    <div className="space-y-5">
      <div className="card p-4">
        <p className="text-sm">
          You are editing{" "}
          <span className="font-medium">{activeDraft ? `"${activeDraft.name}"` : "the working draft"}</span>
          {unpublished ? <span className="text-amber-700">, {unpublished} change{unpublished === 1 ? "" : "s"} not yet live</span> : <span className="text-neutral-500">, same as the live site</span>}.
        </p>
        <div className="flex flex-col sm:flex-row gap-2 mt-3">
          <input className="input min-h-[44px] flex-1" placeholder="Name this version, e.g. Spring refresh" value={name} maxLength={60} onChange={(e) => setName(e.target.value)} />
          <button className="btn-primary min-h-[44px]" disabled={!name.trim() || !!busy} onClick={() => act("save", { name }, `Saved "${name.trim()}". You are now editing it.`).then(() => setName(""))}>
            Save as new version
          </button>
        </div>
        {activeDraft ? (
          <button className="btn-secondary min-h-[44px] mt-2" disabled={!!busy} onClick={() => act("update", {}, `Saved your current work into "${activeDraft.name}".`)}>
            Save changes into &ldquo;{activeDraft.name}&rdquo;
          </button>
        ) : null}
        {msg ? <p className="text-sm text-emerald-700 mt-2">{msg}</p> : null}
        {err ? <p className="text-sm text-red-600 mt-2">{err}</p> : null}
      </div>

      {drafts.length === 0 ? (
        <p className="text-sm text-neutral-500">No saved versions yet. Name your current draft above to start one.</p>
      ) : (
        <ul className="card divide-y divide-neutral-100" data-versions>
          {drafts.map((d) => (
            <li key={d.id} className="px-4 py-3 flex flex-wrap items-center gap-x-3 gap-y-2" data-version={d.id}>
              <div className="flex-1 min-w-[12rem]">
                {renaming?.id === d.id ? (
                  <div className="flex gap-2">
                    <input className="input min-h-[44px]" value={renaming.name} maxLength={60} onChange={(e) => setRenaming({ id: d.id, name: e.target.value })} />
                    <button className="btn-secondary min-h-[44px]" onClick={() => act("rename", { id: d.id, name: renaming.name }).then(() => setRenaming(null))}>Save</button>
                  </div>
                ) : (
                  <p className="text-sm font-medium">
                    {d.name}
                    {d.id === active ? <span className="ml-2 text-[10px] uppercase tracking-wider bg-neutral-900 text-white rounded px-1.5 py-0.5">Editing</span> : null}
                  </p>
                )}
                <p className="text-xs text-neutral-500 mt-0.5">
                  {d.pages} page{d.pages === 1 ? "" : "s"} · saved {new Date(d.updatedAt).toLocaleString()}
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                {d.id !== active ? (
                  <button className="btn-secondary min-h-[44px] text-xs" disabled={!!busy} onClick={() => act("switch", { id: d.id }, `Now editing "${d.name}". Your previous work was saved first.`)}>
                    Switch to this
                  </button>
                ) : null}
                <button
                  className="btn-primary min-h-[44px] text-xs"
                  disabled={!!busy}
                  onClick={() => {
                    if (!confirm(`Publish "${d.name}"? It replaces what visitors see now.`)) return;
                    act("publish", { id: d.id }, `"${d.name}" is live.`);
                  }}
                >
                  Publish
                </button>
                <button className="text-xs underline text-neutral-500 min-h-[44px] px-1" onClick={() => setRenaming({ id: d.id, name: d.name })}>Rename</button>
                <button
                  className="text-xs underline text-red-600 min-h-[44px] px-1"
                  disabled={!!busy}
                  onClick={() => {
                    if (!confirm(`Delete the saved version "${d.name}"? Your current draft and live site are not changed.`)) return;
                    act("delete", { id: d.id }, "Version deleted.");
                  }}
                >
                  Delete
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
