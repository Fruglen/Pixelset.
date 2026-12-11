"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { DocumentVariablesPicker } from "@/components/document-variables-picker";
import type { CustomVariable } from "@/lib/contract-vars";
import { TEMPLATE_CATEGORIES, categoryLabel, insertAt } from "@/lib/email-templates";

export interface SavedEmailTemplate {
  id: string;
  name: string;
  subject: string;
  body: string;
  category: string;
  updatedAt: string;
}

// Example values for the live preview, so the photographer sees how a filled email reads.
const SAMPLE: Record<string, string> = {
  client_name: "Jane Doe",
  client_first_name: "Jane",
  client_email: "jane@example.com",
  client_phone: "+1 555 0100",
  client_address: "12 Oak St, Austin, TX",
  session_type: "Engagement session",
  session_date: "May 4, 2027 at 5:30 PM",
  session_location: "Zilker Park",
  session_price: "$650.00",
  retainer: "$200.00",
  today: new Date().toLocaleDateString("en-US", { year: "numeric", month: "long", day: "numeric" }),
};

function preview(text: string, extra: Record<string, string>): string {
  const ctx = { ...SAMPLE, ...extra };
  return text.replace(/\{\{\s*([a-z_]+(?:\.[a-z0-9_]+)?)\s*\}\}/g, (m, k: string) => ctx[k] || m);
}

// M72: saved email templates. Create, edit, duplicate and delete; tap a smart
// field to insert it where the cursor is (subject or body); the preview fills
// them with example values. The inbox compose box inserts these filled for
// the real recipient.
export function EmailTemplatesManager({
  templates,
  smartFields,
  customVariables,
  business,
  query,
  automated,
}: {
  templates: SavedEmailTemplate[];
  smartFields: { token: string; label: string }[];
  customVariables: CustomVariable[];
  business: Record<string, string>;
  query: string;
  automated: { id: string; name: string; detail: string }[];
}) {
  const router = useRouter();
  const [editing, setEditing] = useState<(Omit<SavedEmailTemplate, "updatedAt" | "id"> & { id?: string }) | null>(null);
  const [category, setCategory] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [showPreview, setShowPreview] = useState(false);
  const subjectRef = useRef<HTMLInputElement>(null);
  const bodyRef = useRef<HTMLTextAreaElement>(null);
  const lastField = useRef<"subject" | "body">("body");

  const q = query.trim().toLowerCase();
  const list = templates.filter(
    (t) => (!category || t.category === category) && (!q || `${t.name} ${t.subject} ${t.body}`.toLowerCase().includes(q))
  );
  const customCtx = Object.fromEntries(customVariables.map((v) => [`custom.${v.key}`, v.value]));

  function insertToken(token: string) {
    if (!editing) return;
    if (lastField.current === "subject" && subjectRef.current) {
      const el = subjectRef.current;
      const r = insertAt(editing.subject, token, el.selectionStart, el.selectionEnd);
      setEditing({ ...editing, subject: r.value });
      requestAnimationFrame(() => {
        el.focus();
        el.setSelectionRange(r.cursor, r.cursor);
      });
    } else if (bodyRef.current) {
      const el = bodyRef.current;
      const r = insertAt(editing.body, token, el.selectionStart, el.selectionEnd);
      setEditing({ ...editing, body: r.value });
      requestAnimationFrame(() => {
        el.focus();
        el.setSelectionRange(r.cursor, r.cursor);
      });
    }
  }

  async function save() {
    if (!editing) return;
    setBusy(true);
    setError("");
    const res = await fetch(editing.id ? `/api/studio/email-templates/${editing.id}` : "/api/studio/email-templates", {
      method: editing.id ? "PATCH" : "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: editing.name, subject: editing.subject, body: editing.body, category: editing.category }),
    });
    const out = await res.json().catch(() => ({}));
    setBusy(false);
    if (!res.ok) return setError(out.error ?? "Could not save");
    setEditing(null);
    flash("Template saved");
    router.refresh();
  }

  async function duplicate(t: SavedEmailTemplate) {
    const res = await fetch("/api/studio/email-templates", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ duplicateOf: t.id }),
    });
    const out = await res.json().catch(() => ({}));
    if (!res.ok) return flash(out.error ?? "Could not duplicate");
    flash(`Saved as "${out.template.name}"`);
    router.refresh();
  }

  async function remove(t: SavedEmailTemplate) {
    if (!confirm(`Delete the template "${t.name}"? Emails already sent are not affected.`)) return;
    const res = await fetch(`/api/studio/email-templates/${t.id}`, { method: "DELETE" });
    const out = await res.json().catch(() => ({}));
    if (!res.ok) return flash(out.error ?? "Could not delete");
    flash("Template deleted");
    router.refresh();
  }

  function flash(m: string) {
    setNotice(m);
    setTimeout(() => setNotice(""), 4000);
  }

  return (
    <div className="space-y-5">
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <div className="flex gap-2 overflow-x-auto pb-1">
          {[{ id: "", label: "All" }, ...TEMPLATE_CATEGORIES].map((c) => (
            <button
              key={c.id || "all"}
              className={`text-xs px-3 min-h-[44px] sm:min-h-[36px] rounded-full border whitespace-nowrap ${
                category === c.id ? "bg-neutral-900 text-white border-neutral-900" : "border-neutral-300 text-neutral-600 hover:bg-neutral-100"
              }`}
              onClick={() => setCategory(c.id)}
            >
              {c.label}
            </button>
          ))}
        </div>
        <button
          className="btn-primary min-h-[44px]"
          onClick={() => {
            setError("");
            setShowPreview(false);
            setEditing({ name: "", subject: "", body: "Hi {{client_first_name}},\n\n\n\nThank you,\n{{photographer_name}}\n{{business_name}}", category: category || "GENERAL" });
          }}
        >
          + New email template
        </button>
      </div>
      {notice ? <p className="text-sm text-emerald-700">{notice}</p> : null}

      {templates.length === 0 ? (
        <div className="card p-10 text-center">
          <p className="font-medium">No saved emails yet</p>
          <p className="text-sm text-neutral-500 mt-1">
            Save the replies you write again and again (inquiry answers, session prep, gallery delivery) and insert them from the inbox in one tap.
          </p>
        </div>
      ) : list.length === 0 ? (
        <p className="text-sm text-neutral-500">No templates match.</p>
      ) : (
        <div className="card divide-y divide-neutral-100">
          {list.map((t) => (
            <div key={t.id} className="px-4 py-3 flex flex-col sm:flex-row sm:items-center gap-2">
              <button
                className="flex-1 min-w-0 text-left min-h-[44px]"
                onClick={() => {
                  setError("");
                  setShowPreview(false);
                  setEditing({ id: t.id, name: t.name, subject: t.subject, body: t.body, category: t.category });
                }}
              >
                <span className="block text-sm font-medium truncate">
                  {t.name}
                  <span className="ml-2 text-[10px] px-1.5 py-0.5 rounded-full bg-neutral-100 text-neutral-600 font-normal align-middle">{categoryLabel(t.category)}</span>
                </span>
                <span className="block text-xs text-neutral-500 truncate">{t.subject || "(no subject)"}</span>
              </button>
              <div className="flex gap-1 text-xs">
                <button className="px-3 min-h-[44px] underline text-neutral-600" onClick={() => duplicate(t)}>
                  Duplicate
                </button>
                <button className="px-3 min-h-[44px] underline text-red-600" onClick={() => remove(t)}>
                  Delete
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {automated.length ? (
        <section className="pt-2">
          <h2 className="text-sm font-medium text-neutral-900 mb-2">Automated emails</h2>
          <p className="text-xs text-neutral-500 mb-2">Booking confirmations, reminders and receipts Pixora sends for you. Edit their wording in Settings.</p>
          <div className="card divide-y divide-neutral-100">
            {automated.map((a) => (
              <a key={a.id} href="/settings/emails" className="flex justify-between gap-3 px-4 py-3 min-h-[44px] text-sm hover:bg-neutral-50">
                <span className="truncate">{a.name}</span>
                <span className="text-xs text-neutral-500 truncate">{a.detail}</span>
              </a>
            ))}
          </div>
        </section>
      ) : (
        <a href="/settings/emails" className="inline-flex items-center text-sm underline text-neutral-600 min-h-[44px]">
          Customize your automated emails
        </a>
      )}

      {editing ? (
        <div className="fixed inset-0 bg-black/40 z-40 flex items-end sm:items-center justify-center sm:p-4" onClick={() => setEditing(null)}>
          <div
            className="bg-white rounded-t-xl sm:rounded-lg w-full max-w-2xl max-h-[94vh] flex flex-col"
            onClick={(e) => e.stopPropagation()}
            role="dialog"
            aria-label={editing.id ? "Edit email template" : "New email template"}
          >
            <div className="px-5 pt-5 pb-3 border-b border-neutral-100 flex items-center justify-between gap-3">
              <h3 className="font-display text-lg">{editing.id ? "Edit email template" : "New email template"}</h3>
              <button className="text-sm underline text-neutral-600 min-h-[44px] px-2" onClick={() => setShowPreview(!showPreview)}>
                {showPreview ? "Edit" : "Preview"}
              </button>
            </div>
            <div className="px-5 py-4 overflow-y-auto space-y-3 flex-1">
              {error ? <p className="text-sm text-red-600">{error}</p> : null}
              {showPreview ? (
                <div className="space-y-2">
                  <p className="text-xs text-neutral-500">With example client details. Real emails use the recipient&apos;s own details.</p>
                  <p className="text-sm font-medium">{preview(editing.subject, { ...business, ...customCtx }) || "(no subject)"}</p>
                  <div className="text-sm whitespace-pre-wrap bg-neutral-50 rounded-md p-4">{preview(editing.body, { ...business, ...customCtx })}</div>
                </div>
              ) : (
                <>
                  <div className="grid sm:grid-cols-[1fr_200px] gap-3">
                    <div>
                      <label className="label" htmlFor="tpl-name">
                        Template name
                      </label>
                      <input id="tpl-name" className="input min-h-[44px]" placeholder="Inquiry reply, wedding" value={editing.name} onChange={(e) => setEditing({ ...editing, name: e.target.value })} />
                    </div>
                    <div>
                      <label className="label" htmlFor="tpl-cat">
                        Category
                      </label>
                      <select id="tpl-cat" className="input min-h-[44px]" value={editing.category} onChange={(e) => setEditing({ ...editing, category: e.target.value })}>
                        {TEMPLATE_CATEGORIES.map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.label}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>
                  <div>
                    <label className="label" htmlFor="tpl-subject">
                      Subject
                    </label>
                    <input
                      id="tpl-subject"
                      ref={subjectRef}
                      className="input min-h-[44px]"
                      value={editing.subject}
                      onFocus={() => (lastField.current = "subject")}
                      onChange={(e) => setEditing({ ...editing, subject: e.target.value })}
                    />
                  </div>
                  <DocumentVariablesPicker smartFields={smartFields} initialCustom={customVariables} onInsert={insertToken} />
                  <div>
                    <label className="label" htmlFor="tpl-body">
                      Email
                    </label>
                    <textarea
                      id="tpl-body"
                      ref={bodyRef}
                      className="input min-h-[240px] leading-relaxed"
                      value={editing.body}
                      onFocus={() => (lastField.current = "body")}
                      onChange={(e) => setEditing({ ...editing, body: e.target.value })}
                    />
                  </div>
                </>
              )}
            </div>
            <div className="px-5 py-3 border-t border-neutral-100 flex justify-end gap-2">
              <button className="btn-secondary min-h-[44px]" onClick={() => setEditing(null)}>
                Cancel
              </button>
              <button className="btn-primary min-h-[44px]" disabled={busy || !editing.name.trim() || !editing.body.trim()} onClick={save}>
                {busy ? "Saving…" : "Save template"}
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
