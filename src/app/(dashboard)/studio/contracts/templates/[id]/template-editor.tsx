"use client";

import { useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { BrandingFields } from "../../branding-fields";
import { ContractFieldsEditor } from "@/components/contract-fields-editor";
import { DocumentVariablesPicker } from "@/components/document-variables-picker";
import { splitContractBody, type ContractField } from "@/lib/contract-docs";
import type { CustomVariable } from "@/lib/contract-vars";

export function TemplateEditor({
  template,
  smartFields,
  customVariables,
}: {
  template: {
    id: string;
    name: string;
    body: string;
    brandLogoUrl: string;
    brandColor: string;
    headerImageUrl: string;
    requireBusinessSignature: boolean;
    fields: ContractField[];
  };
  smartFields: { token: string; label: string }[];
  customVariables: CustomVariable[];
}) {
  const router = useRouter();
  const [name, setName] = useState(template.name);
  const [body, setBody] = useState(template.body);
  const [brand, setBrand] = useState({
    brandLogoUrl: template.brandLogoUrl,
    brandColor: template.brandColor,
    headerImageUrl: template.headerImageUrl,
  });
  const [requireBusiness, setRequireBusiness] = useState(template.requireBusinessSignature);
  const [fields, setFields] = useState<ContractField[]>(template.fields);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const textRef = useRef<HTMLTextAreaElement>(null);

  async function save() {
    setBusy(true);
    const res = await fetch(`/api/studio/contract-templates/${template.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name, body, ...brand, requireBusinessSignature: requireBusiness, fields: fields.filter((f) => f.label.trim()) }),
    });
    setBusy(false);
    if (res.ok) {
      setMsg("Saved");
      setTimeout(() => setMsg(""), 2000);
      router.refresh();
    }
  }

  const placedIds = new Set(
    splitContractBody(body, fields)
      .segments.filter((x) => x.kind === "field")
      .map((x) => (x.kind === "field" ? x.field.id : ""))
  );

  function insertToken(token: string) {
    const el = textRef.current;
    if (!el) {
      setBody((b) => b + token);
      return;
    }
    const start = el.selectionStart ?? body.length;
    const end = el.selectionEnd ?? body.length;
    const next = body.slice(0, start) + token + body.slice(end);
    setBody(next);
    requestAnimationFrame(() => {
      el.focus();
      el.selectionStart = el.selectionEnd = start + token.length;
    });
  }

  return (
    <div className="space-y-5 max-w-3xl">
      <div className="flex items-center justify-between gap-3">
        <Link href="/studio/contracts" className="text-sm text-neutral-500 hover:text-neutral-900">
          ← Contracts
        </Link>
        <div className="flex items-center gap-2">
          {msg ? <span className="text-sm text-emerald-600">{msg}</span> : null}
          <button className="btn-primary min-h-[44px]" disabled={busy} onClick={save}>
            {busy ? "Saving…" : "Save template"}
          </button>
        </div>
      </div>

      <div className="card p-5 space-y-4">
        <div>
          <label className="label">Template name</label>
          <input className="input max-w-md" value={name} onChange={(e) => setName(e.target.value)} />
        </div>
        <BrandingFields value={brand} onChange={setBrand} note="New contracts made from this template start with this branding, and each contract can override it." />
        <label className="flex items-start gap-3 text-sm cursor-pointer min-h-[44px]">
          <input type="checkbox" className="mt-1 h-4 w-4" checked={requireBusiness} onChange={(e) => setRequireBusiness(e.target.checked)} />
          <span>
            Require my signature too
            <span className="block text-xs text-neutral-500">
              Contracts from this template count as fully signed only after you countersign from Studio Manager (you can sign before or after the client).
            </span>
          </span>
        </label>
        <DocumentVariablesPicker smartFields={smartFields} initialCustom={customVariables} onInsert={insertToken} />
        <div>
          <label className="label">Contract text</label>
          <textarea
            ref={textRef}
            className="input min-h-[460px] font-mono text-xs leading-relaxed"
            value={body}
            onChange={(e) => setBody(e.target.value)}
          />
          <p className="text-xs text-neutral-400 mt-2">
            Variables fill in automatically when a contract is created from this template (from the chosen
            client, session type and your business details). Unresolved fields stay visible so you can fill
            them by hand.
          </p>
        </div>
      </div>

      <div className="card p-5">
        <ContractFieldsEditor fields={fields} onChange={setFields} onInsert={insertToken} placedIds={placedIds} />
        <div className="flex justify-end items-center gap-2 mt-4">
          {msg ? <span className="text-sm text-emerald-600">{msg}</span> : null}
          <button className="btn-primary min-h-[44px]" disabled={busy} onClick={save}>
            {busy ? "Saving…" : "Save template"}
          </button>
        </div>
      </div>
    </div>
  );
}
