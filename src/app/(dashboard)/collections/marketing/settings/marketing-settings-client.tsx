"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

type Initial = {
  fromName: string;
  fromEmail: string;
  replyTo: string;
  address: string;
  phone: string;
  website: string;
  unsubscribeMsg: string;
};

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <label className="block text-sm text-neutral-900 mb-1.5">{label}</label>
      {children}
    </div>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="py-6 border-b border-neutral-100 first:pt-0">
      <h2 className="text-xs font-semibold uppercase tracking-wider text-neutral-500 mb-4">{title}</h2>
      <div className="space-y-4">{children}</div>
    </section>
  );
}

export default function MarketingSettingsClient({ initial }: { initial: Initial }) {
  const router = useRouter();
  const [v, setV] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const set = (k: keyof Initial) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setV({ ...v, [k]: e.target.value });

  async function save() {
    setBusy(true);
    setMsg(null);
    const [a, b] = await Promise.all([
      fetch("/api/account", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ businessName: v.fromName, mailFrom: v.fromEmail, marketingWebsite: v.website, marketingUnsubscribeMsg: v.unsubscribeMsg }),
      }),
      fetch("/api/studio/profile", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ businessEmail: v.replyTo, businessAddress: v.address, businessPhone: v.phone }),
      }),
    ]);
    setBusy(false);
    const ok = a.ok && b.ok;
    const err = !ok ? ((await (a.ok ? b : a).json().catch(() => ({}))) as { error?: string }).error : "";
    setMsg({ ok, text: ok ? "Settings saved" : err || "Could not save" });
    if (ok) router.refresh();
  }

  return (
    <div className="max-w-2xl">
      <h1 className="text-2xl font-semibold text-neutral-900 mb-6">Settings</h1>
      <Section title="Sender Details">
        <Field label="From Name">
          <input className="input" value={v.fromName} onChange={set("fromName")} />
        </Field>
        <Field label="From Email">
          <input className="input" type="email" value={v.fromEmail} onChange={set("fromEmail")} placeholder="Uses the Pixora sending address when empty" />
        </Field>
        <Field label="Reply-To Email">
          <input className="input" type="email" value={v.replyTo} onChange={set("replyTo")} />
        </Field>
      </Section>
      <Section title="Email Footer">
        <Field label="Business Name">
          <input className="input" value={v.fromName} onChange={set("fromName")} />
        </Field>
        <Field label="Address">
          <input className="input" value={v.address} onChange={set("address")} />
        </Field>
        <Field label="Phone">
          <input className="input" value={v.phone} onChange={set("phone")} />
        </Field>
        <Field label="Website">
          <input className="input" value={v.website} onChange={set("website")} placeholder="https://" />
        </Field>
      </Section>
      <Section title="Unsubscribe">
        <Field label="Unsubscribe Page Message">
          <textarea className="input h-28" value={v.unsubscribeMsg} onChange={set("unsubscribeMsg")} placeholder="You have been unsubscribed and will no longer receive these emails." />
        </Field>
      </Section>
      <div className="pt-6 flex items-center gap-3">
        <button className="btn-primary" onClick={save} disabled={busy}>
          {busy ? "Saving…" : "Save"}
        </button>
        {msg && <span className={`text-sm ${msg.ok ? "text-emerald-600" : "text-red-600"}`}>{msg.text}</span>}
      </div>
    </div>
  );
}
