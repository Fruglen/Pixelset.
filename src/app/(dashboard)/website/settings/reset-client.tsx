"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

// Website batch 2 (W64): start over from a template. The current pages move
// to the Trash (so nothing is lost by accident), design settings go back to
// the template's look, and blog posts stay. Visitors keep seeing the live
// site until the photographer publishes.
export function ResetWebsiteCard({ templates, current }: { templates: { id: string; name: string; family: string }[]; current: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [templateId, setTemplateId] = useState(current);
  const [confirmText, setConfirmText] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  async function reset() {
    setBusy(true);
    setMsg(null);
    const res = await fetch("/api/website/reset", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ templateId, confirm: confirmText }),
    });
    const data = await res.json().catch(() => ({}));
    setBusy(false);
    if (!res.ok) return setMsg({ ok: false, text: data.error ?? "Reset failed" });
    setMsg({ ok: true, text: `Your draft now starts fresh from ${data.templateName}. ${data.trashed} old page${data.trashed === 1 ? "" : "s"} moved to the Trash. Publish when you are ready.` });
    setOpen(false);
    setConfirmText("");
    router.refresh();
  }
  return (
    <section className="card p-4 sm:p-6 border-amber-200" id="reset">
      <h2 className="font-medium mb-1">Reset website</h2>
      <p className="text-sm text-neutral-500 mb-4">
        Start over from a template: your pages are replaced with the template&apos;s pages and the design returns to its look. Old pages go to the Trash where you can restore them. Blog posts, messages, your web address and domain stay. Your live site does not change until you publish.
      </p>
      {msg ? <p className={`text-sm mb-3 ${msg.ok ? "text-emerald-700" : "text-red-600"}`}>{msg.text}</p> : null}
      {open ? (
        <div className="space-y-3">
          <div>
            <label className="label" htmlFor="reset-template">Template to start from</label>
            <select id="reset-template" className="input min-h-[44px]" value={templateId} onChange={(e) => setTemplateId(e.target.value)}>
              {templates.map((t) => (
                <option key={t.id} value={t.id}>{t.name} ({t.family})</option>
              ))}
            </select>
          </div>
          <div>
            <label className="label" htmlFor="reset-confirm">Type RESET to confirm</label>
            <input id="reset-confirm" className="input min-h-[44px]" autoComplete="off" value={confirmText} onChange={(e) => setConfirmText(e.target.value)} />
          </div>
          <div className="flex flex-wrap gap-2">
            <button className="btn-danger min-h-[44px]" disabled={busy || confirmText.trim().toUpperCase() !== "RESET"} onClick={reset}>
              {busy ? "Resetting…" : "Reset my website"}
            </button>
            <button className="btn-secondary min-h-[44px]" onClick={() => setOpen(false)}>Cancel</button>
          </div>
        </div>
      ) : (
        <button className="btn-secondary min-h-[44px]" onClick={() => setOpen(true)}>Reset to a template…</button>
      )}
    </section>
  );
}
