"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

// Store build (labs builder), Dec 11: a price sheet's lab options. Which lab
// prints it, colour correction (S24, said plainly when the lab has no such
// option), and each lab product's code at that lab.

type LabOpt = { id: string; name: string; kind: "api" | "email"; colorCorrection: { supported: boolean; note: string }; status: string; ready: boolean };

export default function SheetLabOptions({
  sheetId,
  isLabSheet,
  labId,
  colorCorrection,
  labs,
  products,
}: {
  sheetId: string;
  isLabSheet: boolean;
  labId: string;
  colorCorrection: boolean;
  labs: LabOpt[];
  products: { id: string; name: string; labSku: string; sizes: string[] }[];
}) {
  const router = useRouter();
  const [lab, setLab] = useState(labId);
  const [cc, setCc] = useState(colorCorrection);
  const [skus, setSkus] = useState<Record<string, string>>(Object.fromEntries(products.map((p) => [p.id, p.labSku])));
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);
  const info = labs.find((l) => l.id === lab) ?? labs[0];

  async function patch(body: Record<string, unknown>) {
    setBusy(true);
    setMsg("");
    const res = await fetch(`/api/store/price-sheets/${sheetId}/lab`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    const json = await res.json().catch(() => ({}));
    setBusy(false);
    setMsg(res.ok ? "Saved." : json.error || "Could not save");
    router.refresh();
  }

  const codeHelp =
    info.id === "whcc"
      ? "WHCC product ref from WHCC's catalog, e.g. the ref of their photo print. Fixed options can follow, e.g. ref?paper=lustre. The size is matched from each size name."
      : info.id === "prodigi"
        ? "Prodigi SKU for the product (one per size if sizes differ: use the size's own product)."
        : `Your ${info.name} product code, written on the emailed order sheet (optional).`;

  return (
    <div className="card p-4 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="label !mb-0">Lab</p>
        <span className={`text-xs px-2 py-1 rounded-full ${info.ready ? "bg-emerald-50 text-emerald-700" : "bg-neutral-100 text-neutral-600"}`}>
          {info.ready ? info.status : info.kind === "api" ? "Needs your lab account" : "Needs order email"}
        </span>
      </div>
      {isLabSheet && (
        <div className="max-w-xs">
          <label className="label" htmlFor="sheet-lab">
            Printed by
          </label>
          <select
            id="sheet-lab"
            className="input min-h-[44px]"
            value={lab}
            disabled={busy}
            onChange={(e) => {
              setLab(e.target.value);
              void patch({ lab: e.target.value });
            }}
          >
            {labs.map((l) => (
              <option key={l.id} value={l.id}>
                {l.name}
              </option>
            ))}
          </select>
        </div>
      )}
      {!info.ready && (
        <p className="text-sm text-neutral-600">
          Orders from this sheet wait on the order page until {info.name} is connected.{" "}
          <a className="underline" href="/store/settings#lab-connections">
            Connect {info.name}
          </a>
        </p>
      )}
      <div>
        <label className="flex items-center gap-2 text-sm min-h-[44px]">
          <input
            type="checkbox"
            checked={cc}
            disabled={busy}
            onChange={(e) => {
              setCc(e.target.checked);
              void patch({ colorCorrection: e.target.checked });
            }}
          />
          Ask the lab to colour-correct prints from this sheet
        </label>
        <p className={`text-xs ${info.colorCorrection.supported ? "text-neutral-500" : "text-amber-700"}`}>{info.colorCorrection.note}</p>
      </div>
      {products.length > 0 && (
        <div className="space-y-2">
          <p className="label !mb-0">Lab product codes</p>
          <p className="text-xs text-neutral-500">{codeHelp}</p>
          {products.map((p) => (
            <div key={p.id} className="grid grid-cols-1 sm:grid-cols-[1fr_1fr] gap-1 sm:gap-3 items-center">
              <label className="text-sm" htmlFor={`sku-${p.id}`}>
                {p.name}
                <span className="block text-xs text-neutral-400">{p.sizes.join(", ")}</span>
              </label>
              <input
                id={`sku-${p.id}`}
                className="input min-h-[44px]"
                value={skus[p.id] ?? ""}
                onChange={(e) => setSkus({ ...skus, [p.id]: e.target.value })}
                placeholder={info.kind === "api" ? "Required" : "Optional"}
              />
            </div>
          ))}
          <button className="btn-secondary min-h-[44px]" disabled={busy} onClick={() => patch({ labSkus: skus })}>
            Save product codes
          </button>
        </div>
      )}
      {msg && <p className="text-sm text-neutral-600">{msg}</p>}
    </div>
  );
}
