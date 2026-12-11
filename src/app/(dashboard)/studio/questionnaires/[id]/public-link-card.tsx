"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";

// M54: one shareable link that collects many submissions. Each submission
// becomes a contact and a response under this questionnaire.
export function PublicLinkCard({
  questionnaireId,
  initial,
}: {
  questionnaireId: string;
  initial: { token: string; active: boolean; title: string; submissions: number } | null;
}) {
  const router = useRouter();
  const [link, setLink] = useState(initial);
  const [title, setTitle] = useState(initial?.title ?? "");
  const [origin, setOrigin] = useState("");
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => setOrigin(window.location.origin), []);

  async function update(data: { active?: boolean; title?: string }) {
    setBusy(true);
    setError("");
    const res = await fetch(`/api/studio/questionnaires/${questionnaireId}/link`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(data),
    });
    const out = await res.json().catch(() => ({}));
    setBusy(false);
    if (!res.ok) return setError(out.error ?? "Could not update the link.");
    setLink(out.link);
    router.refresh();
  }

  const url = link ? `${origin}/q/${link.token}` : "";
  const on = !!link?.active;

  async function copy() {
    if (!url) return;
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setError("Copy did not work here, select the link and copy it by hand.");
    }
  }

  return (
    <section className="card p-5 space-y-3">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 className="font-display text-lg">Public link</h2>
          <p className="text-xs text-neutral-500 mt-0.5">
            Share one link (bio, website, email) and collect as many answers as you like. Each person becomes a contact and their answers
            show under Responses.
          </p>
        </div>
        <button
          type="button"
          role="switch"
          aria-checked={on}
          aria-label={on ? "Turn the public link off" : "Turn the public link on"}
          disabled={busy}
          onClick={() => update({ active: !on })}
          className="shrink-0 min-h-[44px] min-w-[64px] flex items-center justify-center"
        >
          <span className={`relative inline-block h-7 w-12 rounded-full transition-colors ${on ? "bg-emerald-500" : "bg-neutral-300"}`}>
            <span className={`absolute top-0.5 h-6 w-6 rounded-full bg-white shadow transition-all ${on ? "left-[22px]" : "left-0.5"}`} />
          </span>
        </button>
      </div>
      {error ? <p className="text-sm text-red-600">{error}</p> : null}
      {link ? (
        <>
          <p className={`text-xs font-medium ${on ? "text-emerald-700" : "text-neutral-500"}`}>
            {on ? "On, accepting answers" : "Off, the link shows a closed message"} · {link.submissions} {link.submissions === 1 ? "submission" : "submissions"}
          </p>
          <div className="flex flex-col sm:flex-row gap-2">
            <input className="input font-mono text-xs min-h-[44px]" readOnly value={url} onFocus={(e) => e.target.select()} aria-label="Public link" />
            <div className="flex gap-2">
              <button className="btn-secondary min-h-[44px] whitespace-nowrap flex-1" onClick={copy}>
                {copied ? "Copied" : "Copy link"}
              </button>
              <a href={`/q/${link.token}`} target="_blank" rel="noreferrer" className="btn-secondary min-h-[44px] whitespace-nowrap flex-1">
                Open ↗
              </a>
            </div>
          </div>
          <div className="flex flex-col sm:flex-row gap-2 sm:items-end">
            <div className="flex-1">
              <label className="label" htmlFor="ql-title">
                Page title (optional)
              </label>
              <input id="ql-title" className="input min-h-[44px]" placeholder="Defaults to the questionnaire name" value={title} onChange={(e) => setTitle(e.target.value)} />
            </div>
            <button className="btn-secondary min-h-[44px]" disabled={busy || title === link.title} onClick={() => update({ title })}>
              Save title
            </button>
          </div>
        </>
      ) : (
        <p className="text-xs text-neutral-500">Off. Switch it on to get a link.</p>
      )}
    </section>
  );
}
