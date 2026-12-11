"use client";

import { useEffect, useState } from "react";
import QRCode from "qrcode";

type V = { enabled: boolean; slug: string; title: string; message: string };

export default function SignupPageClient({ initial, base, joined }: { initial: V; base: string; joined: number }) {
  const [v, setV] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [qr, setQr] = useState("");
  const [copied, setCopied] = useState(false);
  const link = v.slug ? `${base}${v.slug}` : "";

  useEffect(() => {
    if (!link || !v.enabled) return setQr("");
    QRCode.toDataURL(link, { width: 480, margin: 2 })
      .then(setQr)
      .catch(() => setQr(""));
  }, [link, v.enabled]);

  async function save(patch: Partial<V> = {}) {
    const next = { ...v, ...patch };
    setBusy(true);
    setMsg(null);
    const res = await fetch("/api/marketing/signup", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(next) });
    const d = await res.json().catch(() => ({}));
    setBusy(false);
    if (!res.ok) return setMsg({ ok: false, text: d.error || "Could not save" });
    setV({ enabled: d.enabled, slug: d.slug, title: d.title, message: d.message });
    setMsg({ ok: true, text: "Saved" });
  }

  return (
    <div className="max-w-2xl">
      <h1 className="text-2xl font-semibold text-neutral-900 mb-1">Sign-up page</h1>
      <p className="text-sm text-neutral-500 mb-6">
        A page of your own where anyone can join your email list. Share the link, or print the QR code for an event, a market stall or your studio wall.
        {joined > 0 ? ` ${joined} ${joined === 1 ? "person has" : "people have"} joined this way.` : ""}
      </p>

      <div className="card p-5 space-y-4">
        <label className="flex items-start gap-3 cursor-pointer">
          <input type="checkbox" className="mt-0.5 h-5 w-5 accent-brand-600" checked={v.enabled} onChange={(e) => save({ enabled: e.target.checked })} data-testid="signup-enabled" />
          <span>
            <span className="text-sm font-medium block">Turn the sign-up page on</span>
            <span className="text-xs text-neutral-500 block">When off, the link shows a “not found” page.</span>
          </span>
        </label>
        <div>
          <label className="label">Page address</label>
          <div className="flex items-center gap-2">
            <span className="text-xs text-neutral-500 hidden sm:inline truncate max-w-[14rem]">{base}</span>
            <input className="input" value={v.slug} onChange={(e) => setV({ ...v, slug: e.target.value })} placeholder="your-studio" />
          </div>
        </div>
        <div>
          <label className="label">Heading</label>
          <input className="input" value={v.title} onChange={(e) => setV({ ...v, title: e.target.value })} placeholder="Stay in touch" />
        </div>
        <div>
          <label className="label">Message</label>
          <textarea className="input" rows={3} value={v.message} onChange={(e) => setV({ ...v, message: e.target.value })} placeholder="Be the first to hear about new sessions and offers." />
        </div>
        <div className="flex items-center gap-3">
          <button className="btn-primary min-h-[44px]" onClick={() => save()} disabled={busy}>
            {busy ? "Saving…" : "Save"}
          </button>
          {msg && <span className={`text-xs ${msg.ok ? "text-emerald-600" : "text-red-600"}`}>{msg.text}</span>}
        </div>
      </div>

      {v.enabled && link && (
        <div className="card p-5 mt-5" data-testid="signup-share">
          <p className="label">Your link</p>
          <div className="flex flex-wrap items-center gap-2">
            <a href={link} target="_blank" rel="noreferrer" className="text-sm underline break-all" data-testid="signup-link">
              {link}
            </a>
            <button
              className="btn-secondary !py-1.5 text-xs min-h-[36px]"
              onClick={async () => {
                await navigator.clipboard.writeText(link).catch(() => undefined);
                setCopied(true);
                setTimeout(() => setCopied(false), 1500);
              }}
            >
              {copied ? "Copied!" : "Copy link"}
            </button>
          </div>
          {qr && (
            <div className="mt-4 flex flex-wrap items-end gap-4">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={qr} alt="QR code for your sign-up page" className="h-40 w-40 border border-neutral-200 rounded" />
              <a href={qr} download="sign-up-qr.png" className="btn-secondary min-h-[44px] inline-flex items-center">
                Download QR code
              </a>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
