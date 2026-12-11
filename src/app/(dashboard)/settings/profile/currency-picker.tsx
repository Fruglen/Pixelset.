"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

// Complaint fix 5: one currency per photographer, for invoices, the store and
// how plan prices are shown.
export function CurrencyPicker({ initial, options }: { initial: string; options: { code: string; label: string }[] }) {
  const router = useRouter();
  const [currency, setCurrency] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  async function save() {
    setBusy(true);
    setMsg(null);
    const res = await fetch("/api/account/currency", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ currency }),
    });
    const d = await res.json().catch(() => ({}));
    setBusy(false);
    if (!res.ok) {
      setMsg({ ok: false, text: d.error || "Could not save the currency" });
      return;
    }
    setMsg({ ok: true, text: `Saved. New invoices and your store now use ${currency}.` });
    router.refresh();
  }

  return (
    <section className="card p-5 mt-6" data-testid="currency-picker">
      <h2 className="text-xs font-semibold uppercase tracking-wider text-neutral-500 border-b border-neutral-200 pb-2 mb-4">Currency</h2>
      <p className="text-sm text-neutral-600 mb-3">
        The currency your clients pay in. It is used for new invoices and your store, and plan prices are shown in it too. Invoices you already made keep their own currency. Your store prices keep the same numbers, so check them after a change.
      </p>
      <div className="flex flex-wrap gap-3 items-center">
        <select className="input !w-auto min-h-[44px]" value={currency} onChange={(e) => setCurrency(e.target.value)} aria-label="Currency">
          {options.map((o) => (
            <option key={o.code} value={o.code}>
              {o.code} · {o.label}
            </option>
          ))}
        </select>
        <button className="btn-primary min-h-[44px]" onClick={save} disabled={busy || currency === initial}>
          {busy ? "Saving…" : "Save currency"}
        </button>
      </div>
      {msg && <p className={`text-sm mt-2 ${msg.ok ? "text-ok-600" : "text-red-600"}`}>{msg.text}</p>}
    </section>
  );
}
