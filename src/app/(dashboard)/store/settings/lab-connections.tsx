"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

// Store build (labs builder), Dec 11 (S10, S53): Lab connections. The
// photographer connects their own lab account: an API key for labs with a
// published order API (WHCC, Prodigi), or the order email address for labs
// that take orders by email. Keys are sealed on the server and never shown
// again; the status line says honestly where orders go.

type Account = {
  hasKey: boolean;
  keyHint: string;
  mode: string;
  shipping: string;
  packagingId: string;
  returnAddress: { name: string; addr1: string; addr2?: string; city: string; state: string; zip: string; phone?: string } | null;
  insertUrl: string;
  orderEmail: string;
  accountNumber: string;
  checkedAt: string;
  checkNote: string;
};

export type LabRow = {
  id: string;
  name: string;
  region: string;
  kind: "api" | "email";
  docsUrl: string;
  ready: boolean;
  status: string;
  colorCorrection: { supported: boolean; note: string };
  packaging: string;
  account: Account;
};

export default function LabConnections({
  labs,
  defaultLab,
  vaultReady,
  options,
  cronReady,
}: {
  labs: LabRow[];
  defaultLab: string;
  vaultReady: boolean;
  options: { whccPriorities: { id: string; label: string }[]; whccPackaging: { id: string; label: string }[]; prodigiShipping: string[] };
  cronReady: boolean;
}) {
  const router = useRouter();
  const [open, setOpen] = useState<string>("");
  const [def, setDef] = useState(labs.find((l) => l.name === defaultLab)?.id ?? "whcc");
  const [msg, setMsg] = useState("");

  async function saveDefault(id: string) {
    setDef(id);
    const res = await fetch("/api/store/labs", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ defaultLab: id }) });
    setMsg(res.ok ? "Default lab saved." : "Could not save the default lab");
    router.refresh();
  }

  return (
    <div id="lab-connections" className="max-w-2xl card p-5 space-y-4 scroll-mt-32 mt-6">
      <div>
        <h2 className="text-xs font-semibold uppercase tracking-wider text-neutral-500">Lab Connections</h2>
        <p className="text-sm text-neutral-600 mt-1">
          Connect your own lab account. Paid orders with lab products go to the lab of their price sheet automatically
          {cronReady ? "" : " (held orders go out when you open your orders until the scheduler is set up)"}. The lab bills
          your account; Pixora never adds a lab fee.
        </p>
      </div>
      {!vaultReady && (
        <p className="text-sm rounded-md bg-amber-50 text-amber-900 px-3 py-2">
          Lab sign-ins can&rsquo;t be saved yet: the server needs a secret key (GALLERY_SECRET_KEY or SESSION_SECRET) to lock them.
        </p>
      )}
      <div className="max-w-xs">
        <label className="label" htmlFor="default-lab">
          Default lab
        </label>
        <select id="default-lab" className="input min-h-[44px]" value={def} onChange={(e) => saveDefault(e.target.value)}>
          {labs.map((l) => (
            <option key={l.id} value={l.id}>
              {l.name}
            </option>
          ))}
        </select>
        <p className="text-xs text-neutral-400 mt-1">Used for lab products on a price sheet with no lab chosen.</p>
      </div>
      {msg && <p className="text-sm text-neutral-600">{msg}</p>}
      <ul className="divide-y divide-neutral-100 border border-neutral-100 rounded-lg">
        {labs.map((l) => (
          <li key={l.id}>
            <button
              type="button"
              className="w-full flex items-center gap-3 px-3 py-3 min-h-[56px] text-left"
              onClick={() => setOpen(open === l.id ? "" : l.id)}
              aria-expanded={open === l.id}
            >
              <span className="flex-1 min-w-0">
                <span className="block text-sm font-medium">{l.name}</span>
                <span className="block text-xs text-neutral-400">
                  {l.region} · {l.kind === "api" ? "orders through the lab's API" : "orders by email"}
                </span>
              </span>
              <span className={`text-xs px-2 py-1 rounded-full text-right ${l.ready ? "bg-emerald-50 text-emerald-700" : "bg-neutral-100 text-neutral-600"}`}>
                {l.ready ? (l.kind === "api" ? "Connected" : l.status) : l.kind === "api" ? "Needs your lab account" : "Needs order email"}
              </span>
            </button>
            {open === l.id && <LabForm lab={l} options={options} disabled={!vaultReady} onDone={() => router.refresh()} />}
          </li>
        ))}
      </ul>
    </div>
  );
}

function LabForm({
  lab,
  options,
  disabled,
  onDone,
}: {
  lab: LabRow;
  options: { whccPriorities: { id: string; label: string }[]; whccPackaging: { id: string; label: string }[]; prodigiShipping: string[] };
  disabled: boolean;
  onDone: () => void;
}) {
  const a = lab.account;
  const [apiKey, setApiKey] = useState("");
  const [mode, setMode] = useState(a.mode || "test");
  const [shipping, setShipping] = useState(a.shipping);
  const [packagingId, setPackagingId] = useState(a.packagingId);
  const [ret, setRet] = useState({ name: "", addr1: "", addr2: "", city: "", state: "", zip: "", phone: "", ...(a.returnAddress ?? {}) });
  const [insertUrl, setInsertUrl] = useState(a.insertUrl);
  const [orderEmail, setOrderEmail] = useState(a.orderEmail);
  const [accountNumber, setAccountNumber] = useState(a.accountNumber);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState("");
  const [error, setError] = useState("");

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    setNote("");
    const res = await fetch("/api/store/labs", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ lab: lab.id, apiKey, mode, shipping, packagingId, returnAddress: ret, insertUrl, orderEmail, accountNumber }),
    });
    const json = await res.json().catch(() => ({}));
    setBusy(false);
    if (!res.ok) return setError(json.error || "Could not save");
    setApiKey("");
    setNote("Saved.");
    onDone();
  }

  async function remove() {
    if (!confirm(`Disconnect ${lab.name}? Lab orders for it will wait until you connect it again.`)) return;
    setBusy(true);
    await fetch("/api/store/labs", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ lab: lab.id, remove: true }) });
    setBusy(false);
    onDone();
  }

  async function check() {
    setBusy(true);
    setNote("");
    const res = await fetch("/api/store/labs", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ lab: lab.id }) });
    const json = await res.json().catch(() => ({}));
    setBusy(false);
    setNote(json.note || json.error || "");
    onDone();
  }

  const connected = lab.kind === "api" ? a.hasKey : Boolean(a.orderEmail);
  return (
    <form onSubmit={save} className="px-3 pb-4 space-y-3">
      <p className="text-sm text-neutral-700">{lab.status}</p>
      {lab.kind === "api" ? (
        <>
          <div>
            <label className="label" htmlFor={`${lab.id}-key`}>
              {lab.name} API key
            </label>
            <input
              id={`${lab.id}-key`}
              className="input min-h-[44px]"
              type="password"
              autoComplete="off"
              value={apiKey}
              onChange={(e) => setApiKey(e.target.value)}
              placeholder={a.hasKey ? `Saved (${a.keyHint}), paste a new one to replace it` : "Paste your API key"}
              disabled={disabled}
            />
            <p className="text-xs text-neutral-400 mt-1">
              {lab.id === "whcc"
                ? "Make one in your WHCC account under Connected Accounts, API access. Test keys work straight away; live keys after WHCC approves live access."
                : "Make one in your Prodigi dashboard. Sandbox keys never print or charge."}
            </p>
          </div>
          <fieldset className="space-y-1">
            <legend className="label">Orders</legend>
            <label className="flex items-center gap-2 text-sm min-h-[44px]">
              <input type="radio" name={`${lab.id}-mode`} checked={mode !== "live"} onChange={() => setMode("test")} />
              Test ({lab.id === "whcc" ? "nothing is printed or billed" : "sandbox, nothing is printed or charged"})
            </label>
            <label className="flex items-center gap-2 text-sm min-h-[44px]">
              <input type="radio" name={`${lab.id}-mode`} checked={mode === "live"} onChange={() => setMode("live")} />
              Live (real orders, billed to your lab account)
            </label>
          </fieldset>
          <div>
            <label className="label" htmlFor={`${lab.id}-ship`}>
              Shipping
            </label>
            <select id={`${lab.id}-ship`} className="input min-h-[44px]" value={shipping} onChange={(e) => setShipping(e.target.value)}>
              {lab.id === "whcc"
                ? options.whccPriorities.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.label}
                    </option>
                  ))
                : options.prodigiShipping.map((p) => (
                    <option key={p} value={p}>
                      {p}
                    </option>
                  ))}
            </select>
          </div>
          {lab.id === "whcc" && (
            <div className="space-y-2">
              <div>
                <label className="label" htmlFor="whcc-pkg">
                  Premium packaging when white label is on
                </label>
                <select id="whcc-pkg" className="input min-h-[44px]" value={packagingId} onChange={(e) => setPackagingId(e.target.value)}>
                  <option value="">None (standard unbranded box)</option>
                  {options.whccPackaging.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.label}
                    </option>
                  ))}
                </select>
              </div>
              <p className="label !mt-3">Return address on the label (US only, optional)</p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {(
                  [
                    ["name", "Studio name"],
                    ["addr1", "Street"],
                    ["addr2", "Suite (optional)"],
                    ["city", "City"],
                    ["state", "State (2 letters)"],
                    ["zip", "ZIP"],
                    ["phone", "Phone, 10 digits (optional)"],
                  ] as const
                ).map(([k, label]) => (
                  <input
                    key={k}
                    aria-label={label}
                    placeholder={label}
                    className="input min-h-[44px]"
                    value={(ret as Record<string, string>)[k] ?? ""}
                    onChange={(e) => setRet({ ...ret, [k]: e.target.value })}
                  />
                ))}
              </div>
            </div>
          )}
          {lab.id === "prodigi" && (
            <div>
              <label className="label" htmlFor="prodigi-insert">
                Branded insert when white label is on (optional)
              </label>
              <input
                id="prodigi-insert"
                className="input min-h-[44px]"
                value={insertUrl}
                onChange={(e) => setInsertUrl(e.target.value)}
                placeholder="https://… link to your flyer image"
              />
              <p className="text-xs text-neutral-400 mt-1">Prodigi prints it as an A5 flyer in the box. Prodigi prices inserts in your Prodigi account.</p>
            </div>
          )}
        </>
      ) : (
        <>
          <div>
            <label className="label" htmlFor={`${lab.id}-email`}>
              {lab.name} order email address
            </label>
            <input
              id={`${lab.id}-email`}
              className="input min-h-[44px]"
              type="email"
              inputMode="email"
              value={orderEmail}
              onChange={(e) => setOrderEmail(e.target.value)}
              placeholder="The address your lab told you to send orders to"
              disabled={disabled}
            />
            <p className="text-xs text-neutral-400 mt-1">
              {lab.name} has no public order API, so Pixora emails each order sheet with links to the full-size print files
              (open for 30 days) and a CSV copy. Check with {lab.name} that they accept orders this way.
            </p>
          </div>
          <div>
            <label className="label" htmlFor={`${lab.id}-acct`}>
              Your account number at {lab.name} (optional)
            </label>
            <input id={`${lab.id}-acct`} className="input min-h-[44px]" value={accountNumber} onChange={(e) => setAccountNumber(e.target.value)} disabled={disabled} />
          </div>
        </>
      )}
      <div className="text-xs text-neutral-500 space-y-1 rounded-md bg-neutral-50 px-3 py-2">
        <p>
          <span className="font-medium">Colour correction:</span> {lab.colorCorrection.note}
        </p>
        <p>
          <span className="font-medium">Packaging:</span> {lab.packaging}
        </p>
        {lab.docsUrl && (
          <p>
            Built on{" "}
            <a className="underline" href={lab.docsUrl} target="_blank" rel="noreferrer">
              {lab.name}&rsquo;s developer documentation
            </a>
            .
          </p>
        )}
        {a.checkNote && <p>Last check: {a.checkNote}</p>}
      </div>
      {error && <p className="text-sm text-red-600">{error}</p>}
      {note && <p className="text-sm text-neutral-700">{note}</p>}
      <div className="flex flex-wrap gap-2">
        <button className="btn-primary min-h-[44px]" disabled={busy || disabled}>
          {busy ? "Saving…" : connected ? "Save" : "Connect"}
        </button>
        {lab.id === "whcc" && a.hasKey && (
          <button type="button" className="btn-secondary min-h-[44px]" disabled={busy} onClick={check}>
            Check connection
          </button>
        )}
        {connected && (
          <button type="button" className="btn-danger min-h-[44px]" disabled={busy} onClick={remove}>
            Disconnect
          </button>
        )}
      </div>
    </form>
  );
}
