"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";

type Folder = { id: string; name: string; slug: string | null; isPublic: boolean; password: string; sortBy: string; showOnHomepage: boolean };
type Col = { id: string; name: string; folderId: string | null; status: string };

export default function FoldersClient({ folders, collections, base }: { folders: Folder[]; collections: Col[]; base: string }) {
  const router = useRouter();
  const [name, setName] = useState("");
  const [busy, setBusy] = useState("");
  const [err, setErr] = useState("");
  const [open, setOpen] = useState<string | null>(folders[0]?.id ?? null);
  const [pw, setPw] = useState<Record<string, string>>(() => Object.fromEntries(folders.map((f) => [f.id, f.password])));
  const [copied, setCopied] = useState("");

  async function create(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim()) return;
    setBusy("new");
    const res = await fetch("/api/folders", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name }) });
    const d = await res.json().catch(() => ({}));
    setBusy("");
    if (!res.ok) return setErr(d.error || "Could not create the folder");
    setName("");
    setOpen(d.id);
    router.refresh();
  }
  async function patch(id: string, body: Record<string, unknown>) {
    setBusy(id);
    setErr("");
    const res = await fetch(`/api/folders/${id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    const d = await res.json().catch(() => ({}));
    setBusy("");
    if (!res.ok) {
      setErr(d.error || "Could not save");
      return null;
    }
    if (typeof d.password === "string") setPw((p) => ({ ...p, [id]: d.password }));
    router.refresh();
    return d;
  }
  async function remove(f: Folder) {
    if (!confirm(`Delete the folder “${f.name}”? The collections inside are kept.`)) return;
    await fetch(`/api/folders/${f.id}`, { method: "DELETE" });
    router.refresh();
  }

  return (
    <div className="max-w-3xl">
      <div className="flex items-center gap-3 mb-1">
        <Link href="/collections" className="text-sm text-neutral-500 underline">
          Collections
        </Link>
        <span className="text-neutral-300">/</span>
        <h1 className="text-2xl font-semibold text-neutral-900">Folders</h1>
      </div>
      <p className="text-sm text-neutral-500 mb-5">Put collections in a folder to share them with one link, for example every class of a school or every family of a mini-session day.</p>

      <form onSubmit={create} className="flex gap-2 mb-6">
        <input className="input" placeholder="New folder name" value={name} onChange={(e) => setName(e.target.value)} data-testid="folder-name" />
        <button className="btn-primary shrink-0 min-h-[44px]" disabled={busy === "new" || !name.trim()} data-testid="folder-create">
          Add folder
        </button>
      </form>
      {err && <p className="text-sm text-red-600 mb-4">{err}</p>}

      {folders.length === 0 ? (
        <p className="text-sm text-neutral-500">No folders yet.</p>
      ) : (
        <div className="space-y-3">
          {folders.map((f) => {
            const inside = collections.filter((c) => c.folderId === f.id);
            const outside = collections.filter((c) => c.folderId !== f.id);
            const link = f.slug ? `${base}${f.slug}` : "";
            return (
              <div key={f.id} className="card" data-testid="folder-card">
                <button className="w-full flex items-center justify-between gap-3 px-4 py-3 text-left min-h-[52px]" onClick={() => setOpen(open === f.id ? null : f.id)}>
                  <span className="font-medium text-sm">{f.name}</span>
                  <span className="text-xs text-neutral-500">
                    {inside.length} collection{inside.length === 1 ? "" : "s"}
                    {f.isPublic ? " · shared" : ""}
                    {pw[f.id] ? " · password" : ""}
                  </span>
                </button>
                {open === f.id && (
                  <div className="px-4 pb-4 space-y-4 border-t border-neutral-100 pt-4">
                    <label className="flex items-start gap-3 cursor-pointer">
                      <input type="checkbox" className="mt-0.5 h-5 w-5 accent-brand-600" checked={f.isPublic} onChange={(e) => patch(f.id, { isPublic: e.target.checked })} />
                      <span>
                        <span className="text-sm font-medium block">Share this folder with one link</span>
                        <span className="text-xs text-neutral-500 block">The page lists the published collections in the folder.</span>
                      </span>
                    </label>
                    {f.isPublic && link && (
                      <div className="flex flex-wrap items-center gap-2">
                        <a href={link} target="_blank" rel="noreferrer" className="text-sm underline break-all" data-testid="folder-link">
                          {link}
                        </a>
                        <button
                          className="btn-secondary !py-1.5 text-xs min-h-[36px]"
                          onClick={async () => {
                            await navigator.clipboard.writeText(link).catch(() => undefined);
                            setCopied(f.id);
                            setTimeout(() => setCopied(""), 1500);
                          }}
                        >
                          {copied === f.id ? "Copied!" : "Copy link"}
                        </button>
                        <a className="btn-secondary !py-1.5 text-xs min-h-[36px] inline-flex items-center" href={`/api/collections/export-details?folder=${f.id}`}>
                          Export details (CSV)
                        </a>
                      </div>
                    )}
                    <div>
                      <label className="label">Folder password (empty = none)</label>
                      <div className="flex flex-wrap gap-2">
                        <input className="input !w-auto flex-1 min-w-[10rem] font-mono" value={pw[f.id] || ""} onChange={(e) => setPw({ ...pw, [f.id]: e.target.value })} data-testid="folder-password" />
                        <button className="btn-secondary min-h-[44px]" disabled={busy === f.id} onClick={() => patch(f.id, pw[f.id]?.trim() ? { password: pw[f.id] } : { clearPassword: true })}>
                          Save
                        </button>
                        <button className="btn-secondary min-h-[44px]" disabled={busy === f.id} onClick={() => patch(f.id, { generatePassword: true })}>
                          Generate
                        </button>
                      </div>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      <label className="block">
                        <span className="label">Order of collections</span>
                        <select className="input" value={f.sortBy} onChange={(e) => patch(f.id, { sortBy: e.target.value })}>
                          <option value="name">Name (A to Z)</option>
                          <option value="date">Event date (newest first)</option>
                        </select>
                      </label>
                      <label className="flex items-center gap-3 cursor-pointer sm:mt-6">
                        <input type="checkbox" className="h-5 w-5 accent-brand-600" checked={f.showOnHomepage} onChange={(e) => patch(f.id, { showOnHomepage: e.target.checked })} />
                        <span className="text-sm">Show on my gallery homepage</span>
                      </label>
                    </div>
                    <div>
                      <p className="label">Collections in this folder</p>
                      {inside.length === 0 && <p className="text-xs text-neutral-500 mb-2">None yet.</p>}
                      <ul className="divide-y divide-neutral-100">
                        {inside.map((c) => (
                          <li key={c.id} className="flex items-center justify-between gap-3 py-1.5 text-sm">
                            <span className="truncate">
                              {c.name}
                              {c.status !== "PUBLISHED" ? <span className="text-xs text-neutral-400"> · not published</span> : null}
                            </span>
                            <button className="text-xs underline text-neutral-500 min-h-[36px] px-2" onClick={() => patch(f.id, { removeCollectionIds: [c.id] })}>
                              Remove
                            </button>
                          </li>
                        ))}
                      </ul>
                      {outside.length > 0 && (
                        <select
                          className="input mt-2"
                          value=""
                          onChange={(e) => e.target.value && patch(f.id, { addCollectionIds: [e.target.value] })}
                          aria-label="Add a collection to this folder"
                          data-testid="folder-add-collection"
                        >
                          <option value="">Add a collection…</option>
                          {outside.map((c) => (
                            <option key={c.id} value={c.id}>
                              {c.name}
                            </option>
                          ))}
                        </select>
                      )}
                    </div>
                    <button className="text-xs underline text-red-600 min-h-[36px]" onClick={() => remove(f)}>
                      Delete folder
                    </button>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
