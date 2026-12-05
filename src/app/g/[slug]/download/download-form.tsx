"use client";

// GLE-232 (E10): client form for the standalone DOWNLOAD PHOTOS page.
// Submitting calls the existing emailed-download endpoint; the PIN is
// validated server-side there, exactly like the in-gallery flow.
import { useState } from "react";

export default function DownloadAllForm({
  slug,
  pinEnabled,
  strings,
}: {
  slug: string;
  pinEnabled: boolean;
  strings: {
    body: string;
    yourEmail: string;
    pinLabel: string;
    next: string;
    queuedTitle: string;
    queuedBody: string;
    invalidPin: string;
    genericError: string;
  };
}) {
  const [email, setEmail] = useState("");
  const [pin, setPin] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [queued, setQueued] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      const qs = new URLSearchParams({ slug, all: "1", email: "1", to: email });
      if (pinEnabled && pin) qs.set("pin", pin);
      const res = await fetch(`/api/download?${qs.toString()}`);
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error || strings.invalidPin || strings.genericError);
        return;
      }
      setQueued(true);
    } catch {
      setError(strings.genericError);
    } finally {
      setBusy(false);
    }
  }

  if (queued) {
    return (
      <div data-testid="download-page-queued">
        <p className="font-medium mb-1">{strings.queuedTitle}</p>
        <p className="text-sm text-neutral-600">{strings.queuedBody.replace("{email}", email)}</p>
      </div>
    );
  }

  return (
    <form onSubmit={submit} className="space-y-3" data-testid="download-page-form">
      <p className="text-sm text-neutral-600">{strings.body}</p>
      <div>
        <label className="label">{strings.yourEmail}</label>
        <input className="input" type="email" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@example.com" autoFocus />
      </div>
      {pinEnabled && (
        <div>
          <label className="label">{strings.pinLabel}</label>
          <input className="input" inputMode="numeric" value={pin} onChange={(e) => setPin(e.target.value)} placeholder="••••" />
        </div>
      )}
      {error && <p className="text-sm text-red-600">{error}</p>}
      <button
        disabled={busy}
        className="w-full bg-black text-white text-xs font-medium uppercase tracking-widest px-5 py-3 hover:bg-neutral-800 disabled:opacity-50"
      >
        {strings.next}
      </button>
    </form>
  );
}
