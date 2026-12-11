"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";

export function ProjectControls({
  project,
  contacts,
  stages,
  types,
}: {
  project: {
    id: string;
    name: string;
    stage: string;
    notes: string;
    contactId: string;
    typeId: string;
    archived: boolean;
    email: string;
    contactName: string;
  };
  contacts: { id: string; name: string }[];
  stages: { key: string; label: string }[];
  types: { id: string; name: string }[];
}) {
  const router = useRouter();
  const [form, setForm] = useState(project);
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);

  async function save(data: Record<string, unknown>) {
    setBusy(true);
    const res = await fetch(`/api/studio/projects/${project.id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(data) });
    const out = await res.json().catch(() => ({}));
    setBusy(false);
    setMsg(out.feedback || (res.ok ? "Saved" : out.error || "Save failed"));
    setTimeout(() => setMsg(""), 4000);
    router.refresh();
    return res.ok;
  }

  async function remove() {
    if (!confirm("Delete this project for good? Archive it instead to keep it out of the way but restorable.")) return;
    const res = await fetch(`/api/studio/projects/${project.id}`, { method: "DELETE" });
    const out = await res.json().catch(() => ({}));
    if (!res.ok) return setMsg(out.error ?? "Could not delete");
    router.push("/studio/projects");
    router.refresh();
  }

  return (
    <section className="card p-5 space-y-3 text-sm">
      <h2 className="font-display text-lg">Project</h2>
      <div>
        <label className="label" htmlFor="pc-name">
          Name
        </label>
        <input id="pc-name" className="input min-h-[44px]" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
      </div>
      <div className="grid grid-cols-2 gap-3">
        <div>
          <label className="label" htmlFor="pc-stage">
            Stage
          </label>
          <select
            id="pc-stage"
            className="input min-h-[44px]"
            value={form.stage}
            onChange={(e) => {
              setForm({ ...form, stage: e.target.value });
              save({ stage: e.target.value });
            }}
          >
            {stages.map((s) => (
              <option key={s.key} value={s.key}>
                {s.label}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className="label" htmlFor="pc-type">
            Type
          </label>
          <select
            id="pc-type"
            className="input min-h-[44px]"
            value={form.typeId}
            onChange={(e) => {
              setForm({ ...form, typeId: e.target.value });
              save({ typeId: e.target.value || null });
            }}
          >
            <option value="">No type</option>
            {types.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
          </select>
        </div>
      </div>
      <div>
        <label className="label" htmlFor="pc-client">
          Client
        </label>
        <select id="pc-client" className="input min-h-[44px]" value={form.contactId} onChange={(e) => setForm({ ...form, contactId: e.target.value })}>
          <option value="">None</option>
          {contacts.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>
      </div>
      <div>
        <label className="label" htmlFor="pc-notes">
          Notes
        </label>
        <textarea id="pc-notes" className="input min-h-[100px]" value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} />
      </div>
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs text-emerald-600" role="status">
          {msg}
        </span>
        <button className="btn-primary min-h-[44px]" disabled={busy} onClick={() => save({ name: form.name, notes: form.notes, contactId: form.contactId || null })}>
          Save
        </button>
      </div>
      <div className="border-t border-neutral-100 pt-3 flex flex-wrap gap-2">
        {project.email ? (
          <Link
            href={`/studio/inbox?compose=${encodeURIComponent(project.email)}&name=${encodeURIComponent(project.contactName)}`}
            className="btn-secondary min-h-[44px] inline-flex items-center"
          >
            Email client
          </Link>
        ) : null}
        {project.archived ? (
          <button className="btn-secondary min-h-[44px]" disabled={busy} onClick={() => save({ archived: false })}>
            Restore project
          </button>
        ) : (
          <button
            className="btn-secondary min-h-[44px]"
            disabled={busy}
            onClick={async () => {
              if (await save({ archived: true })) setMsg("Archived. It stays under Projects, Archived.");
            }}
          >
            Archive
          </button>
        )}
        <button className="btn-danger min-h-[44px]" onClick={remove}>
          Delete
        </button>
      </div>
    </section>
  );
}
