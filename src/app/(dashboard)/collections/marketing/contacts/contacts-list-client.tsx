"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { formatDate } from "@/lib/utils";
import { MarketingEmpty, SearchBox, TabRow } from "../marketing-ui";

type Contact = { key: string; contactId: string | null; name: string; email: string; source: string; status: "SUBSCRIBED" | "UNSUBSCRIBED" | "CLEANED" | "NO_EMAIL"; collections: string[]; createdAt: string };
type Tab = "all" | "subscribed" | "unsubscribed" | "cleaned";

const STATUS: Record<Contact["status"], { label: string; cls: string }> = {
  SUBSCRIBED: { label: "Subscribed", cls: "bg-emerald-50 text-emerald-700" },
  UNSUBSCRIBED: { label: "Unsubscribed", cls: "bg-red-50 text-red-700" },
  CLEANED: { label: "Cleaned", cls: "bg-amber-50 text-amber-700" },
  NO_EMAIL: { label: "No email", cls: "bg-neutral-100 text-neutral-500" },
};

export default function ContactsListClient({ contacts }: { contacts: Contact[] }) {
  const router = useRouter();
  const [q, setQ] = useState("");
  const [tab, setTab] = useState<Tab>("all");
  const [adding, setAdding] = useState(false);
  const [form, setForm] = useState({ name: "", email: "" });
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);

  const rows = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return contacts.filter((c) => {
      // Contacts with an email address receive campaigns, unless they have
      // unsubscribed (recorded by the public /unsubscribe page).
      if (tab === "subscribed" && c.status !== "SUBSCRIBED") return false;
      if (tab === "unsubscribed" && c.status !== "UNSUBSCRIBED") return false;
      if (tab === "cleaned" && c.status !== "CLEANED") return false;
      return !needle || c.name.toLowerCase().includes(needle) || c.email.toLowerCase().includes(needle);
    });
  }, [contacts, q, tab]);

  async function add() {
    setBusy(true);
    setErr("");
    const res = await fetch("/api/studio/contacts", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: form.name, email: form.email, source: "MANUAL" }),
    });
    const data = await res.json().catch(() => ({}));
    setBusy(false);
    if (!res.ok) return setErr(data.error || "Could not add contact");
    setAdding(false);
    setForm({ name: "", email: "" });
    router.refresh();
  }

  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-y-3 mb-5">
        <h1 className="text-2xl font-semibold text-neutral-900">Contacts</h1>
        <button className="btn-primary" onClick={() => setAdding(true)}>
          + Add Contact
        </button>
      </div>
      {adding && (
        <div className="border border-neutral-200 rounded-lg p-4 mb-5 bg-white max-w-xl space-y-3">
          <div className="grid sm:grid-cols-2 gap-3">
            <div>
              <label className="label">Name</label>
              <input className="input" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
            </div>
            <div>
              <label className="label">Email</label>
              <input className="input" type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
            </div>
          </div>
          {err && <p className="text-sm text-red-600">{err}</p>}
          <div className="flex gap-2">
            <button className="btn-primary" onClick={add} disabled={busy}>
              {busy ? "Adding…" : "Add Contact"}
            </button>
            <button className="btn-secondary" onClick={() => setAdding(false)}>
              Cancel
            </button>
          </div>
        </div>
      )}
      <div className="mb-4">
        <SearchBox value={q} onChange={setQ} placeholder="Search contacts" />
      </div>
      <TabRow<Tab>
        tabs={[
          { id: "all", label: "All Contacts" },
          { id: "subscribed", label: "Subscribed" },
          { id: "unsubscribed", label: "Unsubscribed" },
          { id: "cleaned", label: "Cleaned" },
        ]}
        active={tab}
        onChange={setTab}
      />
      {contacts.length === 0 ? (
        <MarketingEmpty title="No contacts yet" body="Add contacts to send them email campaigns." cta="Add Contact" onClick={() => setAdding(true)} />
      ) : rows.length === 0 ? (
        <p className="py-12 text-center text-sm text-neutral-500">No contacts here.</p>
      ) : (
        <div className="border border-neutral-200 rounded-lg divide-y divide-neutral-100 bg-white" data-testid="marketing-contacts">
          {tab === "cleaned" && <p className="px-4 py-2 text-xs text-neutral-500">Cleaned addresses bounced or were rejected by the mail service, so campaigns skip them.</p>}
          {rows.map((c) => {
            const inner = (
              <>
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-medium text-neutral-900 truncate">{c.name || c.email}</p>
                  <p className="text-xs text-neutral-500 truncate">{c.email || "No email address"}</p>
                  <p className="text-xs text-neutral-400 truncate">
                    {c.source}
                    {c.collections.length ? ` · ${c.collections.slice(0, 3).join(", ")}${c.collections.length > 3 ? ` +${c.collections.length - 3}` : ""}` : ""}
                  </p>
                </div>
                <div className="flex items-center gap-3 text-xs text-neutral-500 shrink-0">
                  <span className="hidden sm:inline">Added {formatDate(c.createdAt)}</span>
                  <span className={`px-2 py-0.5 rounded-full ${STATUS[c.status].cls}`}>{STATUS[c.status].label}</span>
                </div>
              </>
            );
            return c.contactId ? (
              <Link key={c.key} href={`/studio/contacts/${c.contactId}`} className="flex items-center justify-between gap-3 px-4 py-3 hover:bg-neutral-50">
                {inner}
              </Link>
            ) : (
              <div key={c.key} className="flex items-center justify-between gap-3 px-4 py-3">
                {inner}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
