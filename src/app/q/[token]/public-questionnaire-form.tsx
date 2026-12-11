"use client";

import { useState } from "react";
import { QuestionFields, focusQuestion } from "@/components/question-fields";
import { validateAnswers, type QuestionField } from "@/lib/form-fields";

export function PublicQuestionnaireForm({
  token,
  fields,
  feedback,
  business,
}: {
  token: string;
  fields: QuestionField[];
  feedback: boolean;
  business: string;
}) {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [testimonial, setTestimonial] = useState(false);
  const [hp, setHp] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [badField, setBadField] = useState("");
  const [done, setDone] = useState(false);

  function fail(message: string, fieldId = "") {
    setError(message);
    setBadField(fieldId);
    if (fieldId === "__name" || fieldId === "__email") document.getElementById(fieldId)?.focus();
    else if (fieldId) focusQuestion("pq", fieldId);
  }

  async function submit() {
    setError("");
    setBadField("");
    if (!name.trim()) return fail("Enter your name", "__name");
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) return fail("Enter a valid email", "__email");
    const check = validateAnswers(fields, answers);
    if (!check.ok) return fail(check.error, check.fieldId);
    setBusy(true);
    const res = await fetch(`/api/q/${token}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name, email, phone, answers, testimonial, website: hp }),
    });
    const out = await res.json().catch(() => ({}));
    setBusy(false);
    if (!res.ok) return fail(out.error ?? "Could not send your answers.", out.fieldId ?? "");
    setDone(true);
  }

  if (done) {
    return (
      <div className="card p-6 text-center space-y-3">
        <p className="text-sm text-neutral-700">Thank you{name ? `, ${name.split(" ")[0]}` : ""}! {business} received your answers.</p>
        <button
          className="btn-secondary min-h-[44px]"
          onClick={() => {
            setDone(false);
            setAnswers({});
            setName("");
            setEmail("");
            setPhone("");
            setTestimonial(false);
          }}
        >
          Send another response
        </button>
      </div>
    );
  }

  return (
    <div className="card p-5 sm:p-6 space-y-5">
      {error && !badField ? <p className="text-sm text-red-600">{error}</p> : null}
      <div className="grid sm:grid-cols-2 gap-4">
        <div>
          <label className="label" htmlFor="__name">
            Your name <span className="text-red-600">*</span>
          </label>
          <input id="__name" className={`input min-h-[44px] ${badField === "__name" ? "!border-red-500" : ""}`} autoComplete="name" value={name} onChange={(e) => setName(e.target.value)} />
          {badField === "__name" ? <p className="text-xs text-red-600 mt-1">{error}</p> : null}
        </div>
        <div>
          <label className="label" htmlFor="__email">
            Email <span className="text-red-600">*</span>
          </label>
          <input id="__email" type="email" className={`input min-h-[44px] ${badField === "__email" ? "!border-red-500" : ""}`} autoComplete="email" inputMode="email" value={email} onChange={(e) => setEmail(e.target.value)} />
          {badField === "__email" ? <p className="text-xs text-red-600 mt-1">{error}</p> : null}
        </div>
        <div>
          <label className="label" htmlFor="__phone">
            Phone
          </label>
          <input id="__phone" type="tel" className="input min-h-[44px]" autoComplete="tel" inputMode="tel" value={phone} onChange={(e) => setPhone(e.target.value)} />
        </div>
      </div>
      <input className="hidden" tabIndex={-1} autoComplete="off" value={hp} onChange={(e) => setHp(e.target.value)} aria-hidden />
      <QuestionFields fields={fields} answers={answers} onChange={setAnswers} errorFieldId={badField} errorText={error} idPrefix="pq" />
      {feedback ? (
        <label className="flex items-start gap-2 text-sm text-neutral-600 cursor-pointer min-h-[44px]">
          <input type="checkbox" className="mt-0.5 h-4 w-4" checked={testimonial} onChange={(e) => setTestimonial(e.target.checked)} />
          You may share my feedback, with my first name, as a testimonial.
        </label>
      ) : null}
      <button className="btn-primary min-h-[44px] w-full sm:w-auto" disabled={busy} onClick={submit}>
        {busy ? "Sending…" : "Send answers"}
      </button>
    </div>
  );
}
