"use client";

import { useState } from "react";
import Link from "next/link";
import { PIXORA_WORDMARK } from "@/lib/brand-assets";

export default function ForgotPasswordPage() {
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    await fetch("/api/auth/forgot-password", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email }),
    }).catch(() => undefined);
    setBusy(false);
    setSent(true);
  }

  return (
    <main className="min-h-screen flex items-center justify-center bg-paper px-4">
      <div className="w-full max-w-sm">
        <h1 className="mb-1 flex justify-center">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={PIXORA_WORDMARK} alt="Pixora" className="h-12 w-auto" />
        </h1>
        <p className="text-center text-sm text-neutral-500 mb-8">Reset your password</p>
        {sent ? (
          <div className="card p-6 space-y-4">
            <p className="text-sm text-neutral-700">
              If an account exists for {email}, a password reset link is on its way. The link works for one hour.
            </p>
            <p className="text-sm text-neutral-500">Check your inbox, then follow the link to choose a new password.</p>
            <Link href="/login" className="btn-primary w-full block text-center">
              Back to sign in
            </Link>
          </div>
        ) : (
          <form onSubmit={submit} className="card p-6 space-y-4">
            <p className="text-sm text-neutral-600">
              Enter the email you sign in with and we will send you a link to choose a new password.
            </p>
            <div>
              <label className="label">Email</label>
              <input
                className="input"
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@example.com"
                required
              />
            </div>
            <button className="btn-primary w-full" disabled={busy}>
              {busy ? "Sending…" : "Send reset link"}
            </button>
          </form>
        )}
        <p className="text-sm text-center mt-4 text-neutral-600">
          Remembered it?{" "}
          <Link href="/login" className="underline">
            Sign in
          </Link>
        </p>
      </div>
    </main>
  );
}
