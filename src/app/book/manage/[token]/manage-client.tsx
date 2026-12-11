"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { SignaturePad } from "@/components/signature-pad";
import { QuestionFields, focusQuestion } from "@/components/question-fields";
import { validateAnswers, type QuestionField } from "@/lib/form-fields";

function money(cents: number) {
  return `$${(cents / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

// Phase 5B: client steps for an Awaiting Client booking.
export function ManageClient({
  token,
  questionnaire,
  contract,
  payment,
}: {
  token: string;
  questionnaire: { name: string; fields: QuestionField[] } | null;
  // hasClientFields: the agreement has details to fill in, which only the full signing page shows
  contract: { token: string; title: string; body: string; hasClientFields?: boolean } | null;
  payment: { cents: number; bookingId?: string; online?: boolean } | null;
  payMethods: { stripe: boolean; paypal: boolean; manual: boolean };
}) {
  const router = useRouter();
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [signName, setSignName] = useState("");
  const [mode, setMode] = useState<"type" | "draw">("type");
  const [drawn, setDrawn] = useState("");
  const [agree, setAgree] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [badField, setBadField] = useState("");

  async function post(data: Record<string, unknown>, url = `/api/book/manage/${token}`) {
    setError("");
    setBadField("");
    setBusy(true);
    const res = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(data) });
    const out = await res.json().catch(() => ({}));
    setBusy(false);
    if (!res.ok) {
      setError(out.error ?? "Something went wrong.");
      if (typeof out.fieldId === "string" && out.fieldId) {
        setBadField(out.fieldId);
        focusQuestion("mq", out.fieldId);
      }
      return false;
    }
    router.refresh();
    return true;
  }

  // M52: the same checks the server runs, so a missed question is pointed out in place.
  function saveAnswers() {
    if (!questionnaire) return;
    const check = validateAnswers(questionnaire.fields, answers);
    if (!check.ok) {
      setError(check.error);
      setBadField(check.fieldId);
      focusQuestion("mq", check.fieldId);
      return;
    }
    void post({ action: "answers", answers: check.answers });
  }

  const next = questionnaire ? "questionnaire" : contract ? "contract" : payment ? "payment" : "confirm";

  return (
    <div className="space-y-4">
      <p className="text-sm text-neutral-600">Your photographer reserved this time for you. Finish the steps below to confirm it.</p>
      {error ? <p className="text-sm text-red-600 bg-red-50 border border-red-100 rounded-md px-3 py-2">{error}</p> : null}

      {next === "questionnaire" && questionnaire ? (
        <div className="card p-5 space-y-4">
          <h2 className="font-display text-lg">{questionnaire.name}</h2>
          <QuestionFields
            fields={questionnaire.fields}
            answers={answers}
            onChange={setAnswers}
            errorFieldId={badField}
            errorText={badField ? error : ""}
            idPrefix="mq"
          />
          <button className="btn-primary min-h-[44px] w-full sm:w-auto" disabled={busy} onClick={saveAnswers}>
            {busy ? "Saving…" : "Save answers"}
          </button>
        </div>
      ) : null}

      {next === "contract" && contract && contract.hasClientFields ? (
        <div className="card p-5 space-y-3">
          <h2 className="font-display text-lg">{contract.title}</h2>
          <p className="text-sm text-neutral-600">This agreement has a few details for you to fill in before you sign. Open it, fill them in and sign, then come back here.</p>
          <a className="btn-primary inline-flex items-center justify-center min-h-[48px] w-full" href={`/sign/${contract.token}`}>
            Open and sign the agreement
          </a>
        </div>
      ) : next === "contract" && contract ? (
        <div className="card p-5 space-y-4">
          <h2 className="font-display text-lg">{contract.title}</h2>
          <div className="text-sm whitespace-pre-wrap text-neutral-700 max-h-72 overflow-y-auto border border-neutral-100 rounded-md p-4 bg-neutral-50">{contract.body}</div>
          <div>
            <label className="label">Your full legal name *</label>
            <input className="input max-w-sm min-h-[44px]" autoComplete="name" value={signName} onChange={(e) => setSignName(e.target.value)} />
          </div>
          <div className="flex gap-4 text-sm">
            <button type="button" className={`min-h-[44px] ${mode === "type" ? "tab-active pb-1" : "tab-inactive pb-1"}`} onClick={() => setMode("type")}>
              Type signature
            </button>
            <button type="button" className={`min-h-[44px] ${mode === "draw" ? "tab-active pb-1" : "tab-inactive pb-1"}`} onClick={() => setMode("draw")}>
              Draw signature
            </button>
          </div>
          {mode === "type" ? (
            signName.trim() ? <p className="font-display italic text-2xl">{signName}</p> : null
          ) : (
            <SignaturePad onChange={setDrawn} />
          )}
          <label className="flex items-start gap-3 min-h-[44px] py-2 text-sm text-neutral-600 cursor-pointer">
            <input type="checkbox" className="mt-0.5 h-5 w-5 shrink-0" checked={agree} onChange={(e) => setAgree(e.target.checked)} />
            I have read and agree to the terms, and I intend my signature to act as my electronic signature.
          </label>
          <button
            className="btn-primary min-h-[44px] w-full sm:w-auto"
            disabled={busy}
            onClick={() =>
              mode === "draw" && !drawn
                ? setError("Draw your signature in the box.")
                : post({ name: signName, agree, signatureImage: mode === "draw" ? drawn : "" }, `/api/sign/${contract.token}`)
            }
          >
            Sign agreement
          </button>
        </div>
      ) : null}

      {next === "payment" && payment ? (
        <div className="card p-5 space-y-3">
          <h2 className="font-display text-lg">Retainer, {money(payment.cents)}</h2>
          {payment.online && payment.bookingId ? (
            <>
              <p className="text-sm text-neutral-600">Pay the retainer securely by card, Apple Pay, Google Pay or PayPal, then come back here to confirm your booking.</p>
              <a className="btn-primary inline-flex items-center justify-center min-h-[48px] w-full" href={`/pay/booking/${payment.bookingId}`}>
                Pay the retainer
              </a>
            </>
          ) : (
            <div role="status" data-payments-status="none" className="rounded-lg border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
              <p className="font-medium">Payments not connected yet</p>
              <p className="mt-1">
                You can&apos;t pay online here right now, and you have not been charged. Your photographer will arrange the retainer with you.
                Once they record it, you can confirm your booking here.
              </p>
            </div>
          )}
        </div>
      ) : null}

      {next === "confirm" ? (
        <div className="card p-5 space-y-3 text-center">
          <h2 className="font-display text-lg">Everything is ready</h2>
          <p className="text-sm text-neutral-500">Confirm your booking to lock in this time.</p>
          <button className="btn-primary min-h-[44px] w-full sm:w-auto" disabled={busy} onClick={() => post({ action: "complete" })}>
            Confirm my booking
          </button>
        </div>
      ) : null}
    </div>
  );
}
