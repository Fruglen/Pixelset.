"use client";

import { CONTRACT_FIELD_TYPES, fieldToken, type ContractField } from "@/lib/contract-docs";

// M59: fillable fields for contracts and contract templates. Each field is
// placed in the text with {{field:ID}}; "Insert" drops the token at the cursor.
export function ContractFieldsEditor({
  fields,
  onChange,
  onInsert,
  placedIds,
  disabled = false,
}: {
  fields: ContractField[];
  onChange: (next: ContractField[]) => void;
  onInsert: (token: string) => void;
  placedIds: Set<string>;
  disabled?: boolean;
}) {
  const upd = (i: number, patch: Partial<ContractField>) => onChange(fields.map((f, j) => (j === i ? { ...f, ...patch } : f)));
  function add() {
    const id = `fld${Date.now().toString(36)}`;
    onChange([...fields, { id, label: "", type: "text", required: true, signer: "CLIENT" }]);
  }

  return (
    <div className="space-y-3">
      <div>
        <h3 className="font-display text-lg">Fill-in fields</h3>
        <p className="text-xs text-neutral-500">
          Blanks the client (or you) fill in before signing, such as a guest count, a second contact or initials next to a clause. Required
          fields must be filled before the signature is accepted.
        </p>
      </div>
      {fields.map((f, i) => {
        const placed = placedIds.has(f.id);
        return (
          <div key={f.id} className="border border-neutral-200 rounded-md p-3 space-y-2">
            <div className="grid grid-cols-2 sm:grid-cols-[1fr_130px_150px] gap-2">
              <input
                className="input min-h-[44px] col-span-2 sm:col-span-1"
                placeholder="Field label, e.g. Number of guests"
                aria-label="Field label"
                disabled={disabled}
                value={f.label}
                onChange={(e) => upd(i, { label: e.target.value })}
              />
              <select className="input min-h-[44px]" aria-label="Field type" disabled={disabled} value={f.type} onChange={(e) => upd(i, { type: e.target.value as ContractField["type"], defaultValue: "" })}>
                {CONTRACT_FIELD_TYPES.map((t) => (
                  <option key={t.v} value={t.v}>
                    {t.label}
                  </option>
                ))}
              </select>
              <select className="input min-h-[44px]" aria-label="Who fills it" disabled={disabled} value={f.signer} onChange={(e) => upd(i, { signer: e.target.value === "BUSINESS" ? "BUSINESS" : "CLIENT" })}>
                <option value="CLIENT">Client fills</option>
                <option value="BUSINESS">I fill</option>
              </select>
            </div>
            {f.type !== "initials" ? (
              f.type === "checkbox" ? (
                <label className="flex items-center gap-2 text-xs text-neutral-600 min-h-[44px]">
                  <input type="checkbox" className="h-4 w-4" disabled={disabled} checked={f.defaultValue === "yes"} onChange={(e) => upd(i, { defaultValue: e.target.checked ? "yes" : "" })} />
                  Ticked by default
                </label>
              ) : (
                <input
                  className="input min-h-[44px] text-xs"
                  type={f.type === "date" ? "date" : "text"}
                  placeholder="Default value (optional, can be changed when filling in)"
                  aria-label="Default value"
                  disabled={disabled}
                  value={f.defaultValue ?? ""}
                  onChange={(e) => upd(i, { defaultValue: e.target.value })}
                />
              )
            ) : null}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label className="flex items-center gap-2 text-sm min-h-[44px] cursor-pointer">
                <input type="checkbox" className="h-4 w-4" disabled={disabled} checked={f.required} onChange={(e) => upd(i, { required: e.target.checked })} />
                Required
              </label>
              <div className="flex items-center gap-2">
                <span className={`text-[11px] ${placed ? "text-emerald-700" : "text-amber-700"}`}>{placed ? "Placed in the text" : "Not placed, shows below the text"}</span>
                <button type="button" className="btn-secondary min-h-[44px] text-xs" disabled={disabled || !f.label.trim()} onClick={() => onInsert(fieldToken(f.id))}>
                  Insert at cursor
                </button>
                <button type="button" className="min-h-[44px] px-2 text-sm underline text-red-600" disabled={disabled} onClick={() => onChange(fields.filter((_, j) => j !== i))}>
                  Remove
                </button>
              </div>
            </div>
          </div>
        );
      })}
      {!disabled ? (
        <button type="button" className="btn-secondary min-h-[44px]" onClick={add}>
          + Field
        </button>
      ) : null}
    </div>
  );
}
