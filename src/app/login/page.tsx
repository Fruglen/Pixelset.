"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { AuthShell, PasswordToggleIcon, Spinner } from "@/components/marketing/auth-shell";

const APPLE_ERRORS: Record<string, string> = {
  cancelled: "Sign in with Apple was cancelled.",
  off: "Sign in with Apple is not set up yet. Use your email and password.",
  blocked: "This account only allows sign-in from approved IP addresses.",
  failed: "Sign in with Apple did not work this time. Please try again, or use your email and password.",
};

function AppleMark() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <path d="M16.37 1.43c0 1.14-.47 2.22-1.21 3-.8.84-2.1 1.48-3.14 1.4-.13-1.1.42-2.27 1.13-3.01.8-.84 2.17-1.46 3.22-1.39zM20.5 17.4c-.55 1.27-.81 1.83-1.52 2.95-.99 1.56-2.38 3.5-4.1 3.52-1.53.01-1.93-1-4.01-.99-2.08.01-2.51 1.01-4.05.99-1.72-.02-3.04-1.77-4.03-3.33C.02 16.2-.27 11.1 1.45 8.4c1.22-1.92 3.15-3.04 4.96-3.04 1.85 0 3 1.01 4.53 1.01 1.48 0 2.38-1.01 4.52-1.01 1.61 0 3.32.88 4.54 2.4-3.99 2.19-3.34 7.89.5 9.64z" />
    </svg>
  );
}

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
  // Plans build (P13, P15): the code step of two-step sign-in, and Sign in with Apple when it is set up.
  const [step, setStep] = useState<"password" | "code">("password");
  const [code, setCode] = useState("");
  const [apple, setApple] = useState(false);
  const [notice, setNotice] = useState("");

  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    if (q.get("step") === "code") setStep("code");
    const problem = q.get("apple");
    if (problem) setError(APPLE_ERRORS[problem] ?? APPLE_ERRORS.failed);
    fetch("/api/auth/providers")
      .then((r) => r.json())
      .then((d) => setApple(!!d.apple))
      .catch(() => undefined);
  }, []);

  function goIn() {
    // Phase 5B: return to a deep link (e.g. the phone upload screen) after sign in.
    const next = new URLSearchParams(window.location.search).get("next") || "";
    router.push(/^\/(?!\/)/.test(next) ? next : "/dashboard");
    router.refresh();
  }

  async function submitCode(e: React.FormEvent) {
    e.preventDefault();
    if (!code.trim()) return setError("Enter the 6-digit code from your authenticator app.");
    setBusy(true);
    setError("");
    try {
      const res = await fetch("/api/auth/two-factor", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ code }) });
      const data = await res.json().catch(() => ({}));
      if (res.ok) {
        if (data.usedRecovery) setNotice(`Recovery code accepted. You have ${data.recoveryLeft} left.`);
        return goIn();
      }
      if (data.restart) {
        setStep("password");
        setCode("");
      }
      setError(data.error || "That code is not right.");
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
      if (res.ok && data.twoFactor) {
        setStep("code");
        setBusy(false);
        return;
      }
      if (res.ok) {
        goIn();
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
      <h1 className="mk-h2">Welcome back</h1>
      <p className="mt-3 mk-muted">Sign in to your photographer account.</p>

      {step === "code" ? (
        <form onSubmit={submitCode} noValidate className="mt-9 space-y-5" aria-describedby={error ? "login-error" : undefined} data-testid="two-step-form">
          <div className="mk-field">
            <label htmlFor="code">Code from your authenticator app</label>
            <input
              id="code"
              className="mk-input"
              inputMode="text"
              autoComplete="one-time-code"
              autoCapitalize="none"
              spellCheck={false}
              autoFocus
              value={code}
              onChange={(e) => setCode(e.target.value)}
              placeholder="123456"
            />
            <p className="mk-hint">Lost your phone? Enter one of your recovery codes instead.</p>
          </div>
          <div aria-live="polite">
            {error && (
              <p id="login-error" role="alert" className="rounded-xl border border-[#e7c3bb] bg-[#fbefec] px-4 py-3 text-[0.9rem] text-[var(--mk-danger)]">
                {error}
              </p>
            )}
            {notice && <p className="mk-hint">{notice}</p>}
          </div>
          <button type="submit" className="mk-btn mk-btn-dark w-full !min-h-[50px]" disabled={busy} aria-busy={busy}>
            {busy ? (
              <>
                <Spinner /> Checking…
              </>
            ) : (
              "Finish signing in"
            )}
          </button>
          <button
            type="button"
            className="mk-link mk-focus text-[0.9rem] min-h-[44px]"
            onClick={() => {
              setStep("password");
              setCode("");
              setError("");
            }}
          >
            Use a different account
          </button>
        </form>
      ) : (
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
        {apple && (
          <a href="/api/auth/apple/start" className="mk-focus flex items-center justify-center gap-2 w-full min-h-[50px] rounded-xl bg-black text-white text-[1rem] font-medium" data-testid="apple-sign-in">
            <AppleMark /> Sign in with Apple
          </a>
        )}
      </form>
      )}

      <p className="mt-8 text-[0.95rem] text-[var(--mk-ink-2)]">
        New to Pixora?{" "}
        <Link href="/signup" className="mk-link font-bold">
          Create a free account
        </Link>
      </p>
    </AuthShell>
  );
}

