"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

// Night build (Pricing lane): security settings client pieces: the Volume
// plan picker, the IP allowlist editor and the session list. The research
// puts IP whitelisting, unlimited login sessions and no bandwidth
// restrictions on the Volume plans; Pixora never meters sessions or
// bandwidth, so the allowlist is the working feature.

const money = (c: number) => `$${(c / 100).toFixed(0)}`;

export function VolumeCard({
  initial,
  options,
}: {
  initial: string;
  options: { id: string; label: string; monthlyCents: number }[];
}) {
  const router = useRouter();
  const [value, setValue] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const chosen = options.find((o) => o.id === value);

  async function save() {
    setBusy(true);
    const res = await fetch("/api/account/billing", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "volume", value }),
    });
    setBusy(false);
    if (res.ok) {
      setMsg("Volume plan updated.");
      router.refresh();
    } else {
      setMsg("Could not update the volume plan.");
    }
  }

  return (
    <div className="card p-5">
      <h2 className="font-medium">Studio Manager Volume plan</h2>
      <p className="text-sm text-neutral-500 mt-1">
        Volume plans add IP whitelisting for sign-ins. Login sessions are unlimited and bandwidth
        is never metered on any Pixora account.
      </p>
      <div className="flex items-center gap-2 mt-3 flex-wrap">
        <select className="input w-56" value={value} onChange={(e) => setValue(e.target.value)}>
          {options.map((o) => (
            <option key={o.id} value={o.id}>
              {o.label}
              {o.monthlyCents ? `, ${money(o.monthlyCents)}/mo billed annually` : ""}
            </option>
          ))}
        </select>
        <button className="btn-primary" disabled={busy || value === initial} onClick={save}>
          Save volume plan
        </button>
        {chosen && chosen.monthlyCents > 0 && (
          <span className="text-sm text-neutral-500">{money(chosen.monthlyCents * 12)} a year</span>
        )}
      </div>
      {msg && <p className="text-sm text-emerald-600 mt-2">{msg}</p>}
    </div>
  );
}

export function IpAllowlistCard({
  initialEntries,
  enforced,
  currentIp,
}: {
  initialEntries: string[];
  enforced: boolean;
  currentIp: string;
}) {
  const router = useRouter();
  const [entries, setEntries] = useState<string[]>(initialEntries);
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const [error, setError] = useState("");

  async function save(next: string[]) {
    setBusy(true);
    setError("");
    setMsg("");
    const res = await fetch("/api/account/ip-allowlist", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ entries: next }),
    });
    const json = await res.json().catch(() => ({}));
    setBusy(false);
    if (res.ok) {
      setEntries(json.entries as string[]);
      setMsg("Allowlist saved.");
      router.refresh();
    } else {
      setError(json.error || "Could not save the allowlist.");
    }
  }

  return (
    <div className="card p-5">
      <h2 className="font-medium">Sign-in IP allowlist</h2>
      <p className="text-sm text-neutral-500 mt-1">
        {enforced
          ? "Active: sign-in is only allowed from the addresses below. An empty list allows every address."
          : "Saved but not enforced: IP whitelisting switches on with a Studio Manager Volume plan."}{" "}
        Your current address appears to this server as <span className="font-mono">{currentIp}</span>. Add it (or
        the word <span className="font-mono">local</span> for this machine) before saving a list, or you will lock
        yourself out.
      </p>
      <ul className="mt-3 space-y-1.5 text-sm">
        {entries.map((e) => (
          <li key={e} className="flex items-center gap-3">
            <span className="font-mono bg-neutral-50 border border-neutral-200 rounded px-2 py-1">{e}</span>
            <button
              className="text-red-600 hover:underline disabled:opacity-50"
              disabled={busy || !enforced}
              onClick={() => save(entries.filter((x) => x !== e))}
            >
              Remove
            </button>
          </li>
        ))}
        {entries.length === 0 && <li className="text-neutral-400">No addresses yet, every sign-in address is allowed.</li>}
      </ul>
      <div className="flex items-center gap-2 mt-3 flex-wrap">
        <input
          className="input w-64 font-mono"
          placeholder="203.0.113.7 or 203.0.113.0/24 or local"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
        />
        <button
          className="btn-secondary"
          disabled={busy || !enforced || !draft.trim()}
          onClick={() => {
            const next = [...entries, draft.trim()];
            setDraft("");
            save(next);
          }}
        >
          Add address
        </button>
        {!enforced && <span className="text-sm text-amber-600">Choose a Volume plan above to edit and enforce the list.</span>}
      </div>
      {error && <p className="text-sm text-red-600 mt-2">{error}</p>}
      {msg && <p className="text-sm text-emerald-600 mt-2">{msg}</p>}
    </div>
  );
}

export function SessionsCard({
  sessions,
}: {
  sessions: { id: string; createdAt: string; expiresAt: string; current: boolean; device: string; ip: string }[];
}) {
  const router = useRouter();
  const [busy, setBusy] = useState("");

  async function revoke(id: string) {
    setBusy(id);
    await fetch(`/api/account/sessions/${id}`, { method: "DELETE" });
    setBusy("");
    router.refresh();
  }

  return (
    <div className="card p-5">
      <h2 className="font-medium">Login sessions</h2>
      <p className="text-sm text-neutral-500 mt-1">
        Every signed in device. Sessions are unlimited on every plan. Revoking a session signs that device out.
      </p>
      <ul className="mt-3 divide-y divide-neutral-100 text-sm">
        {sessions.map((s) => (
          <li key={s.id} className="py-2 flex items-center gap-3 flex-wrap">
            <span className="min-w-0">
              {/* P14: which browser and network each sign-in came from */}
              <span className="block font-medium text-neutral-900">
                {s.device || "Browser not recorded"}
                {s.ip ? <span className="font-normal text-neutral-500"> · {s.ip}</span> : null}
              </span>
              <span className="block text-neutral-500">
                Signed in {new Date(s.createdAt).toLocaleString()}, expires {new Date(s.expiresAt).toLocaleDateString()}
              </span>
            </span>
            {s.current && <span className="text-xs bg-emerald-50 text-emerald-700 border border-emerald-200 rounded-full px-2 py-0.5">This device</span>}
            <button className="ml-auto min-h-[44px] px-2 text-red-600 hover:underline disabled:opacity-50" disabled={busy === s.id} onClick={() => revoke(s.id)}>
              Revoke
            </button>
          </li>
        ))}
        {sessions.length === 0 && <li className="py-2 text-neutral-400">No active sessions.</li>}
      </ul>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Plans build 2026-12-11 (P13): two-step sign-in with an authenticator app
// ---------------------------------------------------------------------------

export function TwoStepCard({ enabled, since, recoveryLeft }: { enabled: boolean; since: string | null; recoveryLeft: number }) {
  const router = useRouter();
  const [stage, setStage] = useState<"idle" | "password" | "scan" | "codes" | "off" | "newcodes">("idle");
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [setup, setSetup] = useState<{ secret: string; uri: string; qr: string } | null>(null);
  const [recovery, setRecovery] = useState<string[]>([]);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function call(body: Record<string, unknown>) {
    setBusy(true);
    setError("");
    const res = await fetch("/api/account/two-factor", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    const data = await res.json().catch(() => ({}));
    setBusy(false);
    if (!res.ok) {
      setError(data.error || "That did not work. Please try again.");
      return null;
    }
    return data;
  }
  const reset = () => {
    setStage("idle");
    setPassword("");
    setCode("");
    setSetup(null);
    setError("");
  };
  const saveCodes = () => {
    const blob = new Blob([`Pixora recovery codes\nEach code works once. Keep them somewhere safe.\n\n${recovery.join("\n")}\n`], { type: "text/plain" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = "pixora-recovery-codes.txt";
    a.click();
    URL.revokeObjectURL(a.href);
  };

  return (
    <div className="card p-5" data-testid="two-step-card">
      <div className="flex items-start justify-between gap-3 flex-wrap">
        <div>
          <h2 className="font-medium">Two-step sign-in</h2>
          <p className="text-sm text-neutral-500 mt-1 max-w-xl">
            After your password, Pixora asks for a 6-digit code from an authenticator app on your phone (Google Authenticator, 1Password, Authy, Microsoft Authenticator
            and others). A stolen password alone can then no longer open your account or your clients&apos; photos.
          </p>
        </div>
        <span className={`text-xs px-2 py-1 rounded-full ${enabled ? "bg-emerald-50 text-emerald-700" : "bg-neutral-100 text-neutral-600"}`}>{enabled ? "On" : "Off"}</span>
      </div>

      {error && <p className="text-sm text-red-600 mt-3" role="alert">{error}</p>}

      {stage === "idle" && !enabled && (
        <button className="btn-primary mt-4 min-h-[44px]" onClick={() => setStage("password")}>
          Turn on two-step sign-in
        </button>
      )}

      {stage === "password" && (
        <form
          className="mt-4 space-y-3 max-w-sm"
          onSubmit={async (e) => {
            e.preventDefault();
            const data = await call({ action: "start", password });
            if (data) {
              setSetup(data);
              setPassword("");
              setStage("scan");
            }
          }}
        >
          <label className="block">
            <span className="label">First, your Pixora password</span>
            <input className="input mt-1 min-h-[44px]" type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required />
          </label>
          <div className="flex gap-2">
            <button className="btn-primary min-h-[44px]" disabled={busy}>
              Continue
            </button>
            <button type="button" className="btn-secondary min-h-[44px]" onClick={reset}>
              Cancel
            </button>
          </div>
        </form>
      )}

      {stage === "scan" && setup && (
        <form
          className="mt-4 space-y-4"
          onSubmit={async (e) => {
            e.preventDefault();
            const data = await call({ action: "enable", code });
            if (data) {
              setRecovery(data.recovery);
              setCode("");
              setStage("codes");
            }
          }}
        >
          <ol className="text-sm text-neutral-700 space-y-3 list-decimal pl-5">
            <li>
              Open your authenticator app and add an account.
              <span className="block sm:hidden mt-2">
                <a href={setup.uri} className="btn-secondary min-h-[44px] inline-flex items-center">
                  Add to my authenticator app
                </a>
              </span>
            </li>
            <li>
              Scan this picture, or type the key in by hand.
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={setup.qr} alt="QR code to scan with your authenticator app" width={220} height={220} className="mt-2 border border-neutral-200 rounded" />
              <span className="block mt-2 font-mono text-sm break-all select-all" data-testid="two-step-secret">
                {setup.secret.replace(/(.{4})/g, "$1 ").trim()}
              </span>
            </li>
            <li>
              Enter the 6-digit code the app shows now.
              <input
                className="input mt-2 min-h-[44px] max-w-[12rem] block"
                inputMode="numeric"
                autoComplete="one-time-code"
                placeholder="123456"
                value={code}
                onChange={(e) => setCode(e.target.value)}
                required
              />
            </li>
          </ol>
          <div className="flex gap-2">
            <button className="btn-primary min-h-[44px]" disabled={busy}>
              Turn on
            </button>
            <button type="button" className="btn-secondary min-h-[44px]" onClick={reset}>
              Cancel
            </button>
          </div>
        </form>
      )}

      {(stage === "codes" || stage === "newcodes") && recovery.length > 0 && (
        <div className="mt-4">
          <p className="text-sm font-medium text-neutral-900">{stage === "codes" ? "Two-step sign-in is on. Save your recovery codes now." : "Your new recovery codes. The old ones no longer work."}</p>
          <p className="text-sm text-neutral-600 mt-1">If you lose your phone, each of these codes signs you in once. They are shown only this one time.</p>
          <ul className="mt-3 grid grid-cols-2 gap-x-6 gap-y-1 font-mono text-sm max-w-xs" data-testid="recovery-codes">
            {recovery.map((c) => (
              <li key={c}>{c}</li>
            ))}
          </ul>
          <div className="flex gap-2 mt-4 flex-wrap">
            <button className="btn-secondary min-h-[44px]" onClick={saveCodes}>
              Download as a file
            </button>
            <button className="btn-secondary min-h-[44px]" onClick={() => navigator.clipboard?.writeText(recovery.join("\n"))}>
              Copy
            </button>
            <button
              className="btn-primary min-h-[44px]"
              onClick={() => {
                setRecovery([]);
                reset();
                router.refresh();
              }}
            >
              I have saved them
            </button>
          </div>
        </div>
      )}

      {stage === "idle" && enabled && (
        <div className="mt-4 text-sm text-neutral-700">
          <p>
            On since {since ? new Date(since).toLocaleDateString() : "today"}. {recoveryLeft} recovery {recoveryLeft === 1 ? "code" : "codes"} left
            {recoveryLeft <= 3 ? ". Make new ones soon." : "."}
          </p>
          <div className="flex gap-2 mt-3 flex-wrap">
            <button className="btn-secondary min-h-[44px]" onClick={() => setStage("newcodes")}>
              Make new recovery codes
            </button>
            <button className="btn-secondary min-h-[44px]" onClick={() => setStage("off")}>
              Turn off
            </button>
          </div>
        </div>
      )}

      {(stage === "off" || (stage === "newcodes" && recovery.length === 0)) && enabled && (
        <form
          className="mt-4 space-y-3 max-w-sm"
          onSubmit={async (e) => {
            e.preventDefault();
            const data = await call({ action: stage === "off" ? "disable" : "recovery", code });
            if (!data) return;
            setCode("");
            if (stage === "off") {
              reset();
              router.refresh();
            } else setRecovery(data.recovery);
          }}
        >
          <label className="block">
            <span className="label">{stage === "off" ? "To turn it off, enter a code from your app or a recovery code" : "Enter a code from your app to make new recovery codes"}</span>
            <input className="input mt-1 min-h-[44px]" autoComplete="one-time-code" value={code} onChange={(e) => setCode(e.target.value)} required />
          </label>
          <div className="flex gap-2">
            <button className="btn-primary min-h-[44px]" disabled={busy}>
              {stage === "off" ? "Turn off two-step sign-in" : "Make new codes"}
            </button>
            <button type="button" className="btn-secondary min-h-[44px]" onClick={reset}>
              Cancel
            </button>
          </div>
        </form>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Plans build 2026-12-11 (P15): Sign in with Apple
// ---------------------------------------------------------------------------

export function AppleCard({ ready, linked, notice }: { ready: boolean; linked: boolean; notice: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  return (
    <div className="card p-5" data-testid="apple-card">
      <h2 className="font-medium">Sign in with Apple</h2>
      {!ready ? (
        <p className="text-sm text-neutral-500 mt-1">Not connected yet. Sign in with Apple appears on the sign-in page once Pixora&apos;s Apple developer keys are added.</p>
      ) : linked ? (
        <>
          <p className="text-sm text-neutral-600 mt-1">Your Apple ID is connected. You can sign in with Apple or with your email and password.</p>
          <button
            className="btn-secondary mt-3 min-h-[44px]"
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              await fetch("/api/account/apple", { method: "DELETE" });
              setBusy(false);
              router.refresh();
            }}
          >
            Disconnect Apple ID
          </button>
        </>
      ) : (
        <>
          <p className="text-sm text-neutral-600 mt-1">Connect your Apple ID to sign in with Face ID or Touch ID on your Apple devices, without typing your password.</p>
          <a href="/api/auth/apple/start?link=1" className="btn-secondary mt-3 min-h-[44px] inline-flex items-center">
            Connect Apple ID
          </a>
        </>
      )}
      {notice === "linked" && <p className="text-sm text-emerald-700 mt-2">Apple ID connected.</p>}
      {notice === "taken" && <p className="text-sm text-red-600 mt-2">That Apple ID is already connected to a different Pixora account.</p>}
    </div>
  );
}
