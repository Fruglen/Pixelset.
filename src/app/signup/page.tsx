"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { AuthShell, PasswordToggleIcon, Spinner } from "@/components/marketing/auth-shell";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
type Field = "name" | "email" | "password";

export default function SignupPage() {
  const router = useRouter();
  const [name, setName] = useState("");
  const [businessName, setBusinessName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPw, setShowPw] = useState(false);
  const [touched, setTouched] = useState<Partial<Record<Field, boolean>>>({});
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const errors: Record<Field, string> = {
    name: name.trim() ? "" : "Enter your name.",
    email: !email.trim() ? "Enter your email address." : EMAIL_RE.test(email.trim()) ? "" : "That email address doesn't look right.",
    password: password.length >= 8 ? "" : password ? "Use at least 8 characters." : "Choose a password.",
  };
  const show = (f: Field) => !!touched[f] && !!errors[f];
  const blur = (f: Field) => () => setTouched((t) => ({ ...t, [f]: true }));

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setTouched({ name: true, email: true, password: true });
    if (errors.name || errors.email || errors.password) {
      const first = (["name", "email", "password"] as Field[]).find((f) => errors[f]);
      if (first) document.getElementById(first)?.focus();
      return;
    }
    setBusy(true);
    setError("");
    try {
      const res = await fetch("/api/auth/signup", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name, businessName, email, password }),
      });
      if (res.ok) {
        router.push("/welcome"); // Phase 5B: guided first gallery walkthrough
        router.refresh();
        return;
      }
      const data = await res.json().catch(() => ({}));
      setError(data.error || "We couldn't create your account. Please try again.");
    } catch {
      setError("We couldn't reach Pixora. Check your connection and try again.");
    }
    setBusy(false);
  }

  const strength = password.length === 0 ? 0 : password.length < 8 ? 1 : password.length < 12 || !/[^a-zA-Z]/.test(password) ? 2 : 3;

  return (
    <AuthShell
      image="/marketing/pt-family-trad.jpg"
      imageAlt="Couple in traditional attire posing together"
      quote={{ line: "Your first gallery, live in minutes.", caption: "Free plan with unlimited galleries. No card needed." }}
    >
      <h1 className="mk-h2">Create your account</h1>
      <p className="mt-3 mk-muted">Start free. Upgrade only when you need more.</p>

      <form onSubmit={submit} noValidate className="mt-9 space-y-5">
        <div className="grid gap-5 sm:grid-cols-2">
          <div className="mk-field">
            <label htmlFor="name">Your name</label>
            <input
              id="name"
              className="mk-input"
              autoComplete="name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              onBlur={blur("name")}
              aria-invalid={show("name")}
              aria-describedby={show("name") ? "name-err" : undefined}
            />
            {show("name") && (
              <p id="name-err" className="mk-error-text">
                {errors.name}
              </p>
            )}
          </div>
          <div className="mk-field">
            <label htmlFor="business">
              Business name <span className="font-normal mk-muted">(optional)</span>
            </label>
            <input
              id="business"
              className="mk-input"
              autoComplete="organization"
              value={businessName}
              onChange={(e) => setBusinessName(e.target.value)}
              placeholder="Light & Shadow Studio"
            />
          </div>
        </div>

        <div className="mk-field">
          <label htmlFor="email">Email</label>
          <input
            id="email"
            className="mk-input"
            type="email"
            inputMode="email"
            autoComplete="email"
            autoCapitalize="none"
            spellCheck={false}
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            onBlur={blur("email")}
            aria-invalid={show("email")}
            aria-describedby={show("email") ? "email-err" : undefined}
            placeholder="you@studio.com"
          />
          {show("email") && (
            <p id="email-err" className="mk-error-text">
              {errors.email}
            </p>
          )}
        </div>

        <div className="mk-field">
          <label htmlFor="password">Password</label>
          <div className="relative">
            <input
              id="password"
              className="mk-input !pr-12"
              type={showPw ? "text" : "password"}
              autoComplete="new-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              onBlur={blur("password")}
              aria-invalid={show("password")}
              aria-describedby={show("password") ? "password-err" : "password-hint"}
            />
            <button
              type="button"
              onClick={() => setShowPw((v) => !v)}
              className="mk-focus absolute right-1.5 top-1/2 -translate-y-1/2 h-10 w-10 grid place-items-center rounded-lg text-[var(--mk-muted)] hover:text-[var(--mk-ink)]"
              aria-label={showPw ? "Hide password" : "Show password"}
              aria-pressed={showPw}
            >
              <PasswordToggleIcon shown={showPw} />
            </button>
          </div>
          <div className="mt-2 flex gap-1.5" aria-hidden="true">
            {[1, 2, 3].map((n) => (
              <span
                key={n}
                className="h-1 flex-1 rounded-full transition-colors"
                style={{ background: strength >= n ? (strength === 1 ? "var(--mk-danger)" : strength === 2 ? "var(--mk-accent)" : "var(--mk-ok)") : "var(--mk-line)" }}
              />
            ))}
          </div>
          {show("password") ? (
            <p id="password-err" className="mk-error-text">
              {errors.password}
            </p>
          ) : (
            <p id="password-hint" className="mk-hint">
              At least 8 characters. Longer is stronger.
            </p>
          )}
        </div>

        <div aria-live="polite">
          {error && (
            <p role="alert" className="rounded-xl border border-[#e7c3bb] bg-[#fbefec] px-4 py-3 text-[0.9rem] text-[var(--mk-danger)]">
              {error}
              {/already exists/i.test(error) && (
                <>
                  {" "}
                  <Link href="/login" className="mk-link font-bold">
                    Sign in instead
                  </Link>
                </>
              )}
            </p>
          )}
        </div>

        <button type="submit" className="mk-btn mk-btn-dark w-full !min-h-[50px]" disabled={busy} aria-busy={busy}>
          {busy ? (
            <>
              <Spinner /> Creating your account…
            </>
          ) : (
            "Create free account"
          )}
        </button>
      </form>

      <p className="mt-8 text-[0.95rem] text-[var(--mk-ink-2)]">
        Already have an account?{" "}
        <Link href="/login" className="mk-link font-bold">
          Sign in
        </Link>
      </p>
    </AuthShell>
  );
}
