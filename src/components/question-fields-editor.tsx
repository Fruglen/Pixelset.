"use client";

import { QUESTION_TYPES, type QuestionField } from "@/lib/form-fields";

// M52: the question builder shared by questionnaires and lead forms. The same
// schema is rendered by <QuestionFields> everywhere a client answers.
export function QuestionFieldsEditor({
  fields,
  onChange,
  disabled = false,
}: {
  fields: QuestionField[];
  onChange: (next: QuestionField[]) => void;
  disabled?: boolean;
}) {
  const upd = (i: number, patch: Partial<QuestionField>) => onChange(fields.map((f, j) => (j === i ? { ...f, ...patch } : f)));
  const move = (i: number, dir: -1 | 1) => {
    const j = i + dir;
    if (j < 0 || j >= fields.length) return;
    const next = [...fields];
    [next[i], next[j]] = [next[j], next[i]];
    onChange(next);
  };
  const add = (type: string) =>
    onChange([...fields, { id: `f${Date.now().toString(36)}`, type, label: "", options: "", required: false, description: "" }]);

  return (
    <div className="space-y-3">
      {fields.length === 0 ? <p className="text-sm text-neutral-500">No questions yet.</p> : null}
      {fields.map((f, i) => {
        const explanation = f.type === "explanation";
        return (
          <div key={f.id} className="border border-neutral-200 rounded-md p-3 space-y-2">
            <div className="grid sm:grid-cols-[1fr_220px] gap-2">
              <input
                className="input min-h-[44px]"
                placeholder={explanation ? "Heading (optional)" : "Question"}
                aria-label={explanation ? "Heading" : "Question"}
                disabled={disabled}
                value={f.label}
                onChange={(e) => upd(i, { label: e.target.value })}
              />
              <select
                className="input min-h-[44px]"
                aria-label="Answer type"
                disabled={disabled}
                value={f.type}
                onChange={(e) => upd(i, { type: e.target.value, required: e.target.value === "explanation" ? false : f.required })}
              >
                {QUESTION_TYPES.map((t) => (
                  <option key={t.v} value={t.v}>
                    {t.label}
                  </option>
                ))}
              </select>
            </div>
            {f.type === "choice" || f.type === "checkboxes" ? (
              <input
                className="input min-h-[44px]"
                placeholder="Options, comma-separated (e.g. Morning, Afternoon, Evening)"
                aria-label="Options"
                disabled={disabled}
                value={f.options}
                onChange={(e) => upd(i, { options: e.target.value })}
              />
            ) : null}
            {explanation ? (
              <textarea
                className="input min-h-[80px]"
                placeholder="Text shown to the client, for example what to bring or how the day runs"
                aria-label="Explanation text"
                disabled={disabled}
                value={f.description ?? ""}
                onChange={(e) => upd(i, { description: e.target.value })}
              />
            ) : (
              <input
                className="input min-h-[44px] text-xs"
                placeholder="Help text under the question (optional)"
                aria-label="Help text"
                disabled={disabled}
                value={f.description ?? ""}
                onChange={(e) => upd(i, { description: e.target.value })}
              />
            )}
            <div className="flex items-center justify-between flex-wrap gap-2">
              {!explanation ? (
                <label className="flex items-center gap-2 text-sm cursor-pointer min-h-[44px]">
                  <input type="checkbox" className="h-4 w-4" disabled={disabled} checked={f.required} onChange={(e) => upd(i, { required: e.target.checked })} />
                  Required
                </label>
              ) : (
                <span className="text-xs text-neutral-400">Shown as text, no answer needed</span>
              )}
              <div className="flex items-center gap-1 text-sm">
                <button type="button" className="min-h-[44px] min-w-[44px] text-neutral-500 hover:text-neutral-900" aria-label="Move up" disabled={disabled || i === 0} onClick={() => move(i, -1)}>
                  ↑
                </button>
                <button type="button" className="min-h-[44px] min-w-[44px] text-neutral-500 hover:text-neutral-900" aria-label="Move down" disabled={disabled || i === fields.length - 1} onClick={() => move(i, 1)}>
                  ↓
                </button>
                <button type="button" className="min-h-[44px] px-2 underline text-red-600" disabled={disabled} onClick={() => onChange(fields.filter((_, j) => j !== i))}>
                  Remove
                </button>
              </div>
            </div>
          </div>
        );
      })}
      {!disabled ? (
        <div className="flex flex-wrap gap-2">
          <button type="button" className="btn-secondary min-h-[44px]" onClick={() => add("text")}>
            + Question
          </button>
          <button type="button" className="btn-secondary min-h-[44px]" onClick={() => add("explanation")}>
            + Explanation text
          </button>
        </div>
      ) : null}
    </div>
  );
}
