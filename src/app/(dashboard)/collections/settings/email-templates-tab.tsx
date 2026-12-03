"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

type Row = { key: string; label: string; tokens: string[]; subject: string; body: string; customized: boolean };
type Custom = { id: string; name: string; subject: string; body: string };

// GLE-211: Settings > Email Templates. The eight Client Gallery templates in
// Pixieset order (stored via the existing /api/email-templates), plus the
// photographer's own templates ("+ Add Template", GalleryEmailTemplate).
export function EmailTemplatesTab({ rows, custom }: { rows: Row[]; custom: Custom[] }) {
  const router = useRouter();
  const [open, setOpen] = useState<string | null>(null);
  const [menu, setMenu] = useState<string | null>(null);
  const [subject, setSubject] = useState("");
  const [body, setBody] = useState("");
  const [name, setName] = useState("");
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  function edit(id: string, s: string, b: string, n = "") {
    setOpen(open === id ? null : id);
    setMenu(null);
    setSubject(s);
    setBody(b);
    setName(n);
    setMsg(null);
  }

  async function saveDefault(key: string) {
    const res = await fetch("/api/email-templates", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ key, subject, body }),
    });
    const json = await res.json().catch(() => ({}));
    setMsg({ ok: res.ok, text: res.ok ? "Template saved" : json.error || "Could not save" });
    if (res.ok) router.refresh();
  }
  async function reset(key: string) {
    setMenu(null);
    const res = await fetch("/api/email-templates", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ key, reset: true }),
    });
    const json = await res.json().catch(() => ({}));
    if (res.ok) {
      setSubject(json.subject);
      setBody(json.body);
      router.refresh();
    }
  }
  async function createCustom() {
    const res = await fetch("/api/gallery-templates", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name, subject, body }),
    });
    const json = await res.json().catch(() => ({}));
    setMsg({ ok: res.ok, text: res.ok ? "Template added" : json.error || "Could not save" });
    if (res.ok) {
      setOpen(null);
      router.refresh();
    }
  }
  async function removeCustom(id: string) {
    setMenu(null);
    if (!confirm("Delete this template?")) return;
    await fetch(`/api/gallery-templates?id=${encodeURIComponent(id)}`, { method: "DELETE" });
    router.refresh();
  }

  const editor = (onSave: () => void, tokens: string[], withName = false) => (
    <div className="px-4 pb-4 pt-3 space-y-3 border-t border-neutral-100 bg-neutral-50/50">
      {withName && (
        <div>
          <label className="label">Template Name</label>
          <input className="input" value={name} onChange={(e) => setName(e.target.value)} />
        </div>
      )}
      <div>
        <label className="label">Subject</label>
        <input className="input" value={subject} onChange={(e) => setSubject(e.target.value)} />
      </div>
      <div>
        <label className="label">Message</label>
        <textarea className="input h-40 text-sm" value={body} onChange={(e) => setBody(e.target.value)} />
      </div>
      {tokens.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {tokens.map((tok) => (
            <button
              key={tok}
              type="button"
              className="text-[11px] font-mono bg-neutral-100 hover:bg-neutral-200 rounded px-1.5 py-0.5"
              onClick={() => setBody((b) => `${b}${b.endsWith(" ") || b === "" ? "" : " "}${tok}`)}
            >
              {tok}
            </button>
          ))}
        </div>
      )}
      <div className="flex items-center gap-2">
        <button className="btn-primary" onClick={onSave}>
          Save
        </button>
        <button className="btn-secondary" onClick={() => setOpen(null)}>
          Cancel
        </button>
        {msg && <span className={`text-sm ${msg.ok ? "text-emerald-600" : "text-red-600"}`}>{msg.text}</span>}
      </div>
    </div>
  );

  const Dots = ({ id, items }: { id: string; items: { label: string; onClick: () => void; danger?: boolean }[] }) => (
    <div className="relative">
      <button className="h-8 w-8 grid place-items-center rounded hover:bg-neutral-100 text-neutral-500" onClick={() => setMenu(menu === id ? null : id)} aria-label="More">
        ···
      </button>
      {menu === id && (
        <div className="absolute right-0 top-9 z-10 w-40 bg-white border border-neutral-200 rounded-md shadow-lg py-1">
          {items.map((it) => (
            <button key={it.label} onClick={it.onClick} className={`block w-full text-left px-3 py-1.5 text-sm hover:bg-neutral-50 ${it.danger ? "text-red-600" : ""}`}>
              {it.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );

  return (
    <div className="max-w-3xl">
      <div className="flex items-center justify-between mb-4">
        <p className="text-sm text-neutral-500">Customize the emails sent from your Client Gallery.</p>
        <button className="btn-primary" onClick={() => edit("__new", "", "", "")}>
          + Add Template
        </button>
      </div>
      <div className="border border-neutral-200 rounded-lg divide-y divide-neutral-100 bg-white">
        {open === "__new" && editor(createCustom, ["{{client_name}}", "{{gallery_name}}", "{{gallery_link}}", "{{business_name}}"], true)}
        {rows.map((r) => (
          <div key={r.key}>
            <div className="flex items-center justify-between px-4 py-3">
              <p className="text-sm font-medium text-neutral-900">{r.label}</p>
              <div className="flex items-center gap-3">
                <span className="text-xs text-neutral-500">{r.customized ? "Customized" : "Default"}</span>
                <button className="text-sm text-[#1abc9c] hover:underline" onClick={() => edit(r.key, r.subject, r.body)}>
                  Edit
                </button>
                <Dots id={r.key} items={[{ label: "Reset to Default", onClick: () => reset(r.key) }]} />
              </div>
            </div>
            {open === r.key && editor(() => saveDefault(r.key), r.tokens)}
          </div>
        ))}
        {custom.map((c) => (
          <div key={c.id} className="flex items-center justify-between px-4 py-3">
            <div>
              <p className="text-sm font-medium text-neutral-900">{c.name}</p>
              <p className="text-xs text-neutral-500">{c.subject}</p>
            </div>
            <div className="flex items-center gap-3">
              <span className="text-xs text-neutral-500">Custom</span>
              <Dots id={c.id} items={[{ label: "Delete", danger: true, onClick: () => removeCustom(c.id) }]} />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
