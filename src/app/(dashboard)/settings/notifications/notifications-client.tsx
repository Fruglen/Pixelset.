"use client";

import { useState } from "react";
import { PxToggle } from "@/components/px-toggle";
import { PushDevices } from "./push-devices";
import { EMAIL_NOTIFICATIONS, PUSH_NOTIFICATIONS, type NotificationPrefs } from "@/lib/account-prefs";

export function NotificationSettingsClient({ initial }: { initial: NotificationPrefs }) {
  const [prefs, setPrefs] = useState<NotificationPrefs>(initial);
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  async function save() {
    setSaving(true);
    setMsg(null);
    const res = await fetch("/api/account/notifications", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(prefs),
    });
    const data = await res.json().catch(() => ({}));
    setSaving(false);
    if (res.ok) setPrefs(data.prefs);
    setMsg(res.ok ? { ok: true, text: "Notification settings saved" } : { ok: false, text: data.error || "Could not save" });
  }

  const row = (label: string, checked: boolean, onChange: (v: boolean) => void) => (
    <div key={label} className="flex items-center justify-between py-3 border-b border-neutral-100 last:border-0">
      <span className="text-sm text-neutral-800">{label}</span>
      <PxToggle checked={checked} onChange={onChange} label={label} />
    </div>
  );

  return (
    <div className="max-w-2xl space-y-8">
      <section>
        <h2 className="text-xs font-semibold uppercase tracking-wider text-neutral-500 border-b border-neutral-200 pb-2 mb-3">Email Notifications</h2>
        <p className="text-sm text-neutral-600 mb-1">Notify me when:</p>
        {EMAIL_NOTIFICATIONS.map((n) =>
          row(n.label, prefs.email[n.key], (v) => setPrefs({ ...prefs, email: { ...prefs.email, [n.key]: v } })),
        )}
      </section>

      <section>
        <h2 className="text-xs font-semibold uppercase tracking-wider text-neutral-500 border-b border-neutral-200 pb-2 mb-3">Push Notifications</h2>
        <p className="text-sm text-neutral-600 mb-1">Enable push notifications for:</p>
        {PUSH_NOTIFICATIONS.map((n) =>
          row(n.label, prefs.push[n.key], (v) => setPrefs({ ...prefs, push: { ...prefs.push, [n.key]: v } })),
        )}
        <PushDevices />
      </section>

      <div className="flex items-center gap-3 pb-6">
        <button className="btn-primary" onClick={save} disabled={saving}>
          {saving ? "Saving..." : "Save"}
        </button>
        {msg ? <span className={`text-sm ${msg.ok ? "text-brand-600" : "text-red-600"}`}>{msg.text}</span> : null}
      </div>
    </div>
  );
}
