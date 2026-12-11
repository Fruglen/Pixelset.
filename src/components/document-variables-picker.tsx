"use client";

import { useState } from "react";
import { customVariableToken, variableKeyFrom, type CustomVariable } from "@/lib/contract-vars";

// M60: tap a variable to insert it at the cursor. Built-in smart fields plus
// the photographer's own custom variables, which can be managed in place.
export function DocumentVariablesPicker({
  smartFields,
  initialCustom,
  onInsert,
  disabled = false,
}: {
  smartFields: { token: string; label: string }[];
  initialCustom: CustomVariable[];
  onInsert: (token: string) => void;
  disabled?: boolean;
}) {
  const [custom, setCustom] = useState<CustomVariable[]>(initialCustom);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState<CustomVariable[]>(initialCustom);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function save() {
    setBusy(true);
    setError("");
    const res = await fetch("/api/studio/custom-variables", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ variables: draft.filter((v) => v.label.trim()) }),
    });
    const out = await res.json().catch(() => ({}));
    setBusy(false);
    if (!res.ok) return setError(out.error ?? "Could not save");
    setCustom(out.variables);
    setDraft(out.variables);
    setEditing(false);
  }

  const chip = "text-xs border rounded-full px-3 min-h-[36px] sm:min-h-[32px] hover:bg-neutral-100 disabled:opacity-50";

  return (
    <div className="space-y-2">
      <p className="label">Variables, tap to insert at the cursor</p>
      <div className="flex flex-wrap gap-1.5">
        {smartFields.map((f) => (
          <button key={f.token} type="button" title={f.token} disabled={disabled} className={`${chip} border-neutral-300`} onClick={() => onInsert(f.token)}>
            {f.label}
          </button>
        ))}
        {custom.map((v) => (
          <button
            key={v.key}
            type="button"
            title={`${customVariableToken(v.key)} = ${v.value || "(empty)"}`}
            disabled={disabled}
            className={`${chip} border-brand-300 bg-brand-50/40`}
            onClick={() => onInsert(customVariableToken(v.key))}
          >
            {v.label}
          </button>
        ))}
        <button type="button" className={`${chip} border-dashed border-neutral-400 text-neutral-600`} onClick={() => setEditing(!editing)}>
          {editing ? "Close" : custom.length ? "Edit custom variables" : "+ Custom variable"}
        </button>
      </div>
      {editing ? (
        <div className="border border-neutral-200 rounded-md p-3 space-y-2 bg-neutral-50/50">
          <p className="text-xs text-neutral-500">
            Your own values reused across contracts, for example a travel fee, your cancellation window or a second shooter&apos;s name.
            Changing a value here updates future contracts; contracts already created keep the text they were made with.
          </p>
          {error ? <p className="text-sm text-red-600">{error}</p> : null}
          {draft.map((v, i) => (
            <div key={i} className="grid grid-cols-[1fr_auto] sm:grid-cols-[180px_1fr_auto] gap-2 items-center">
              <input
                className="input min-h-[44px]"
                placeholder="Name, e.g. Travel fee"
                aria-label="Variable name"
                value={v.label}
                onChange={(e) => setDraft(draft.map((x, j) => (j === i ? { ...x, label: e.target.value, key: x.key && initialCustom.some((c) => c.key === x.key) ? x.key : variableKeyFrom(e.target.value) } : x)))}
              />
              <input
                className="input min-h-[44px] col-span-2 sm:col-span-1 order-3 sm:order-none"
                placeholder="Value, e.g. $0.65 per mile"
                aria-label="Variable value"
                value={v.value}
                onChange={(e) => setDraft(draft.map((x, j) => (j === i ? { ...x, value: e.target.value } : x)))}
              />
              <button type="button" className="min-h-[44px] px-2 text-sm text-red-600 underline" onClick={() => setDraft(draft.filter((_, j) => j !== i))}>
                Remove
              </button>
              {v.key ? <p className="col-span-2 sm:col-span-3 text-[11px] text-neutral-400 -mt-1 order-4">{customVariableToken(v.key)}</p> : null}
            </div>
          ))}
          <div className="flex flex-wrap gap-2">
            <button type="button" className="btn-secondary min-h-[44px]" onClick={() => setDraft([...draft, { key: "", label: "", value: "" }])}>
              + Variable
            </button>
            <button type="button" className="btn-primary min-h-[44px]" disabled={busy} onClick={save}>
              {busy ? "Saving…" : "Save variables"}
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}
