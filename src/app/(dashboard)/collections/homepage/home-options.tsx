"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

const DETAILS = [
  { id: "about", label: "About text" },
  { id: "email", label: "Email" },
  { id: "phone", label: "Phone" },
  { id: "address", label: "Address" },
  { id: "tags", label: "Tag filter" },
  { id: "folders", label: "Shared folders" },
];
const SORTS = [
  { id: "newest", label: "Newest first" },
  { id: "oldest", label: "Oldest first" },
  { id: "event", label: "Event date" },
  { id: "name", label: "Name (A to Z)" },
];

// Gallery build 2026-12-11 (G98, G99): homepage password, order and what shows.
export default function HomeOptions({ initial, folders }: { initial: { password: string; sort: string; show: string }; folders: { id: string; name: string; show: boolean }[] }) {
  const router = useRouter();
  const [password, setPassword] = useState(initial.password);
  const [sort, setSort] = useState(initial.sort);
  const [show, setShow] = useState(initial.show.split(",").filter(Boolean));
  const [fshow, setFshow] = useState<Record<string, boolean>>(() => Object.fromEntries(folders.map((f) => [f.id, f.show])));
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  async function save(extra: Record<string, unknown> = {}) {
    setBusy(true);
    setMsg(null);
    const body: Record<string, unknown> = { sort, show: show.join(","), folders: fshow, ...extra };
    if (!("generatePassword" in extra) && !("clearPassword" in extra)) {
      if (password.trim()) body.password = password;
      else body.clearPassword = true;
    }
    const res = await fetch("/api/gallery-home", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    const d = await res.json().catch(() => ({}));
    setBusy(false);
    if (!res.ok) return setMsg({ ok: false, text: d.error || "Could not save" });
    if (typeof d.password === "string") setPassword(d.password);
    setMsg({ ok: true, text: "Saved. It is live on your homepage now." });
    router.refresh();
  }

  return (
    <div className="space-y-4" data-testid="home-options">
      <div>
        <label className="block text-xs font-medium text-neutral-600 mb-1">Homepage password (empty = open to everyone)</label>
        <input className="input font-mono" value={password} onChange={(e) => setPassword(e.target.value)} data-testid="home-password" />
        <div className="flex gap-2 mt-2">
          <button type="button" className="btn-secondary text-xs min-h-[40px]" disabled={busy} onClick={() => save({ generatePassword: true })} data-testid="home-password-generate">
            Generate
          </button>
          {password && (
            <button type="button" className="btn-secondary text-xs min-h-[40px]" disabled={busy} onClick={() => save({ clearPassword: true }).then(() => setPassword(""))}>
              Remove
            </button>
          )}
        </div>
      </div>
      <div>
        <label className="block text-xs font-medium text-neutral-600 mb-1">Order of collections</label>
        <select className="input" value={sort} onChange={(e) => setSort(e.target.value)}>
          {SORTS.map((s) => (
            <option key={s.id} value={s.id}>
              {s.label}
            </option>
          ))}
        </select>
      </div>
      <div>
        <p className="text-xs font-medium text-neutral-600 mb-1">Show on the homepage</p>
        {DETAILS.map((d) => (
          <label key={d.id} className="flex items-center gap-2 py-1.5 text-sm cursor-pointer">
            <input type="checkbox" className="h-5 w-5" checked={show.includes(d.id)} onChange={(e) => setShow(e.target.checked ? [...show, d.id] : show.filter((x) => x !== d.id))} />
            {d.label}
          </label>
        ))}
      </div>
      {folders.length > 0 && (
        <div>
          <p className="text-xs font-medium text-neutral-600 mb-1">Shared folders to list</p>
          {folders.map((f) => (
            <label key={f.id} className="flex items-center gap-2 py-1.5 text-sm cursor-pointer">
              <input type="checkbox" className="h-5 w-5" checked={!!fshow[f.id]} onChange={(e) => setFshow({ ...fshow, [f.id]: e.target.checked })} />
              {f.name}
            </label>
          ))}
        </div>
      )}
      <div className="flex items-center gap-3">
        <button type="button" className="btn-primary min-h-[44px]" disabled={busy} onClick={() => save()} data-testid="home-options-save">
          {busy ? "Saving…" : "Save"}
        </button>
        {msg && <span className={`text-xs ${msg.ok ? "text-emerald-600" : "text-red-600"}`}>{msg.text}</span>}
      </div>
    </div>
  );
}
