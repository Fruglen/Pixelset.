"use client";

import { useState } from "react";

export default function JoinForm({ slug, who }: { slug: string; who: string }) {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [consent, setConsent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [done, setDone] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setErr("");
    const res = await fetch(`/api/join/${slug}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name, email, consent }) });
    const d = await res.json().catch(() => ({}));
    setBusy(false);
    if (!res.ok) return setErr(d.error || "Something went wrong. Please try again.");
    setDone(true);
  }

  if (done)
    return (
      <p className="text-sm text-emerald-700 bg-emerald-50 rounded-lg p-4" data-testid="join-done">
        Thank you, you are on the list. You can unsubscribe at any time from any email.
      </p>
    );
  return (
    <form onSubmit={submit} className="space-y-3 text-left">
      <div>
        <label className="label" htmlFor="join-name">
          Your name
        </label>
        <input id="join-name" className="input min-h-[44px]" value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" />
      </div>
      <div>
        <label className="label" htmlFor="join-email">
          Email
        </label>
        <input id="join-email" className="input min-h-[44px]" type="email" required value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" />
      </div>
      <label className="flex items-start gap-3 text-sm text-neutral-700 py-1 cursor-pointer">
        <input type="checkbox" className="mt-0.5 h-5 w-5 accent-neutral-900 shrink-0" checked={consent} onChange={(e) => setConsent(e.target.checked)} />
        <span>Yes, {who} may send me emails with news and offers. I can unsubscribe at any time.</span>
      </label>
      {err && <p className="text-sm text-red-600">{err}</p>}
      <button className="btn-primary w-full min-h-[48px]" disabled={busy || !consent || !email}>
        {busy ? "Joining…" : "Join the list"}
      </button>
    </form>
  );
}
