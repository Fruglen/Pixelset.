"use client";

import { useState } from "react";

export function DeleteAccountCard({
  isOwner,
  email,
  needsCode,
  counts,
  paidPlan,
}: {
  isOwner: boolean;
  email: string;
  needsCode: boolean;
  counts: { galleries: number; photos: number; clients: number };
  paidPlan: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [confirm, setConfirm] = useState("");
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    const res = await fetch("/api/account", { method: "DELETE", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ confirm, password, code }) });
    const data = await res.json().catch(() => ({}));
    setBusy(false);
    if (!res.ok) return setError(data.error || "The account could not be deleted. Nothing was changed.");
    setDone(true);
    setTimeout(() => (window.location.href = "/"), 2500);
  }

  if (done) {
    return (
      <div className="card p-5" role="status">
        <h2 className="font-medium">Your account has been deleted</h2>
        <p className="text-sm text-neutral-600 mt-1">Everything is gone and you have been signed out. A confirmation email is on its way.</p>
      </div>
    );
  }
  return (
    <div className="card p-5 border-red-200" data-testid="delete-account">
      <h2 className="font-medium text-red-700">Delete my account</h2>
      <p className="text-sm text-neutral-600 mt-1">
        This removes your account and everything in it, straight away and for good: {counts.galleries} {counts.galleries === 1 ? "gallery" : "galleries"} with{" "}
        {counts.photos.toLocaleString()} {counts.photos === 1 ? "file" : "files"}, your website, {counts.clients} {counts.clients === 1 ? "client" : "clients"}, bookings,
        invoices, store and team logins. Gallery links you have shared stop working.
        {paidPlan ? " Your paid plan is cancelled first, so you are not charged again." : ""} It cannot be undone, so download your data first.
      </p>
      {!isOwner ? (
        <p className="text-sm text-neutral-700 mt-3">Only the account owner can delete the account.</p>
      ) : !open ? (
        <button className="btn-secondary mt-3 min-h-[44px] !text-red-700 !border-red-300" onClick={() => setOpen(true)}>
          Delete my account…
        </button>
      ) : (
        <form onSubmit={submit} className="mt-4 space-y-3 max-w-sm">
          <label className="block">
            <span className="label">Type your account email ({email}) to confirm</span>
            <input className="input mt-1 min-h-[44px]" type="email" autoComplete="off" autoCapitalize="none" value={confirm} onChange={(e) => setConfirm(e.target.value)} required />
          </label>
          <label className="block">
            <span className="label">Your password</span>
            <input className="input mt-1 min-h-[44px]" type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required />
          </label>
          {needsCode && (
            <label className="block">
              <span className="label">Code from your authenticator app</span>
              <input className="input mt-1 min-h-[44px]" autoComplete="one-time-code" value={code} onChange={(e) => setCode(e.target.value)} required />
            </label>
          )}
          {error && (
            <p className="text-sm text-red-600" role="alert">
              {error}
            </p>
          )}
          <div className="flex gap-2 flex-wrap">
            <button className="min-h-[44px] px-4 rounded-lg bg-red-700 text-white font-medium disabled:opacity-60" disabled={busy}>
              {busy ? "Deleting…" : "Delete everything for good"}
            </button>
            <button type="button" className="btn-secondary min-h-[44px]" onClick={() => setOpen(false)}>
              Keep my account
            </button>
          </div>
        </form>
      )}
    </div>
  );
}
