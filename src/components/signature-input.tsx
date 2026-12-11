"use client";

import { SignaturePad } from "@/components/signature-pad";

// Typed or drawn signature, used by the client signing page and the
// photographer's countersignature (M58), so both sign the same way.
export function SignatureInput({
  name,
  onName,
  mode,
  onMode,
  onDrawn,
  nameLabel = "Your full legal name",
  idPrefix = "sig",
}: {
  name: string;
  onName: (v: string) => void;
  mode: "type" | "draw";
  onMode: (m: "type" | "draw") => void;
  onDrawn: (dataUrl: string) => void;
  nameLabel?: string;
  idPrefix?: string;
}) {
  return (
    <div className="space-y-3">
      <div>
        <label className="label" htmlFor={`${idPrefix}-name`}>
          {nameLabel} <span className="text-red-600">*</span>
        </label>
        <input id={`${idPrefix}-name`} className="input min-h-[44px] sm:max-w-sm" autoComplete="name" value={name} onChange={(e) => onName(e.target.value)} />
      </div>
      <div>
        <div className="flex gap-4 text-sm mb-2" role="tablist">
          <button type="button" role="tab" aria-selected={mode === "type"} className={`min-h-[44px] ${mode === "type" ? "tab-active" : "tab-inactive"}`} onClick={() => onMode("type")}>
            Type signature
          </button>
          <button type="button" role="tab" aria-selected={mode === "draw"} className={`min-h-[44px] ${mode === "draw" ? "tab-active" : "tab-inactive"}`} onClick={() => onMode("draw")}>
            Draw signature
          </button>
        </div>
        {mode === "type" ? (
          name.trim() ? <p className="font-display italic text-2xl mt-2 text-neutral-800">{name}</p> : <p className="text-xs text-neutral-400">Your typed name becomes your signature.</p>
        ) : (
          <SignaturePad onChange={onDrawn} />
        )}
      </div>
    </div>
  );
}
