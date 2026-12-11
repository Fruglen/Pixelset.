"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { SignatureInput } from "@/components/signature-input";
import { ContractFieldInputs, focusContractField } from "@/components/contract-document";
import { missingRequiredFields, type ContractField } from "@/lib/contract-docs";

// M58: the photographer countersigns from Studio Manager, typed or drawn,
// the same way the client signs. Their own fill-in fields (M59) are
// completed here too and are required before the signature is accepted.
export function BusinessSignPanel({
  contractId,
  businessName,
  defaultName,
  fields,
  initialValues,
  clientSigned,
  draft,
  beforeSign,
}: {
  contractId: string;
  businessName: string;
  defaultName: string;
  fields: ContractField[];
  initialValues: Record<string, string>;
  clientSigned: boolean;
  draft: boolean;
  beforeSign: () => Promise<boolean>;
}) {
  const router = useRouter();
  const mine = fields.filter((f) => f.signer === "BUSINESS");
  const [values, setValues] = useState<Record<string, string>>(() => {
    const v: Record<string, string> = {};
    for (const f of mine) {
      const x = initialValues[f.id] ?? f.defaultValue ?? "";
      if (x) v[f.id] = x;
    }
    return v;
  });
  const [name, setName] = useState(defaultName);
  const [mode, setMode] = useState<"type" | "draw">("type");
  const [drawn, setDrawn] = useState("");
  const [agree, setAgree] = useState(false);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [badField, setBadField] = useState("");
  const [saved, setSaved] = useState("");
  const missing = missingRequiredFields(mine, "BUSINESS", values);

  async function saveValues() {
    setBusy("save");
    setError("");
    const res = await fetch(`/api/studio/contracts/${contractId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ businessFieldValues: values }),
    });
    const out = await res.json().catch(() => ({}));
    setBusy("");
    if (!res.ok) return setError(out.error ?? "Could not save");
    setSaved("Saved, the client sees these on their copy");
    setTimeout(() => setSaved(""), 2500);
    router.refresh();
  }

  async function sign() {
    setError("");
    setBadField("");
    if (missing.length) {
      setError(`Fill in: ${missing[0].label}`);
      setBadField(missing[0].id);
      focusContractField(missing[0].id);
      return;
    }
    if (!name.trim()) return setError("Type your full name to sign.");
    if (mode === "draw" && !drawn) return setError("Draw your signature in the box.");
    if (!agree) return setError(`Tick the box to confirm you sign for ${businessName}.`);
    setBusy("sign");
    if (!(await beforeSign())) {
      setBusy("");
      return;
    }
    const res = await fetch(`/api/studio/contracts/${contractId}/countersign`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name, agree, signatureImage: mode === "draw" ? drawn : "", fieldValues: values }),
    });
    const out = await res.json().catch(() => ({}));
    setBusy("");
    if (!res.ok) {
      setError(out.error ?? "Could not sign");
      if (out.fieldId) {
        setBadField(out.fieldId);
        focusContractField(out.fieldId);
      }
      return;
    }
    router.refresh();
  }

  return (
    <section className="card p-5 space-y-4 border-amber-300 bg-amber-50/30" aria-labelledby="your-signature">
      <div>
        <h2 id="your-signature" className="font-display text-lg">
          {clientSigned ? "The client signed, add your signature" : "Your signature"}
        </h2>
        <p className="text-xs text-neutral-600 mt-0.5">
          {clientSigned
            ? "Your countersignature completes this contract. The client gets the fully signed copy by email."
            : draft
              ? "You can sign now, before sending, or after the client signs. Signing locks the contract text."
              : "You can sign now or after the client signs. Signing locks the contract text."}
        </p>
      </div>
      {mine.length ? (
        <div className="space-y-3">
          <div className="flex items-center justify-between gap-2">
            <p className="text-sm font-medium">Your fields</p>
            <span className={`text-xs ${missing.length ? "text-amber-700" : "text-emerald-700"}`}>
              {missing.length ? `${missing.length} required left` : "All required fields done"}
            </span>
          </div>
          <ContractFieldInputs fields={mine} values={values} onChange={setValues} badFieldId={badField} />
          <div className="flex items-center gap-2">
            <button className="btn-secondary min-h-[44px]" disabled={!!busy} onClick={saveValues}>
              {busy === "save" ? "Saving…" : "Save without signing"}
            </button>
            {saved ? <span className="text-xs text-emerald-700">{saved}</span> : null}
          </div>
        </div>
      ) : null}
      <SignatureInput name={name} onName={setName} mode={mode} onMode={setMode} onDrawn={setDrawn} idPrefix="biz-sig" nameLabel="Your full name" />
      <label className="flex items-start gap-3 text-sm text-neutral-600 cursor-pointer min-h-[44px]">
        <input type="checkbox" className="mt-0.5 h-4 w-4 shrink-0" checked={agree} onChange={(e) => setAgree(e.target.checked)} />
        I am authorized to sign for {businessName} and intend this to be my electronic signature.
      </label>
      {error ? (
        <p className="text-sm text-red-600" role="alert">
          {error}
        </p>
      ) : null}
      <button className="btn-primary min-h-[44px] w-full sm:w-auto" disabled={!!busy} onClick={sign}>
        {busy === "sign" ? "Signing…" : clientSigned ? "Countersign and complete" : "Sign as the business"}
      </button>
    </section>
  );
}
