"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";

export type AppClient = {
  id: string;
  slug: string;
  clientName: string;
  clientEmail: string;
  greeting: string;
  lastOpenedAt: string | null;
};

export type Contact = { id: string; name: string; email: string };

// Phase 5B: per client installs. Each client gets their own app link with a
// personalised greeting and their own home screen install. (GLE-218: moved out
// of the list client so the app detail Share dialog can reuse it.)
export function ClientInstalls({
  appId,
  clients,
  contacts,
  copy,
  copied,
  defaultOpen = false,
}: {
  appId: string;
  clients: AppClient[];
  contacts: Contact[];
  copy: (slug: string) => void;
  copied: string;
  defaultOpen?: boolean;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(defaultOpen);
  const [contactId, setContactId] = useState("");
  const [clientName, setClientName] = useState("");
  const [clientEmail, setClientEmail] = useState("");
  const [greeting, setGreeting] = useState("");
  const [send, setSend] = useState(false);
  const [msg, setMsg] = useState("");
  const [error, setError] = useState("");

  async function add(e: FormEvent) {
    e.preventDefault();
    setError("");
    setMsg("");
    const res = await fetch(`/api/mobile-apps/${appId}/clients`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ contactId, clientName, clientEmail, greeting, send }),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) return setError(json.error || "Could not add the client");
    setMsg(json.mail ? `Client added. Link email: ${json.mail}.` : "Client added.");
    setContactId("");
    setClientName("");
    setClientEmail("");
    setGreeting("");
    router.refresh();
  }

  async function removeClient(id: string) {
    if (!confirm("Remove this client's app link? Their installed icon stops opening.")) return;
    await fetch(`/api/mobile-apps/${appId}/clients/${id}`, { method: "DELETE" });
    router.refresh();
  }

  return (
    <div>
      <button type="button" className="text-xs text-neutral-500 underline" onClick={() => setOpen((v) => !v)}>
        {clients.length} client app{clients.length === 1 ? "" : "s"} {open ? "▴" : "▾"}
      </button>
      {open && (
        <div className="mt-2 space-y-2">
          {clients.map((c) => (
            <div key={c.id} className="text-xs flex items-center gap-2">
              <span className="font-medium truncate">{c.clientName}</span>
              <span className="text-neutral-400 truncate">
                {c.lastOpenedAt ? `opened ${new Date(c.lastOpenedAt).toLocaleDateString()}` : "not opened yet"}
              </span>
              <span className="flex-1" />
              <a href={`/app/${c.slug}`} target="_blank" className="underline text-neutral-600">
                Open
              </a>
              <button type="button" className="underline text-neutral-600" onClick={() => copy(c.slug)}>
                {copied === c.slug ? "Copied ✓" : "Copy"}
              </button>
              <button type="button" className="underline text-red-500" onClick={() => removeClient(c.id)}>
                Remove
              </button>
            </div>
          ))}
          <form onSubmit={add} className="space-y-2 bg-neutral-50 rounded-md p-2">
            <select
              className="input !py-1 text-xs"
              value={contactId}
              onChange={(e) => {
                setContactId(e.target.value);
                const c = contacts.find((x) => x.id === e.target.value);
                if (c) {
                  setClientName(c.name);
                  setClientEmail(c.email);
                }
              }}
            >
              <option value="">Pick a client from your contacts, or type below</option>
              {contacts.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                  {c.email ? ` (${c.email})` : ""}
                </option>
              ))}
            </select>
            <div className="grid grid-cols-2 gap-2">
              <input className="input !py-1 text-xs" value={clientName} onChange={(e) => setClientName(e.target.value)} placeholder="Client name" />
              <input className="input !py-1 text-xs" value={clientEmail} onChange={(e) => setClientEmail(e.target.value)} placeholder="Client email" />
            </div>
            <input
              className="input !py-1 text-xs"
              value={greeting}
              onChange={(e) => setGreeting(e.target.value)}
              placeholder="Greeting, e.g. Hi {name}, thank you for a wonderful day!"
            />
            <div className="flex items-center gap-3">
              <label className="flex items-center gap-1.5 text-xs text-neutral-600">
                <input type="checkbox" checked={send} onChange={(e) => setSend(e.target.checked)} disabled={!clientEmail} />
                Email the app link
              </label>
              <span className="flex-1" />
              <button className="btn-secondary !py-1 text-xs">Add client</button>
            </div>
            {msg && <p className="text-xs text-emerald-600">{msg}</p>}
            {error && <p className="text-xs text-red-600">{error}</p>}
          </form>
        </div>
      )}
    </div>
  );
}
