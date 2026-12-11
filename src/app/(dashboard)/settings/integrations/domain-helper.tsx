"use client";

import { useState } from "react";

type Help = {
  domain: string;
  registered: boolean;
  host: { name: string; where: string } | null;
  nameservers: string[];
  records: { type: string; name: string; value: string; why: string }[];
};

export function DomainHelper() {
  const [domain, setDomain] = useState("");
  const [help, setHelp] = useState<Help | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState("");

  async function look(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    setHelp(null);
    const res = await fetch(`/api/account/domain-helper?domain=${encodeURIComponent(domain)}`);
    const data = await res.json().catch(() => ({}));
    setBusy(false);
    if (!res.ok) return setError(data.error || "Could not look that domain up");
    setHelp(data);
  }
  async function copy(v: string) {
    try {
      await navigator.clipboard.writeText(v);
      setCopied(v);
      setTimeout(() => setCopied(""), 1500);
    } catch {
      /* the value is on screen to copy by hand */
    }
  }

  return (
    <div className="card p-5" data-testid="domain-helper">
      <h2 className="font-medium">Use your own domain</h2>
      <p className="text-sm text-neutral-600 mt-1">
        Type your domain and Pixora works out which company manages it, then shows the exact records to add and the screen to add them on. Secure https is
        set up for you once the records are live.
      </p>
      <form onSubmit={look} className="flex gap-2 mt-3 flex-wrap">
        <input className="input flex-1 min-w-[200px] min-h-[44px]" placeholder="yourstudio.com" value={domain} onChange={(e) => setDomain(e.target.value)} autoCapitalize="none" aria-label="Your domain" required />
        <button className="btn-primary min-h-[44px]" disabled={busy}>
          {busy ? "Looking…" : "Show my steps"}
        </button>
      </form>
      {error && (
        <p className="text-sm text-red-600 mt-2" role="alert">
          {error}
        </p>
      )}
      {help && (
        <div className="mt-4 space-y-3 text-sm">
          {!help.registered ? (
            <p className="text-amber-700">
              {help.domain} does not seem to be registered yet, or its DNS is not set up. Buy it from any domain company first, then come back here. Buying a
              domain inside Pixora is not available yet.
            </p>
          ) : help.host ? (
            <p>
              <strong>{help.domain}</strong> is managed at <strong>{help.host.name}</strong>. {help.host.where}
            </p>
          ) : (
            <p>
              <strong>{help.domain}</strong> is managed by {help.nameservers.join(", ")}. Sign in there and find the DNS records screen.
            </p>
          )}
          {help.registered && (
            <>
              <p className="font-medium">Add {help.records.length === 1 ? "this record" : "these records"}:</p>
              <ul className="space-y-2">
                {help.records.map((r) => (
                  <li key={r.type + r.name} className="border border-neutral-200 rounded-md p-3">
                    <p className="text-xs text-neutral-500">{r.why}</p>
                    <dl className="mt-1 grid grid-cols-[4.5rem_1fr] gap-y-1 items-center">
                      <dt className="text-neutral-500">Type</dt>
                      <dd className="font-mono">{r.type}</dd>
                      <dt className="text-neutral-500">Name</dt>
                      <dd className="font-mono break-all">{r.name}</dd>
                      <dt className="text-neutral-500">Value</dt>
                      <dd className="font-mono break-all flex items-center gap-2 flex-wrap">
                        {r.value}
                        <button type="button" className="btn-secondary !py-1 min-h-[44px]" onClick={() => copy(r.value)}>
                          {copied === r.value ? "Copied" : "Copy"}
                        </button>
                      </dd>
                    </dl>
                  </li>
                ))}
              </ul>
              <p className="text-neutral-600">
                Then finish in <a className="underline" href="/website/settings">Website, Settings</a> (for your site) or{" "}
                <a className="underline" href="/collections/settings">Client Gallery, Settings</a> (for your galleries): enter the domain and press Check. Most
                changes show within an hour; some take up to two days.
              </p>
            </>
          )}
        </div>
      )}
    </div>
  );
}
