"use client";

import { useEffect, useState } from "react";

// P21 account build 2026-12-11: Settings > Account > Delete my account.
// Offers the full export first, then asks for the password (and the two-step
// code when that is on) and the word DELETE before removing everything.

type Info = {
  allowed: boolean;
  reason?: string;
  blocker?: string;
  twoStep?: boolean;
  counts?: { galleries: number; photos: number; clients: number };
};

export function DeleteAccount() {
  const [info, setInfo] = useState<Info | null>(null);
  const [open, setOpen] = useState(false);
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [confirm, setConfirm] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    fetch("/api/account/delete")
      .then((r) => (r.ok ? r.json() : null))
      .then(setInfo)
      .catch(() => undefined);
  }, []);

  async function remove() {
    setBusy(true);
    setError("");
    const res = await fetch("/api/account/delete", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ password, code, confirm }),
    });
    const data = await res.json().catch(() => ({}));
    if (res.ok) {
      window.location.href = "/?deleted=1";
      return;
    }
    setBusy(false);
    setError(data.error || "Could not delete the account.");
  }

  if (!info) return null;
  const c = info.counts;

  return (
    <div className="card p-5 mt-6 border-red-200">
      <h2 className="font-medium">Delete my account</h2>
      {!info.allowed ? (
        <p className="text-sm text-neutral-500 mt-1">{info.reason}</p>
      ) : (
        <>
          <p className="text-sm text-neutral-600 mt-1">
            Removes your account for good
            {c ? `: ${c.galleries} galleries with ${c.photos} photos and videos, ${c.clients} clients` : ""}, your website,
            documents, store and settings. Gallery links you shared stop working. This can't be undone.
          </p>
          <p className="text-sm text-neutral-600 mt-2">
            Want a copy first?{" "}
            <a className="underline" href="/api/export/account">
              Download your data
            </a>{" "}
            or{" "}
            <a className="underline" href="/api/export/account?files=1">
              everything with your original files
            </a>
            .
          </p>
          {info.blocker && <p className="text-sm text-amber-700 mt-3">{info.blocker}</p>}
          {!open ? (
            <button
              className="btn-secondary min-h-[44px] mt-4 text-red-600"
              disabled={!!info.blocker}
              onClick={() => setOpen(true)}
            >
              Delete my account
            </button>
          ) : (
            <div className="mt-4 space-y-3 max-w-sm">
              <label className="block">
                <span className="text-sm text-neutral-700">Your password</span>
                <input className="input mt-1 w-full" type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} />
              </label>
              {info.twoStep && (
                <label className="block">
                  <span className="text-sm text-neutral-700">Code from your authenticator app</span>
                  <input className="input mt-1 w-full" inputMode="numeric" autoComplete="one-time-code" value={code} onChange={(e) => setCode(e.target.value)} />
                </label>
              )}
              <label className="block">
                <span className="text-sm text-neutral-700">Type DELETE to confirm</span>
                <input className="input mt-1 w-full" autoCapitalize="characters" value={confirm} onChange={(e) => setConfirm(e.target.value)} />
              </label>
              <div className="flex gap-2 flex-wrap">
                <button
                  className="btn-primary min-h-[44px] !bg-red-600 !border-red-600"
                  disabled={busy || confirm.trim() !== "DELETE" || !password}
                  onClick={remove}
                >
                  {busy ? "Deleting…" : "Delete everything"}
                </button>
                <button className="btn-secondary min-h-[44px]" onClick={() => setOpen(false)}>
                  Keep my account
                </button>
              </div>
            </div>
          )}
          {error && (
            <p className="text-sm text-red-600 mt-3" role="alert">
              {error}
            </p>
          )}
        </>
      )}
    </div>
  );
}
