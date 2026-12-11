"use client";

import { useEffect, useRef, useState } from "react";
import { QuestionFields, focusQuestion } from "@/components/question-fields";
import { validateAnswers, type QuestionField } from "@/lib/form-fields";

export function QuestionnaireForm({ token, fields, feedback, greeting }: { token: string; fields: QuestionField[]; feedback: boolean; greeting: string }) {
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [testimonial, setTestimonial] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState(false);
  const [savedNote, setSavedNote] = useState("");
  const loaded = useRef(false);
  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Night build: restore any autosaved draft (works across devices, the link
  // is the key), then autosave as the client types.
  useEffect(() => {
    (async () => {
      try {
        const res = await fetch(`/api/questionnaire/${token}`);
        const out = await res.json().catch(() => ({}));
        if (out.answers && Object.keys(out.answers).length) {
          setAnswers(out.answers);
          setSavedNote("We restored your earlier answers. You can keep going from here.");
        }
      } catch {
        /* offline or no draft: start fresh */
      }
      loaded.current = true;
    })();
  }, [token]);

  useEffect(() => {
    if (!loaded.current || done) return;
    if (saveTimer.current) clearTimeout(saveTimer.current);
    saveTimer.current = setTimeout(async () => {
      try {
        await fetch(`/api/questionnaire/${token}`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ draft: true, answers }),
        });
        setSavedNote("Draft saved. You can close this page and finish later from any device using the same link.");
      } catch {
        /* autosave is best effort */
      }
    }, 1200);
    return () => {
      if (saveTimer.current) clearTimeout(saveTimer.current);
    };
  }, [answers, token, done]);

  const [badField, setBadField] = useState("");

  async function submit() {
    setError("");
    setBadField("");
    // M52: the same validator the server runs, so a missed question is pointed out in place.
    const check = validateAnswers(fields, answers);
    if (!check.ok) {
      setError(check.error);
      setBadField(check.fieldId);
      focusQuestion("qf", check.fieldId);
      return;
    }
    setBusy(true);
    const res = await fetch(`/api/questionnaire/${token}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ answers, testimonial }),
    });
    const out = await res.json().catch(() => ({}));
    setBusy(false);
    if (!res.ok) {
      setError(out.error ?? "Could not submit.");
      if (out.fieldId) {
        setBadField(out.fieldId);
        focusQuestion("qf", out.fieldId);
      }
      return;
    }
    setDone(true);
  }

  if (done) return <p className="card p-6 text-center text-sm text-neutral-600">Thank you{greeting ? `, ${greeting}` : ""}! Your answers were received.</p>;

  return (
    <div className="card p-6 space-y-4">
      {greeting ? <p className="text-sm text-neutral-600">Hi {greeting}, thank you for taking a few minutes.</p> : null}
      {savedNote ? <p className="text-xs text-emerald-700 bg-emerald-50 border border-emerald-100 rounded-md px-3 py-2">{savedNote}</p> : null}
      {error ? <p className="text-sm text-red-600">{error}</p> : null}
      <QuestionFields fields={fields} answers={answers} onChange={setAnswers} errorFieldId={badField} errorText={error} idPrefix="qf" />
      {feedback ? (
        <label className="flex items-start gap-2 text-sm text-neutral-600 cursor-pointer min-h-[44px]">
          <input type="checkbox" className="mt-0.5" checked={testimonial} onChange={(e) => setTestimonial(e.target.checked)} />
          You may share my feedback, with my first name, as a testimonial.
        </label>
      ) : null}
      <button className="btn-primary min-h-[44px] w-full sm:w-auto" disabled={busy} onClick={submit}>
        {busy ? "Sending…" : "Submit"}
      </button>
    </div>
  );
}
