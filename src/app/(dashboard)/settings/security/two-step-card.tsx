"use client";

import { useEffect, useState } from "react";
import QRCode from "qrcode";

// P13 account build 2026-12-11: two-step sign-in with an authenticator app.
// Each login (the owner and every team member) sets it up for itself.

type Status = { on: boolean; since: string | null; recoveryLeft: number };

async function post(body: Record<string, unknown>) {
  const res = await fetch("/api/account/two-step", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  return { ok: res.ok, data };
}

function CodesBox({ codes, onDone }: { codes: string[]; onDone: () => void }) {
  const [copied, setCopied] = useState(false);
  const text = codes.join("\n");
  return (
    <div className="mt-4 rounded-lg border border-neutral-900 p-4">
      <p className="font-medium">Save these recovery codes now</p>
      <p className="text-sm text-neutral-600 mt-1">
        If you lose your phone, each code signs you in once. This is the only time Pixora shows them.
      </p>
      <ol className="mt-3 grid grid-cols-2 gap-x-6 gap-y-1 font-mono text-[15px]">
        {codes.map((c) => (
          <li key={c}>{c}</li>
        ))}
      </ol>
      <div className="mt-4 flex flex-wrap gap-2">
        <button
          type="button"
          className="btn-secondary min-h-[44px]"
          onClick={async () => {
            await navigator.clipboard?.writeText(text).catch(() => undefined);
            setCopied(true);
          }}
        >
          {copied ? "Copied" : "Copy codes"}
        </button>
        <a
          className="btn-secondary min-h-[44px] inline-flex items-center"
          href={`data:text/plain;charset=utf-8,${encodeURIComponent(`Pixora recovery codes\n\n${text}\n`)}`}
          download="pixora-recovery-codes.txt"
        >
          Download as a file
        </a>
        <button type="button" className="btn-primary min-h-[44px]" onClick={onDone}>
          I saved them
        </button>
      </div>
    </div>
  );
}

export function TwoStepCard() {
  const [status, setStatus] = useState<Status | null>(null);
  const [setup, setSetup] = useState<{ secret: string; otpauth: string; qr: string } | null>(null);
  const [mode, setMode] = useState<"" | "disable" | "recovery">("");
  const [code, setCode] = useState("");
  const [password, setPassword] = useState("");
  const [codes, setCodes] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function load() {
    const res = await fetch("/api/account/two-step");
    if (res.ok) setStatus(await res.json());
  }
  useEffect(() => {
    void load();
  }, []);

  async function start() {
    setBusy(true);
    setError("");
    const { ok, data } = await post({ action: "start" });
    setBusy(false);
    if (!ok) return setError(data.error || "Could not start.");
    const qr = await QRCode.toDataURL(data.otpauth, { width: 440, margin: 1, errorCorrectionLevel: "M" }).catch(() => "");
    setSetup({ secret: data.secret, otpauth: data.otpauth, qr });
    setCode("");
  }

  async function run(action: "enable" | "disable" | "recovery") {
    setBusy(true);
    setError("");
    const { ok, data } = await post({ action, code, password });
    setBusy(false);
    if (!ok) return setError(data.error || "That didn't work.");
    setCode("");
    setPassword("");
    setSetup(null);
    setMode("");
    if (Array.isArray(data.recoveryCodes)) setCodes(data.recoveryCodes);
    await load();
  }

  const codeInput = (label: string) => (
    <label className="block">
      <span className="text-sm text-neutral-700">{label}</span>
      <input
        className="input mt-1 w-44 text-lg tracking-[0.25em]"
        inputMode={mode === "disable" ? "text" : "numeric"}
        autoComplete="one-time-code"
        value={code}
        maxLength={12}
        onChange={(e) => setCode(e.target.value)}
        placeholder="123456"
      />
    </label>
  );

  return (
    <div className="card p-5">
      <div className="flex items-start gap-3 flex-wrap">
        <div className="min-w-0 flex-1">
          <h2 className="font-medium">Two-step sign-in</h2>
          <p className="text-sm text-neutral-500 mt-1">
            After your password, Pixora asks for a code from an authenticator app on your phone, such as Google
            Authenticator, 1Password or Authy. Someone who learns your password still can't get in.
          </p>
        </div>
        {status && (
          <span
            className={`text-xs rounded-full px-2.5 py-1 border ${status.on ? "bg-neutral-900 text-white border-neutral-900" : "border-neutral-300 text-neutral-600"}`}
          >
            {status.on ? "On" : "Off"}
          </span>
        )}
      </div>

      {codes.length > 0 && <CodesBox codes={codes} onDone={() => setCodes([])} />}

      {status && !status.on && !setup && codes.length === 0 && (
        <button className="btn-primary min-h-[44px] mt-4" disabled={busy} onClick={start}>
          Turn on two-step sign-in
        </button>
      )}

      {setup && (
        <div className="mt-4 grid gap-4 sm:grid-cols-[220px_1fr] items-start">
          {setup.qr ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={setup.qr} alt="QR code to scan with your authenticator app" className="w-[220px] h-[220px] border border-neutral-200 rounded" />
          ) : null}
          <div className="space-y-3 min-w-0">
            <p className="text-sm">
              <span className="font-medium">1.</span> Scan the code with your authenticator app. On this phone? Tap{" "}
              <a className="underline" href={setup.otpauth}>
                open in my app
              </a>
              , or type this key: <span className="font-mono break-all">{setup.secret.replace(/(.{4})/g, "$1 ").trim()}</span>
            </p>
            <p className="text-sm">
              <span className="font-medium">2.</span> Type the 6 digit code the app shows.
            </p>
            {codeInput("Code from the app")}
            <div className="flex gap-2 flex-wrap">
              <button className="btn-primary min-h-[44px]" disabled={busy || code.replace(/\D/g, "").length !== 6} onClick={() => run("enable")}>
                Turn on
              </button>
              <button className="btn-secondary min-h-[44px]" disabled={busy} onClick={() => setSetup(null)}>
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}

      {status?.on && codes.length === 0 && (
        <div className="mt-4 space-y-3">
          <p className="text-sm text-neutral-600">
            On since {status.since ? new Date(status.since).toLocaleDateString() : "today"}. {status.recoveryLeft} of 10 recovery codes left
            {status.recoveryLeft <= 3 ? ", so make a new set soon." : "."}
          </p>
          {mode === "" && (
            <div className="flex gap-2 flex-wrap">
              <button className="btn-secondary min-h-[44px]" onClick={() => setMode("recovery")}>
                New recovery codes
              </button>
              <button className="btn-secondary min-h-[44px] text-red-600" onClick={() => setMode("disable")}>
                Turn off
              </button>
            </div>
          )}
          {mode === "recovery" && (
            <div className="space-y-3">
              <p className="text-sm">Your old recovery codes stop working once you make new ones.</p>
              {codeInput("Code from the app")}
              <div className="flex gap-2 flex-wrap">
                <button className="btn-primary min-h-[44px]" disabled={busy} onClick={() => run("recovery")}>
                  Make new codes
                </button>
                <button className="btn-secondary min-h-[44px]" onClick={() => setMode("")}>
                  Cancel
                </button>
              </div>
            </div>
          )}
          {mode === "disable" && (
            <div className="space-y-3">
              <label className="block">
                <span className="text-sm text-neutral-700">Your password</span>
                <input className="input mt-1 w-full max-w-xs" type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} />
              </label>
              {codeInput("Code from the app, or a recovery code")}
              <div className="flex gap-2 flex-wrap">
                <button className="btn-primary min-h-[44px] !bg-red-600 !border-red-600" disabled={busy} onClick={() => run("disable")}>
                  Turn off two-step sign-in
                </button>
                <button className="btn-secondary min-h-[44px]" onClick={() => setMode("")}>
                  Cancel
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {error && <p className="text-sm text-red-600 mt-3" role="alert">{error}</p>}
    </div>
  );
}
