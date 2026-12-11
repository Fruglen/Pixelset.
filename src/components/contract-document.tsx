"use client";

import { createContext, useContext, useMemo, useState } from "react";
import { displayFieldValue, splitContractBody, type ContractField, type ContractSigner } from "@/lib/contract-docs";

// M59: renders a contract body with its fill-in fields. Filled values show
// inline; blanks for the person signing are highlighted and tap to jump to
// their input; blanks for the other party show who fills them.

type FillState = { values: Record<string, string>; setValues: (v: Record<string, string>) => void };
const FillContext = createContext<FillState | null>(null);

/** Shares field values between the live document and the signing form on one page. */
export function ContractFillProvider({ initial, children }: { initial: Record<string, string>; children: React.ReactNode }) {
  const [values, setValues] = useState(initial);
  const v = useMemo(() => ({ values, setValues }), [values]);
  return <FillContext.Provider value={v}>{children}</FillContext.Provider>;
}

export function useContractFill(): FillState {
  const ctx = useContext(FillContext);
  if (!ctx) throw new Error("useContractFill needs a ContractFillProvider");
  return ctx;
}

export function focusContractField(id: string) {
  const el = document.getElementById(`cf-${id}`);
  if (!el) return;
  el.scrollIntoView({ behavior: "smooth", block: "center" });
  (el as HTMLElement).focus({ preventScroll: true });
}

export function ContractDocument({
  body,
  fields,
  values,
  activeSigner = null,
  businessName = "the business",
  className = "",
}: {
  body: string;
  fields: ContractField[];
  values: Record<string, string>;
  activeSigner?: ContractSigner | null;
  businessName?: string;
  className?: string;
}) {
  const { segments, unplaced } = useMemo(() => splitContractBody(body, fields), [body, fields]);

  const chip = (f: ContractField) => {
    const v = values[f.id] ?? "";
    if (f.type === "checkbox") {
      const on = v === "yes";
      const mine = activeSigner === f.signer;
      return mine ? (
        <button key={f.id} type="button" className="inline-flex items-center gap-1 underline decoration-dotted text-left" onClick={() => focusContractField(f.id)}>
          {on ? "☑" : "☐"} {f.label}
          {!on && f.required ? <span className="text-red-600">*</span> : null}
        </button>
      ) : (
        <span key={f.id}>
          {on ? "☑" : "☐"} {f.label}
        </span>
      );
    }
    if (v) {
      return (
        <span key={f.id} className="font-medium underline decoration-neutral-400 underline-offset-4" title={f.label}>
          {displayFieldValue(f, v)}
        </span>
      );
    }
    if (activeSigner === f.signer) {
      return (
        <button
          key={f.id}
          type="button"
          onClick={() => focusContractField(f.id)}
          className="inline rounded bg-amber-100 text-amber-900 px-1.5 py-0.5 text-[0.85em] font-medium border border-amber-300 hover:bg-amber-200 no-print-shadow"
        >
          {f.label}
          {f.required ? " *" : ""}
        </button>
      );
    }
    return (
      <span key={f.id} className="inline rounded bg-neutral-100 text-neutral-500 px-1.5 py-0.5 text-[0.85em]">
        {f.label} ({f.signer === "BUSINESS" ? `filled by ${businessName}` : "filled by the client"})
      </span>
    );
  };

  return (
    <div className={className}>
      <div className="whitespace-pre-wrap">
        {segments.map((s, i) => (s.kind === "text" ? <span key={i}>{s.text}</span> : chip(s.field)))}
      </div>
      {unplaced.length ? (
        <div className="mt-8 pt-4 border-t border-neutral-200 space-y-1.5">
          <p className="text-xs uppercase tracking-wide text-neutral-400">Details</p>
          {unplaced.map((f) => (
            <p key={f.id}>
              {f.type === "checkbox" ? null : <span className="text-neutral-500">{f.label}: </span>}
              {chip(f)}
            </p>
          ))}
        </div>
      ) : null}
    </div>
  );
}

/** The live document for a page wrapped in ContractFillProvider. */
export function LiveContractDocument(props: Omit<React.ComponentProps<typeof ContractDocument>, "values">) {
  const { values } = useContractFill();
  return <ContractDocument {...props} values={values} />;
}

/** Inputs for one signer's fields (in the order they appear). */
export function ContractFieldInputs({
  fields,
  values,
  onChange,
  badFieldId = "",
}: {
  fields: ContractField[];
  values: Record<string, string>;
  onChange: (next: Record<string, string>) => void;
  badFieldId?: string;
}) {
  const set = (id: string, v: string) => onChange({ ...values, [id]: v });
  return (
    <div className="space-y-4">
      {fields.map((f) => {
        const bad = badFieldId === f.id;
        const cls = `input min-h-[44px] ${bad ? "!border-red-500" : ""}`;
        const v = values[f.id] ?? "";
        if (f.type === "checkbox") {
          return (
            <label key={f.id} className={`flex items-center gap-3 min-h-[44px] px-3 rounded-md border cursor-pointer text-sm ${bad ? "border-red-400" : "border-neutral-200"}`}>
              <input id={`cf-${f.id}`} type="checkbox" className="h-4 w-4" checked={v === "yes"} onChange={(e) => set(f.id, e.target.checked ? "yes" : "")} />
              <span>
                {f.label}
                {f.required ? <span className="text-red-600"> *</span> : null}
              </span>
            </label>
          );
        }
        return (
          <div key={f.id}>
            <label className="label" htmlFor={`cf-${f.id}`}>
              {f.label}
              {f.required ? <span className="text-red-600"> *</span> : null}
            </label>
            <input
              id={`cf-${f.id}`}
              className={`${cls} ${f.type === "initials" ? "!w-28 uppercase tracking-widest" : ""}`}
              type={f.type === "date" ? "date" : "text"}
              maxLength={f.type === "initials" ? 6 : 500}
              autoCapitalize={f.type === "initials" ? "characters" : undefined}
              value={v}
              onChange={(e) => set(f.id, f.type === "initials" ? e.target.value.toUpperCase() : e.target.value)}
            />
          </div>
        );
      })}
    </div>
  );
}
