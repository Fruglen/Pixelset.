"use client";

import { useState } from "react";
import type { GalleryPolicies } from "@/lib/gallery-policies";

// Plans build 2026-12-11 (P18): write the studio's policies once; every
// gallery links to them and the store checkout can ask clients to agree.
const FIELDS: { key: "terms" | "privacy" | "refunds"; label: string; hint: string }[] = [
  { key: "terms", label: "Terms of use", hint: "How clients may use the photos: personal use, sharing, printing elsewhere." },
  { key: "privacy", label: "Privacy note", hint: "What you keep about clients and how they can ask for it or have it removed." },
  { key: "refunds", label: "Refunds and reprints", hint: "What happens when an order arrives damaged, and what cannot be refunded." },
];

export default function PoliciesSection({
  initial,
  starter,
  previewSlug,
}: {
  initial: GalleryPolicies;
  starter: Pick<GalleryPolicies, "terms" | "privacy" | "refunds">;
  previewSlug: string;
}) {
  const [p, setP] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const [error, setError] = useState("");
  const any = Boolean(p.terms.trim() || p.privacy.trim() || p.refunds.trim());

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setMsg("");
    setError("");
    const res = await fetch("/api/account/policies", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(p) });
    const data = await res.json().catch(() => ({}));
    setBusy(false);
    if (!res.ok) return setError(data.error || "Could not save your policies");
    setP(data.policies);
    setMsg(any ? "Saved. Every gallery now links to these." : "Saved. Galleries show no policy links.");
  }

  return (
    <form onSubmit={save} className="max-w-xl mt-6" data-testid="gallery-policies">
      <section className="card p-6 space-y-4">
        <div>
          <h2 className="font-display text-lg">Terms and policies</h2>
          <p className="text-sm text-neutral-500 mt-1">
            Written once here, shown on every gallery: a link in the gallery footer and at the store checkout. Leave a box empty to leave that policy out.
          </p>
        </div>
        {FIELDS.map((f) => (
          <div key={f.key}>
            <div className="flex items-center justify-between gap-3">
              <label className="label" htmlFor={`policy-${f.key}`}>
                {f.label}
              </label>
              {!p[f.key].trim() && (
                <button type="button" className="text-sm underline min-h-[44px]" onClick={() => setP({ ...p, [f.key]: starter[f.key] })}>
                  Start from an example
                </button>
              )}
            </div>
            <textarea id={`policy-${f.key}`} className="input h-36" value={p[f.key]} maxLength={20000} onChange={(e) => setP({ ...p, [f.key]: e.target.value })} />
            <p className="text-xs text-neutral-500 mt-1">{f.hint}</p>
          </div>
        ))}
        <label className="flex items-start gap-3 min-h-[44px] text-sm">
          <input type="checkbox" className="mt-1" checked={p.requireAccept && any} disabled={!any} onChange={(e) => setP({ ...p, requireAccept: e.target.checked })} />
          <span>
            Clients must tick &quot;I agree&quot; before they pay in the store
            <span className="block text-xs text-neutral-500">The order records that they agreed, and when.</span>
          </span>
        </label>
        <p className="text-xs text-neutral-500">The examples are a starting point, not legal advice. Check them against the rules where you work.</p>
        <div className="flex items-center gap-3 flex-wrap">
          <button className="btn-primary min-h-[44px]" disabled={busy}>
            {busy ? "Saving…" : "Save policies"}
          </button>
          {previewSlug && any && (
            <a className="text-sm underline min-h-[44px] inline-flex items-center" href={`/g/${previewSlug}/policies`} target="_blank" rel="noreferrer">
              See what clients see
            </a>
          )}
          {msg && <span className="text-sm text-emerald-700" role="status">{msg}</span>}
          {error && <span className="text-sm text-red-600" role="alert">{error}</span>}
        </div>
      </section>
    </form>
  );
}
