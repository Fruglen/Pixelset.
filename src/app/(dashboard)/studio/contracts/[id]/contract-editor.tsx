"use client";

import { useMemo, useRef, useState } from "react";
import { BrandingFields } from "../branding-fields";
import { BusinessSignPanel } from "./business-sign-panel";
import { ContractFieldsEditor } from "@/components/contract-fields-editor";
import { ContractDocument } from "@/components/contract-document";
import { DocumentVariablesPicker } from "@/components/document-variables-picker";
import { CONTRACT_STATUS_LABELS, splitContractBody, type ContractField } from "@/lib/contract-docs";
import { unresolvedVariables, type CustomVariable } from "@/lib/contract-vars";
import Link from "next/link";
import { useRouter } from "next/navigation";

function fmtDateTime(iso: string) {
  return new Date(iso).toLocaleString("en-US", {
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

const BADGE: Record<string, string> = {
  SIGNED: "bg-emerald-100 text-emerald-700",
  SENT: "bg-blue-100 text-blue-700",
  AWAITING_SECOND: "bg-amber-100 text-amber-700",
  AWAITING_BUSINESS: "bg-amber-200 text-amber-900",
  SCHEDULED: "bg-purple-100 text-purple-700",
  EXPIRED: "bg-red-100 text-red-700",
  DRAFT: "bg-neutral-100 text-neutral-600",
};

interface ContractData {
  id: string;
  title: string;
  body: string;
  status: string;
  derived: string;
  token: string;
  contactId: string;
  contactName: string;
  templateName: string;
  bookingTitle: string;
  expiresAt: string;
  scheduledSendAt: string;
  secondSignerEmail: string;
  signerName: string;
  signedAt: string;
  signerIp: string;
  signerUserAgent: string;
  secondSignerName: string;
  secondSignedAt: string;
  secondSignerIp: string;
  secondSignerUserAgent: string;
  sentAt: string;
  brandLogoUrl: string;
  brandColor: string;
  headerImageUrl: string;
  signatureImage: string;
  secondSignatureImage: string;
  requireBusinessSignature: boolean;
  businessSignerName: string;
  businessSignatureImage: string;
  businessSignedAt: string;
  fields: ContractField[];
  fieldValues: Record<string, string>;
}

export function ContractEditor({
  contract,
  contacts,
  businessName,
  signerDefaultName,
  smartFields,
  customVariables,
}: {
  contract: ContractData;
  contacts: { id: string; name: string }[];
  businessName: string;
  signerDefaultName: string;
  smartFields: { token: string; label: string }[];
  customVariables: CustomVariable[];
}) {
  const router = useRouter();
  // The text locks once anyone has signed (client or you).
  const signed = !!contract.signedAt || !!contract.businessSignedAt;
  const textRef = useRef<HTMLTextAreaElement>(null);
  const [requireBusiness, setRequireBusiness] = useState(contract.requireBusinessSignature);
  const [fields, setFields] = useState<ContractField[]>(contract.fields);
  const [preview, setPreview] = useState(false);
  const [form, setForm] = useState({
    title: contract.title,
    body: contract.body,
    contactId: contract.contactId,
    expiresAt: contract.expiresAt,
    scheduledSendAt: contract.scheduledSendAt,
    secondSignerEmail: contract.secondSignerEmail,
  });
  const [brand, setBrand] = useState({
    brandLogoUrl: contract.brandLogoUrl,
    brandColor: contract.brandColor,
    headerImageUrl: contract.headerImageUrl,
  });
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const [error, setError] = useState("");

  async function patch(data: Record<string, unknown>) {
    setError("");
    const res = await fetch(`/api/studio/contracts/${contract.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(data),
    });
    const out = await res.json().catch(() => ({}));
    if (!res.ok) {
      setError(out.error ?? "Save failed");
      return false;
    }
    router.refresh();
    return true;
  }

  const editable = () =>
    signed
      ? {}
      : {
          title: form.title,
          body: form.body,
          contactId: form.contactId || null,
          expiresAt: form.expiresAt || null,
          secondSignerEmail: form.secondSignerEmail,
          requireBusinessSignature: requireBusiness,
          fields: fields.filter((f) => f.label.trim()),
          ...brand,
        };

  async function save() {
    setBusy(true);
    const ok = await patch({ ...editable(), scheduledSendAt: form.scheduledSendAt || null });
    setBusy(false);
    if (ok) {
      setMsg("Saved");
      setTimeout(() => setMsg(""), 2000);
    }
    return ok;
  }

  async function withdrawSignature() {
    if (!confirm("Remove your signature? The contract text unlocks again.")) return;
    const res = await fetch(`/api/studio/contracts/${contract.id}/countersign`, { method: "DELETE" });
    const out = await res.json().catch(() => ({}));
    if (!res.ok) return setError(out.error ?? "Could not remove the signature");
    router.refresh();
  }

  function insertToken(token: string) {
    const el = textRef.current;
    const body = form.body;
    const start = el?.selectionStart ?? body.length;
    const end = el?.selectionEnd ?? body.length;
    setForm({ ...form, body: body.slice(0, start) + token + body.slice(end) });
    requestAnimationFrame(() => {
      if (!el) return;
      el.focus();
      el.selectionStart = el.selectionEnd = start + token.length;
    });
  }

  const placedIds = useMemo(
    () => new Set(splitContractBody(form.body, fields).segments.flatMap((x) => (x.kind === "field" ? [x.field.id] : []))),
    [form.body, fields]
  );
  const openVariables = useMemo(() => unresolvedVariables(form.body), [form.body]);
  const variableLabel = (key: string) =>
    smartFields.find((f) => f.token === `{{${key}}}`)?.label ?? customVariables.find((v) => `custom.${v.key}` === key)?.label ?? key;

  async function send() {
    setBusy(true);
    await patch({ ...editable(), action: "send" });
    setBusy(false);
  }

  async function remove() {
    if (!confirm("Delete this contract?")) return;
    await fetch(`/api/studio/contracts/${contract.id}`, { method: "DELETE" });
    router.push("/studio/contracts");
    router.refresh();
  }

  const signLink = `/sign/${contract.token}`;

  return (
    <div className="space-y-6 max-w-3xl">
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <div className="flex items-center gap-3">
          <Link href="/studio/contracts" className="text-sm text-neutral-500 hover:text-neutral-900">
            ← Contracts
          </Link>
          <span className={`text-[10px] px-2 py-0.5 rounded-full font-medium ${BADGE[contract.derived] ?? BADGE.DRAFT}`}>
            {CONTRACT_STATUS_LABELS[contract.derived] ?? contract.derived.replace("_", " ")}
          </span>
        </div>
        <div className="flex items-center gap-2 flex-wrap [&_button]:min-h-[44px]">
          {msg ? <span className="text-sm text-emerald-600">{msg}</span> : null}
          {error ? <span className="text-sm text-red-600">{error}</span> : null}
          <button className="btn-danger" onClick={remove}>
            Delete
          </button>
          {!signed ? (
            <button className="btn-secondary" disabled={busy} onClick={save}>
              Save
            </button>
          ) : null}
          {contract.status === "DRAFT" ? (
            <button className="btn-primary" disabled={busy} onClick={send}>
              {busy ? "…" : "Send now"}
            </button>
          ) : contract.status === "SENT" && !contract.signedAt ? (
            <button className="btn-secondary" disabled={busy} onClick={() => patch({ action: "revertToDraft" })}>
              Revert to draft
            </button>
          ) : null}
        </div>
      </div>

      {contract.requireBusinessSignature && !contract.businessSignedAt && contract.derived !== "EXPIRED" ? (
        <BusinessSignPanel
          contractId={contract.id}
          businessName={businessName}
          defaultName={signerDefaultName}
          fields={contract.fields}
          initialValues={contract.fieldValues}
          clientSigned={!!contract.signedAt}
          draft={contract.status === "DRAFT"}
          beforeSign={async () => (signed ? true : save())}
        />
      ) : null}

      {contract.status !== "DRAFT" ? (
        <div className="card p-4 flex flex-wrap items-center gap-2">
          <span className="text-sm text-neutral-500 whitespace-nowrap">Signing link:</span>
          <input className="input font-mono text-xs" readOnly value={signLink} onFocus={(e) => e.target.select()} />
          <button
            className="btn-secondary whitespace-nowrap"
            onClick={() => navigator.clipboard.writeText(`${window.location.origin}${signLink}`)}
          >
            Copy
          </button>
          <a href={signLink} target="_blank" rel="noreferrer" className="btn-secondary whitespace-nowrap">
            Open ↗
          </a>
        </div>
      ) : null}

      {(contract.signedAt || contract.secondSignedAt || contract.businessSignedAt) && (
        <div className="card p-5 border-emerald-200 bg-emerald-50/40">
          <h2 className="font-display text-lg mb-3">Signatures</h2>
          <div className="grid sm:grid-cols-2 gap-5 text-sm">
            {contract.signedAt ? (
              <div>
                {contract.signatureImage ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={contract.signatureImage} alt="Drawn signature" className="h-14 object-contain" />
                ) : null}
                <p className="font-display italic text-2xl">{contract.signerName}</p>
                <p className="text-xs text-neutral-500">{contract.signatureImage ? "Drawn signature" : "Typed signature"}</p>
                <p className="text-xs text-neutral-500 mt-1">
                  Signed {fmtDateTime(contract.signedAt)}
                  <br />
                  IP {contract.signerIp}
                  <br />
                  <span className="break-all">{contract.signerUserAgent.slice(0, 90)}</span>
                </p>
              </div>
            ) : null}
            {contract.secondSignedAt ? (
              <div>
                {contract.secondSignatureImage ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={contract.secondSignatureImage} alt="Drawn signature" className="h-14 object-contain" />
                ) : null}
                <p className="font-display italic text-2xl">{contract.secondSignerName}</p>
                <p className="text-xs text-neutral-500 mt-1">
                  Second signer · {fmtDateTime(contract.secondSignedAt)}
                  <br />
                  IP {contract.secondSignerIp}
                  <br />
                  <span className="break-all">{contract.secondSignerUserAgent.slice(0, 90)}</span>
                </p>
              </div>
            ) : contract.secondSignerEmail ? (
              <p className="text-xs text-amber-700 self-center">Awaiting second signature from {contract.secondSignerEmail}.</p>
            ) : null}
            {contract.businessSignedAt ? (
              <div>
                {contract.businessSignatureImage ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={contract.businessSignatureImage} alt="Your drawn signature" className="h-14 object-contain" />
                ) : null}
                <p className="font-display italic text-2xl">{contract.businessSignerName}</p>
                <p className="text-xs text-neutral-500 mt-1">
                  Signed for {businessName} · {fmtDateTime(contract.businessSignedAt)}
                </p>
                {!contract.signedAt ? (
                  <button className="text-xs underline text-neutral-500 min-h-[44px]" onClick={withdrawSignature}>
                    Remove my signature
                  </button>
                ) : null}
              </div>
            ) : !contract.signedAt ? (
              <p className="text-xs text-blue-700 self-center">Waiting for the client to sign.</p>
            ) : null}
          </div>
        </div>
      )}

      <section className="card p-5 space-y-4">
        <div className="grid sm:grid-cols-2 gap-3">
          <div>
            <label className="label">Title</label>
            <input className="input" disabled={signed} value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} />
          </div>
          <div>
            <label className="label">Client</label>
            <select className="input" disabled={signed} value={form.contactId} onChange={(e) => setForm({ ...form, contactId: e.target.value })}>
              <option value="">None</option>
              {contacts.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="label">Expires</label>
            <input
              type="date"
              className="input"
              disabled={signed}
              value={form.expiresAt}
              onChange={(e) => setForm({ ...form, expiresAt: e.target.value })}
            />
          </div>
          <div>
            <label className="label">Second signer email (optional)</label>
            <input
              className="input"
              disabled={signed}
              placeholder="partner@example.com"
              value={form.secondSignerEmail}
              onChange={(e) => setForm({ ...form, secondSignerEmail: e.target.value })}
            />
          </div>
          <label className="flex items-start gap-3 text-sm cursor-pointer min-h-[44px] sm:col-span-2">
            <input type="checkbox" className="mt-1 h-4 w-4" disabled={signed} checked={requireBusiness} onChange={(e) => setRequireBusiness(e.target.checked)} />
            <span>
              Require my signature too
              <span className="block text-xs text-neutral-500">The contract counts as fully signed only after you countersign. Save to apply.</span>
            </span>
          </label>
          {contract.status === "DRAFT" ? (
            <div>
              <label className="label">Scheduled send (optional)</label>
              <input
                type="datetime-local"
                className="input"
                value={form.scheduledSendAt}
                onChange={(e) => setForm({ ...form, scheduledSendAt: e.target.value })}
              />
              <p className="text-xs text-neutral-400 mt-1">The contract opens for signing automatically at this time.</p>
            </div>
          ) : null}
        </div>
        {contract.templateName || contract.bookingTitle ? (
          <p className="text-xs text-neutral-400">
            {contract.templateName ? `From template: ${contract.templateName}. ` : ""}
            {contract.bookingTitle ? `Linked booking: ${contract.bookingTitle}.` : ""}
          </p>
        ) : null}
      </section>

      <section className="card p-5">
        <BrandingFields value={brand} onChange={setBrand} disabled={signed} note="Shown on the client signing page: logo above the title, colour accents, and the header image across the top of the document." />
      </section>

      <section className="card p-5 space-y-3">
        {!signed ? <DocumentVariablesPicker smartFields={smartFields} initialCustom={customVariables} onInsert={insertToken} /> : null}
        <div className="flex items-center justify-between gap-2">
          <label className="label !mb-0" htmlFor="contract-text">
            Contract text {signed ? "(locked, already signed)" : ""}
          </label>
          <button type="button" className="text-xs underline text-neutral-600 min-h-[44px]" onClick={() => setPreview(!preview)}>
            {preview ? "Edit text" : "Preview as the client sees it"}
          </button>
        </div>
        {openVariables.length && !signed ? (
          <p className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-md px-3 py-2">
            Not filled yet: {openVariables.map(variableLabel).join(", ")}.{" "}
            {contract.status === "DRAFT" ? "They fill in when you send, if the client or your business details have them; otherwise type the text in." : "Type the text in, or leave it."}
          </p>
        ) : null}
        {preview || signed ? (
          <ContractDocument
            body={form.body}
            fields={fields}
            values={contract.fieldValues}
            businessName={businessName}
            className="text-sm leading-relaxed text-neutral-800 border border-neutral-200 rounded-md p-4 bg-white max-h-[640px] overflow-auto"
          />
        ) : (
          <textarea
            id="contract-text"
            ref={textRef}
            className="input min-h-[420px] font-mono text-xs leading-relaxed"
            value={form.body}
            onChange={(e) => setForm({ ...form, body: e.target.value })}
          />
        )}
      </section>

      <section className="card p-5">
        <ContractFieldsEditor fields={fields} onChange={setFields} onInsert={insertToken} placedIds={placedIds} disabled={signed} />
        {!signed ? (
          <div className="flex justify-end mt-4">
            <button className="btn-primary min-h-[44px]" disabled={busy} onClick={save}>
              {busy ? "Saving…" : "Save contract"}
            </button>
          </div>
        ) : null}
      </section>
    </div>
  );
}
