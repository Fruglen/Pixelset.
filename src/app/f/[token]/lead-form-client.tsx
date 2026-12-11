"use client";

import { useState } from "react";
import { QuestionFields, focusQuestion } from "@/components/question-fields";
import { validateAnswers, type QuestionField } from "@/lib/form-fields";

export function LeadFormClient({ token, fields }: { token: string; fields: QuestionField[] }) {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [hp, setHp] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [thanks, setThanks] = useState("");
  const [badField, setBadField] = useState("");

  async function submit() {
    setError("");
    setBadField("");
    // M52: same validator as the server, so problems show at the question right away.
    const check = validateAnswers(fields, answers);
    if (!check.ok) {
      setError(check.error);
      setBadField(check.fieldId);
      focusQuestion("lf", check.fieldId);
      return;
    }
    setBusy(true);
    const res = await fetch(`/api/f/${token}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name, email, phone, answers, website: hp }),
    });
    const out = await res.json().catch(() => ({}));
    setBusy(false);
    if (!res.ok) {
      setError(out.error ?? "Could not send.");
      if (out.fieldId) {
        setBadField(out.fieldId);
        focusQuestion("lf", out.fieldId);
      }
      return;
    }
    setThanks(out.thanks || "Thank you, we'll be in touch.");
  }

  if (thanks) return <p className="card p-6 text-center text-sm text-neutral-700">{thanks}</p>;

  return (
    <div className="card p-6 space-y-4">
      {error ? <p className="text-sm text-red-600">{error}</p> : null}
      <div className="grid sm:grid-cols-2 gap-4">
        <div>
          <label className="label">Name *</label>
          <input className="input min-h-[44px]" autoComplete="name" value={name} onChange={(e) => setName(e.target.value)} />
        </div>
        <div>
          <label className="label">Email *</label>
          <input className="input min-h-[44px]" type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} />
        </div>
        <div>
          <label className="label">Phone</label>
          <input className="input min-h-[44px]" type="tel" autoComplete="tel" value={phone} onChange={(e) => setPhone(e.target.value)} />
        </div>
      </div>
      <input className="hidden" tabIndex={-1} autoComplete="off" value={hp} onChange={(e) => setHp(e.target.value)} aria-hidden />
      <QuestionFields fields={fields} answers={answers} onChange={setAnswers} errorFieldId={badField} errorText={error} idPrefix="lf" />
      <button className="btn-primary min-h-[44px] w-full sm:w-auto" disabled={busy} onClick={submit}>
        {busy ? "Sending…" : "Send"}
      </button>
    </div>
  );
}
