"use client";

import { fieldOptions, isAnswerable, joinMulti, splitMulti, type QuestionField } from "@/lib/form-fields";

// M52: the one renderer for questionnaire questions. Used by the booking flow,
// the per-client questionnaire page, lead forms and public questionnaire
// links, so every question type works the same everywhere. Answers are
// strings keyed by field id (see src/lib/form-fields.ts).

/** Scroll to and focus a question, for showing a validation error. */
export function focusQuestion(idPrefix: string, fieldId: string) {
  if (typeof document === "undefined") return;
  const box = document.getElementById(`${idPrefix}-${fieldId}`);
  if (!box) return;
  box.scrollIntoView({ behavior: "smooth", block: "center" });
  const input = box.querySelector("input, textarea, select") as HTMLElement | null;
  input?.focus({ preventScroll: true });
}

export function QuestionFields({
  fields,
  answers,
  onChange,
  errorFieldId = "",
  errorText = "",
  idPrefix = "q",
}: {
  fields: QuestionField[];
  answers: Record<string, string>;
  onChange: (next: Record<string, string>) => void;
  errorFieldId?: string;
  errorText?: string;
  idPrefix?: string;
}) {
  const set = (id: string, v: string) => onChange({ ...answers, [id]: v });

  return (
    <div className="space-y-5">
      {fields.map((f) => {
        const domId = `${idPrefix}-${f.id}`;
        if (!isAnswerable(f)) {
          return (
            <div key={f.id} id={domId} className="rounded-md bg-neutral-50 border border-neutral-100 px-4 py-3">
              {f.label ? <p className="font-medium text-sm text-neutral-900">{f.label}</p> : null}
              {f.description ? <p className="text-sm text-neutral-600 whitespace-pre-wrap mt-1">{f.description}</p> : null}
            </div>
          );
        }
        const value = answers[f.id] ?? "";
        const bad = errorFieldId === f.id;
        const inputId = `${domId}-input`;
        const cls = `input min-h-[44px] ${bad ? "!border-red-500 !ring-red-500" : ""}`;
        const opts = fieldOptions(f);
        let control: React.ReactNode;

        if (f.type === "textarea") {
          control = <textarea id={inputId} className={`${cls} min-h-[96px]`} aria-invalid={bad} value={value} onChange={(e) => set(f.id, e.target.value)} />;
        } else if (f.type === "choice" && opts.length > 0 && opts.length <= 6) {
          control = (
            <div role="radiogroup" aria-labelledby={`${domId}-label`} className="space-y-2">
              {opts.map((o) => (
                <label
                  key={o}
                  className={`flex items-center gap-3 min-h-[44px] px-3 rounded-md border cursor-pointer text-sm ${value === o ? "border-neutral-900 bg-neutral-50" : bad ? "border-red-300" : "border-neutral-200"}`}
                >
                  <input type="radio" className="h-4 w-4" name={domId} checked={value === o} onChange={() => set(f.id, o)} />
                  {o}
                </label>
              ))}
              {value && !f.required ? (
                <button type="button" className="text-xs text-neutral-500 underline min-h-[44px]" onClick={() => set(f.id, "")}>
                  Clear choice
                </button>
              ) : null}
            </div>
          );
        } else if (f.type === "choice") {
          control = (
            <select id={inputId} className={cls} aria-invalid={bad} value={value} onChange={(e) => set(f.id, e.target.value)}>
              <option value="">Choose…</option>
              {opts.map((o) => (
                <option key={o} value={o}>
                  {o}
                </option>
              ))}
            </select>
          );
        } else if (f.type === "checkboxes") {
          const picked = splitMulti(value);
          control = (
            <div role="group" aria-labelledby={`${domId}-label`} className="space-y-2">
              {opts.map((o) => {
                const on = picked.includes(o);
                return (
                  <label
                    key={o}
                    className={`flex items-center gap-3 min-h-[44px] px-3 rounded-md border cursor-pointer text-sm ${on ? "border-neutral-900 bg-neutral-50" : bad ? "border-red-300" : "border-neutral-200"}`}
                  >
                    <input
                      type="checkbox"
                      className="h-4 w-4"
                      checked={on}
                      onChange={(e) => set(f.id, joinMulti(e.target.checked ? [...picked, o] : picked.filter((p) => p !== o)))}
                    />
                    {o}
                  </label>
                );
              })}
            </div>
          );
        } else {
          const typeProps: React.InputHTMLAttributes<HTMLInputElement> =
            f.type === "email"
              ? { type: "email", inputMode: "email", autoComplete: "email" }
              : f.type === "phone"
                ? { type: "tel", inputMode: "tel", autoComplete: "tel" }
                : f.type === "number"
                  ? { type: "text", inputMode: "decimal" }
                  : f.type === "date"
                    ? { type: "date" }
                    : f.type === "datetime"
                      ? { type: "datetime-local" }
                      : { type: "text" };
          control = <input id={inputId} className={cls} aria-invalid={bad} {...typeProps} value={value} onChange={(e) => set(f.id, e.target.value)} />;
        }

        const groupLabel = f.type === "checkboxes" || (f.type === "choice" && opts.length > 0 && opts.length <= 6);
        return (
          <div key={f.id} id={domId}>
            {groupLabel ? (
              <p id={`${domId}-label`} className="label">
                {f.label}
                {f.required ? <span className="text-red-600"> *</span> : null}
              </p>
            ) : (
              <label id={`${domId}-label`} htmlFor={inputId} className="label">
                {f.label}
                {f.required ? <span className="text-red-600"> *</span> : null}
              </label>
            )}
            {f.description ? <p className="text-xs text-neutral-500 -mt-0.5 mb-1.5 whitespace-pre-wrap">{f.description}</p> : null}
            {f.type === "checkboxes" ? <p className="text-xs text-neutral-400 mb-1.5">Pick all that apply.</p> : null}
            {control}
            {bad && errorText ? <p className="text-xs text-red-600 mt-1">{errorText}</p> : null}
          </div>
        );
      })}
    </div>
  );
}
