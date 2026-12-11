"use client";

import { useState } from "react";

// Studio builder M09: ask for a time that is not shown. The photographer gets
// the request in their inbox and accepts one of the suggested times or declines.
export function RequestTimeForm({ slug, sessionTypeId, optInText }: { slug: string; sessionTypeId: string; optInText: string }) {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [message, setMessage] = useState("");
  const [optIn, setOptIn] = useState(false);
  const [times, setTimes] = useState([{ date: "", time: "" }, { date: "", time: "" }, { date: "", time: "" }]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [sent, setSent] = useState(false);

  if (sent) {
    return (
      <div className="card p-4 text-sm text-emerald-700">
        Thanks, your request was sent. You will hear back by email once the photographer has looked at it.
      </div>
    );
  }
  if (!open) {
    return (
      <button type="button" className="text-sm underline text-neutral-600 min-h-[44px]" onClick={() => setOpen(true)}>
        None of these times work? Ask for another time
      </button>
    );
  }

  async function send() {
    setError("");
    const preferred = times.filter((t) => t.date && t.time);
    if (!name.trim()) return setError("Enter your name.");
    if (!/.+@.+\..+/.test(email)) return setError("Enter a valid email.");
    if (!preferred.length) return setError("Suggest at least one date and time.");
    setBusy(true);
    const res = await fetch(`/api/book/${slug}/request`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ sessionTypeId, name, email, phone, message, preferred, marketingOptIn: optIn }),
    });
    const out = await res.json().catch(() => ({}));
    setBusy(false);
    if (!res.ok) return setError(out.error ?? "Could not send your request.");
    setSent(true);
  }

  const today = new Date().toISOString().slice(0, 10);
  return (
    <div className="card p-4 space-y-3">
      <h3 className="font-medium">Ask for another time</h3>
      <p className="text-xs text-neutral-500">Suggest up to three times that suit you. Nothing is booked until the photographer accepts.</p>
      {error ? <p className="text-sm text-red-600">{error}</p> : null}
      {times.map((t, i) => (
        <div key={i} className="grid grid-cols-2 gap-2">
          <input
            className="input min-h-[44px]"
            type="date"
            min={today}
            aria-label={`Date option ${i + 1}`}
            value={t.date}
            onChange={(e) => setTimes(times.map((x, j) => (j === i ? { ...x, date: e.target.value } : x)))}
          />
          <input
            className="input min-h-[44px]"
            type="time"
            aria-label={`Time option ${i + 1}`}
            value={t.time}
            onChange={(e) => setTimes(times.map((x, j) => (j === i ? { ...x, time: e.target.value } : x)))}
          />
        </div>
      ))}
      <div className="grid sm:grid-cols-2 gap-2">
        <input className="input min-h-[44px]" placeholder="Your name" value={name} onChange={(e) => setName(e.target.value)} />
        <input className="input min-h-[44px]" placeholder="Email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} />
        <input className="input min-h-[44px]" placeholder="Phone (optional)" value={phone} onChange={(e) => setPhone(e.target.value)} />
      </div>
      <textarea className="input min-h-[60px]" placeholder="Anything we should know?" value={message} onChange={(e) => setMessage(e.target.value)} />
      <label className="flex items-start gap-2 text-sm">
        <input type="checkbox" className="mt-1" checked={optIn} onChange={(e) => setOptIn(e.target.checked)} />
        <span>{optInText || "Send me news and offers by email. I can unsubscribe any time."}</span>
      </label>
      <div className="flex gap-2">
        <button className="btn-primary min-h-[44px]" disabled={busy} onClick={send}>
          {busy ? "Sending..." : "Send request"}
        </button>
        <button className="btn-secondary min-h-[44px]" onClick={() => setOpen(false)}>
          Cancel
        </button>
      </div>
    </div>
  );
}
