"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

// Gallery build 2026-12-11: one password screen for the gallery homepage and for shared folders.
export function PasswordGate({ kind, slug, title, who }: { kind: "home" | "folder"; slug: string; title: string; who: string }) {
  const router = useRouter();
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setErr("");
    const res = await fetch("/api/gallery-home/unlock", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ kind, slug, password }) });
    const d = await res.json().catch(() => ({}));
    setBusy(false);
    if (!res.ok) return setErr(d.error || "Please try again.");
    router.refresh();
  }
  return (
    <main className="min-h-screen bg-neutral-50 flex items-center justify-center px-4" data-testid="password-gate">
      <form onSubmit={submit} className="w-full max-w-sm bg-white border border-neutral-200 rounded-2xl p-6 text-center">
        <p className="text-xs uppercase tracking-[0.25em] text-neutral-400 mb-2">{who}</p>
        <h1 className="font-display text-2xl mb-2">{title}</h1>
        <p className="text-sm text-neutral-600 mb-5">Enter the password you were given to see these galleries.</p>
        <input className="input min-h-[48px] text-center" type="password" autoFocus value={password} onChange={(e) => setPassword(e.target.value)} placeholder="Password" aria-label="Password" />
        {err && <p className="text-sm text-red-600 mt-3">{err}</p>}
        <button className="btn-primary w-full min-h-[48px] mt-4" disabled={busy || !password}>
          {busy ? "Checking…" : "Open"}
        </button>
      </form>
    </main>
  );
}
