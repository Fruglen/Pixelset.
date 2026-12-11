"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { AuthShell, PasswordToggleIcon, Spinner } from "@/components/marketing/auth-shell";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export default function LoginPage() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPw, setShowPw] = useState(false);
  const [touched, setTouched] = useState<{ email?: boolean; password?: boolean }>({});
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [capsLock, setCapsLock] = useState(false);
  // P13: second step when two-step sign-in is on.
  const [ticket, setTicket] = useState("");
  const [code, setCode] = useState("");
  const [useRecovery, setUseRecovery] = useState(false);

  function goToDashboard() {
    // Phase 5B: return to a deep link (e.g. the phone upload screen) after sign in.
    const next = new URLSearchParams(window.location.search).get("next") || "";
    router.push(/^\/(?!\/)/.test(next) ? next : "/dashboard");
    router.refresh();
  }

  async function submitCode(e: React.FormEvent) {
    e.preventDefault();
    if (!code.trim()) {
      setError(useRecovery ? "Enter one of your recovery codes." : "Enter the 6 digit code from your app.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      const res = await fetch("/api/auth/login/two-step", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ticket, code }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok) {
        goToDashboard();
        return;
      }
      if (data.restart) {
        setTicket("");
        setCode("");
      }
      setError(data.error || "That code didn't work.");
    } catch {
      setError("We couldn't reach Pixora. Check your connection and try again.");
    }
    setBusy(false);
  }

  const emailError = !email.trim() ? "Enter your email address." : !EMAIL_RE.test(email.trim()) ? "That email address doesn't look right." : "";
  const passwordError = !password ? "Enter your password." : "";

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setTouched({ email: true, password: true });
    if (emailError || passwordError) return;
    setBusy(true);
    setError("");
    try {
      const res = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, password }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.twoStep && typeof data.ticket === "string") {
        setTicket(data.ticket);
        setCode("");
        setUseRecovery(false);
        setBusy(false);
        return;
      }
      if (res.ok) {
        goToDashboard();
        return; // keep the button busy while the dashboard loads
      }
      setError(data.error || "Invalid email or password.");
    } catch {
      setError("We couldn't reach Pixora. Check your connection and try again.");
    }
    setBusy(false);
  }

  const showEmailErr = touched.email && !!emailError;
  const showPwErr = touched.password && !!passwordError;

  return (
    <AuthShell
      image="/marketing/wd-staircase.jpg"
      imageAlt="Bride and groom on a grand staircase"
      quote={{ line: "Your clients are waiting for their gallery.", caption: "Sample photography by Future MK Photos" }}
    >
      {ticket ? (
        <>
          <h1 className="mk-h2">One more step</h1>
          <p className="mt-3 mk-muted">
            {useRecovery
              ? "Type one of the recovery codes you saved when you turned on two-step sign-in. Each code works once."
              : "Open your authenticator app and type the 6 digit code it shows for Pixora."}
          </p>
          <form onSubmit={submitCode} noValidate className="mt-9 space-y-5">
            <div className="mk-field">
              <label htmlFor="code">{useRecovery ? "Recovery code" : "Code"}</label>
              <input
                id="code"
                className="mk-input text-[1.25rem] tracking-[0.3em]"
                type="text"
                inputMode={useRecovery ? "text" : "numeric"}
                autoComplete="one-time-code"
                autoCapitalize="none"
                spellCheck={false}
                autoFocus
                maxLength={useRecovery ? 12 : 7}
                value={code}
                onChange={(e) => setCode(useRecovery ? e.target.value : e.target.value.replace(/[^0-9]/g, ""))}
                placeholder={useRecovery ? "abcde-23456" : "123456"}
              />
            </div>
            <div aria-live="polite">
              {error && (
                <p role="alert" className="rounded-xl border border-[#e7c3bb] bg-[#fbefec] px-4 py-3 text-[0.9rem] text-[var(--mk-danger)]">
                  {error}
                </p>
              )}
            </div>
            <button type="submit" className="mk-btn mk-btn-dark w-full !min-h-[50px]" disabled={busy} aria-busy={busy}>
              {busy ? (
                <>
                  <Spinner /> Checking…
                </>
              ) : (
                "Sign in"
              )}
            </button>
          </form>
          <div className="mt-6 flex flex-col gap-1 text-[0.95rem]">
            <button
              type="button"
              className="mk-link mk-focus text-left min-h-[44px]"
              onClick={() => {
                setUseRecovery((v) => !v);
                setCode("");
                setError("");
              }}
            >
              {useRecovery ? "Use a code from my app instead" : "I can't use my app, use a recovery code"}
            </button>
            <button
              type="button"
              className="mk-link mk-focus text-left min-h-[44px] text-[var(--mk-ink-2)]"
              onClick={() => {
                setTicket("");
                setCode("");
                setError("");
              }}
            >
              Back to email and password
            </button>
          </div>
        </>
      ) : (
      <>
      <h1 className="mk-h2">Welcome back</h1>
      <p className="mt-3 mk-muted">Sign in to your photographer account.</p>

      <form onSubmit={submit} noValidate className="mt-9 space-y-5" aria-describedby={error ? "login-error" : undefined}>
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
            onBlur={() => setTouched((t) => ({ ...t, email: true }))}
            aria-invalid={showEmailErr}
            aria-describedby={showEmailErr ? "email-err" : undefined}
            placeholder="you@studio.com"
          />
          {showEmailErr && (
            <p id="email-err" className="mk-error-text">
              {emailError}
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
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              onBlur={() => setTouched((t) => ({ ...t, password: true }))}
              onKeyUp={(e) => setCapsLock(e.getModifierState?.("CapsLock") ?? false)}
              aria-invalid={showPwErr}
              aria-describedby={[showPwErr ? "password-err" : "", capsLock ? "caps-hint" : ""].filter(Boolean).join(" ") || undefined}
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
          {showPwErr && (
            <p id="password-err" className="mk-error-text">
              {passwordError}
            </p>
          )}
          {capsLock && (
            <p id="caps-hint" className="mk-hint">
              Caps Lock is on.
            </p>
          )}
          <p className="mt-2 text-right text-[0.85rem]">
            <Link href="/forgot-password" className="mk-link mk-focus text-[var(--mk-ink-2)]">
              Forgot password?
            </Link>
          </p>
        </div>

        <div aria-live="polite">
          {error && (
            <p id="login-error" role="alert" className="rounded-xl border border-[#e7c3bb] bg-[#fbefec] px-4 py-3 text-[0.9rem] text-[var(--mk-danger)]">
              {error}
            </p>
          )}
        </div>

        <button type="submit" className="mk-btn mk-btn-dark w-full !min-h-[50px]" disabled={busy} aria-busy={busy}>
          {busy ? (
            <>
              <Spinner /> Signing in…
            </>
          ) : (
            "Sign in"
          )}
        </button>
      </form>

      <p className="mt-8 text-[0.95rem] text-[var(--mk-ink-2)]">
        New to Pixora?{" "}
        <Link href="/signup" className="mk-link font-bold">
          Create a free account
        </Link>
      </p>
      </>
      )}
    </AuthShell>
  );
}

