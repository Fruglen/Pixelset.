"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { SignatureInput } from "@/components/signature-input";
import { ContractFieldInputs, focusContractField, useContractFill } from "@/components/contract-document";
import { missingRequiredFields, validateFieldValues, type ContractField } from "@/lib/contract-docs";

export function SignForm({
  token,
  secondSigner,
  expiresAt,
  accent = "",
  fields = [],
}: {
  token: string;
  secondSigner: boolean;
  expiresAt: string;
  accent?: string;
  fields?: ContractField[];
}) {
  const router = useRouter();
  const { values, setValues } = useContractFill();
  const [name, setName] = useState("");
  const [agree, setAgree] = useState(false);
  const [mode, setMode] = useState<"type" | "draw">("type");
  const [drawn, setDrawn] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [badField, setBadField] = useState("");

  const missing = missingRequiredFields(fields, "CLIENT", values);

  async function sign() {
    setError("");
    setBadField("");
    // M59: the same check the server runs, so a missed field is pointed out in place.
    if (fields.length) {
      const check = validateFieldValues(fields, "CLIENT", values, {});
      if (!check.ok) {
        setError(check.error);
        setBadField(check.fieldId);
        focusContractField(check.fieldId);
        return;
      }
    }
    if (!name.trim()) return setError("Type your full name to sign.");
    if (mode === "draw" && !drawn) return setError("Draw your signature in the box.");
    if (!agree) return setError("Tick the box to confirm you agree.");
    setBusy(true);
    const res = await fetch(`/api/sign/${token}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name, agree, signatureImage: mode === "draw" ? drawn : "", ...(fields.length ? { fieldValues: values } : {}) }),
    });
    const data = await res.json().catch(() => ({}));
    setBusy(false);
    if (!res.ok) {
      setError(data.error ?? "Could not sign.");
      if (data.fieldId) {
        setBadField(data.fieldId);
        focusContractField(data.fieldId);
      }
      return;
    }
    router.refresh();
  }

  return (
    <div className="card p-5 sm:p-6 space-y-5 no-print">
      <h2 className="font-display text-lg">{secondSigner ? "Second signature required" : "Sign this agreement"}</h2>
      {expiresAt ? <p className="text-xs text-neutral-500">Open for signing until {expiresAt}.</p> : null}
      {fields.length ? (
        <div className="space-y-3">
          <div className="flex items-center justify-between gap-2">
            <p className="text-sm font-medium">1. Fill in the blanks</p>
            <span className={`text-xs ${missing.length ? "text-amber-700" : "text-emerald-700"}`}>
              {missing.length ? `${missing.length} required left` : "All required fields done"}
            </span>
          </div>
          <ContractFieldInputs fields={fields} values={values} onChange={setValues} badFieldId={badField} />
          <p className="text-sm font-medium pt-2">2. Sign</p>
        </div>
      ) : null}
      <SignatureInput name={name} onName={setName} mode={mode} onMode={setMode} onDrawn={setDrawn} />
      <label className="flex items-start gap-3 text-sm text-neutral-600 cursor-pointer min-h-[44px]">
        <input type="checkbox" className="mt-0.5 h-4 w-4 shrink-0" checked={agree} onChange={(e) => setAgree(e.target.checked)} />
        I have read and agree to the terms above, and I intend my signature to act as my electronic signature. My
        signature is recorded with a timestamp, IP address and browser details.
      </label>
      {error ? (
        <p className="text-sm text-red-600" role="alert">
          {error}
        </p>
      ) : null}
      <button
        className="btn-primary min-h-[44px] w-full sm:w-auto"
        style={accent ? { backgroundColor: accent, borderColor: accent } : undefined}
        disabled={busy}
        onClick={sign}
      >
        {busy ? "Signing…" : "Sign agreement"}
      </button>
    </div>
  );
}
