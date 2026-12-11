"use client";

import { useState } from "react";
import { usePathname } from "next/navigation";
import { ChatIcon } from "@/components/icons";
import { SUPPORT_TOPICS } from "@/lib/support";
import { howToFor } from "@/lib/page-howto";

// Fix batch 2026-11-20: dashboard support bubble. Opens a short message form;
// the message lands in the site owner's support inbox inside the app.
// Complaint fix 2: it now opens with a short how-to for the page you are on,
// and promises a same-day reply from a real person. A copy of every message
// goes to the support address (SUPPORT_EMAIL).
export function SupportBubble({ email, supportEmail = "" }: { email: string; supportEmail?: string }) {
  const pathname = usePathname();
  const howTo = howToFor(pathname || "/");
  const [open, setOpen] = useState(false);
  const [topic, setTopic] = useState("GENERAL");
  const [body, setBody] = useState("");
  const [busy, setBusy] = useState(false);
  const [sentTo, setSentTo] = useState("");
  const [error, setError] = useState("");

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    const res = await fetch("/api/support", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ topic, body, page: pathname }),
    });
    const d = await res.json().catch(() => ({}));
    setBusy(false);
    if (!res.ok) {
      setError(d.error || "Your message could not be sent, please try again");
      return;
    }
    setSentTo(d.replyTo || email);
    setBody("");
  }

  return (
    <div className="fixed bottom-[84px] md:bottom-4 right-4 z-40 print:hidden">
      {open ? (
        <div className="mb-3 w-[min(22rem,calc(100vw-2rem))] rounded-xl border border-neutral-200 bg-white shadow-lift p-4" role="dialog" aria-label="Help and support" data-testid="support-panel">
          <div className="flex items-center justify-between mb-2">
            <p className="font-display text-lg">Help</p>
            <button className="text-sm text-neutral-500 hover:text-neutral-800 min-h-[44px] px-2" onClick={() => setOpen(false)} aria-label="Close help">
              Close
            </button>
          </div>
          <div className="mb-3 border-b border-neutral-200 pb-3" data-testid="page-howto">
            <p className="text-[11px] uppercase tracking-widest text-neutral-500">On this page</p>
            <p className="font-medium text-sm mt-0.5">{howTo.title}</p>
            <ol className="mt-1.5 space-y-1 text-sm text-neutral-700 list-decimal pl-5">
              {howTo.steps.map((s, i) => (
                <li key={i}>{s}</li>
              ))}
            </ol>
            {howTo.guide && (
              <a href={`/help#${howTo.guide}`} className="inline-block mt-1.5 text-sm underline min-h-[44px] leading-[44px]">
                Read the full guide
              </a>
            )}
          </div>
          {sentTo ? (
            <div className="space-y-3">
              <p className="text-sm text-neutral-700">
                Thanks, your message reached us. A real person will reply by email to <strong>{sentTo}</strong> today.
              </p>
              <button className="btn-secondary w-full" onClick={() => setSentTo("")}>
                Send another message
              </button>
            </div>
          ) : (
            <form onSubmit={submit} className="space-y-3">
              <p className="text-xs text-neutral-500">
                Still stuck? Ask us anything. A real person reads every message and replies the same day, by email to {email}.
                {supportEmail ? <> You can also email <a href={`mailto:${supportEmail}`} className="underline">{supportEmail}</a>.</> : null}
              </p>
              <select className="input" value={topic} onChange={(e) => setTopic(e.target.value)} aria-label="Topic">
                {SUPPORT_TOPICS.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.label}
                  </option>
                ))}
              </select>
              <textarea
                className="input min-h-[7rem]"
                placeholder="How can we help?"
                value={body}
                onChange={(e) => setBody(e.target.value)}
                required
                minLength={5}
                aria-label="Message"
              />
              {error ? <p className="text-sm text-red-600">{error}</p> : null}
              <button className="btn-primary w-full" disabled={busy || body.trim().length < 5}>
                {busy ? "Sending..." : "Send message"}
              </button>
            </form>
          )}
        </div>
      ) : null}
      <div className="flex justify-end">
        <button
          onClick={() => setOpen((o) => !o)}
          className="flex items-center gap-2 rounded bg-ink text-white px-4 py-3 shadow-lift hover:bg-neutral-700 transition-colors"
          aria-expanded={open}
          data-testid="support-bubble"
        >
          <ChatIcon className="h-5 w-5" />
          <span className="text-sm font-medium">Help</span>
        </button>
      </div>
    </div>
  );
}
