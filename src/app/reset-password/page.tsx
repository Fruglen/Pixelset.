"use client";

import { Suspense, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { PIXORA_WORDMARK } from "@/lib/brand-assets";

function ResetForm() {
  const token = useSearchParams().get("token") || "";
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    if (password.length < 8) {
      setError("Password must be at least 8 characters");
      return;
    }
    if (password !== confirm) {
      setError("The two passwords do not match");
      return;
    }
    setBusy(true);
    const res = await fetch("/api/auth/reset-password", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ token, password }),
    });
    setBusy(false);
    if (res.ok) {
      setDone(true);
    } else {
      const data = await res.json().catch(() => ({}));
      setError(data.error || "This reset link is invalid or has expired. Request a new one.");
    }
  }

  return (
    <main className="min-h-screen flex items-center justify-center bg-paper px-4">
      <div className="w-full max-w-sm">
        <h1 className="mb-1 flex justify-center">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={PIXORA_WORDMARK} alt="Pixora" className="h-12 w-auto" />
        </h1>
        <p className="text-center text-sm text-neutral-500 mb-8">Choose a new password</p>
        {done ? (
          <div className="card p-6 space-y-4">
            <p className="text-sm text-neutral-700">
              Your password has been updated, and every signed-in device has been signed out.
            </p>
            <Link href="/login" className="btn-primary w-full block text-center">
              Sign in with your new password
            </Link>
          </div>
        ) : !token ? (
          <div className="card p-6 space-y-4">
            <p className="text-sm text-red-600">This reset link is missing its code.</p>
            <Link href="/forgot-password" className="btn-primary w-full block text-center">
              Request a new reset link
            </Link>
          </div>
        ) : (
          <form onSubmit={submit} className="card p-6 space-y-4">
            <div>
              <label className="label">New password</label>
              <input
                className="input"
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
                required
              />
            </div>
            <div>
              <label className="label">Confirm new password</label>
              <input
                className="input"
                type="password"
                value={confirm}
                onChange={(e) => setConfirm(e.target.value)}
                placeholder="••••••••"
                required
              />
            </div>
            {error && (
              <p className="text-sm text-red-600">
                {error}{" "}
                <Link href="/forgot-password" className="underline">
                  Request a new link
                </Link>
              </p>
            )}
            <button className="btn-primary w-full" disabled={busy}>
              {busy ? "Updating…" : "Update password"}
            </button>
          </form>
        )}
      </div>
    </main>
  );
}

export default function ResetPasswordPage() {
  return (
    <Suspense>
      <ResetForm />
    </Suspense>
  );
}
