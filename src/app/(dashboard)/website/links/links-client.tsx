"use client";

/* eslint-disable @next/next/no-img-element */
import { useEffect, useState } from "react";
import { BIO_BUTTON_STYLES, BIO_THEMES, bioTheme, SOCIAL_KEYS, SOCIAL_LABELS, type BioLink, type SocialKey } from "@/lib/bio-links";
import { ImageUrlField } from "../design/site-options-client";

interface State {
  slug: string;
  title: string;
  bio: string;
  avatarUrl: string;
  theme: string;
  buttonStyle: string;
  links: BioLink[];
  socials: Partial<Record<SocialKey, string>>;
  published: boolean;
}

export function BioLinksEditor({ initial, exists, views, websiteSlug }: { initial: State; exists: boolean; views: number; websiteSlug: string }) {
  const [s, setS] = useState<State>(initial);
  const [saved, setSaved] = useState(exists);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const [err, setErr] = useState("");
  const [origin, setOrigin] = useState("");

  useEffect(() => {
    setOrigin(window.location.origin);
    if (!exists && websiteSlug) {
      setS((cur) => ({ ...cur, links: cur.links.map((l) => (l.url ? l : { ...l, url: `${window.location.origin}/site/${websiteSlug}` })) }));
    }
  }, [exists, websiteSlug]);

  const setLink = (i: number, patch: Partial<BioLink>) => setS({ ...s, links: s.links.map((l, j) => (j === i ? { ...l, ...patch } : l)) });
  const moveLink = (i: number, d: -1 | 1) => {
    const j = i + d;
    if (j < 0 || j >= s.links.length) return;
    const next = [...s.links];
    [next[i], next[j]] = [next[j], next[i]];
    setS({ ...s, links: next });
  };

  async function save() {
    setBusy(true);
    setErr("");
    setMsg("");
    const res = await fetch("/api/bio-links", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(s) });
    const data = await res.json().catch(() => ({}));
    setBusy(false);
    if (!res.ok) return setErr(data.error ?? "Could not save");
    setSaved(true);
    setS((cur) => ({ ...cur, slug: data.page.slug }));
    setMsg(s.published ? "Saved. Your link page is live." : "Saved. Your link page is switched off.");
  }

  const t = bioTheme(s.theme);
  const radius = s.buttonStyle === "pill" ? "9999px" : "2px";
  const url = `${origin}/links/${s.slug}`;

  return (
    <div className="grid lg:grid-cols-[1fr,320px] gap-8">
      <div className="space-y-5">
        <div className="card p-4 space-y-4">
          <div>
            <label className="label">Page address</label>
            <div className="flex items-center gap-1 flex-wrap">
              <span className="text-sm text-neutral-500">{origin || ""}/links/</span>
              <input className="input min-h-[44px] flex-1 min-w-[8rem]" value={s.slug} onChange={(e) => setS({ ...s, slug: e.target.value.toLowerCase() })} />
            </div>
            {saved && s.published ? (
              <p className="text-xs text-neutral-500 mt-1">
                Live at <a className="underline" href={`/links/${s.slug}`} target="_blank" rel="noreferrer">{url}</a> · {views} view{views === 1 ? "" : "s"}
              </p>
            ) : null}
          </div>
          <div className="grid sm:grid-cols-2 gap-4">
            <div>
              <label className="label">Name</label>
              <input className="input min-h-[44px]" maxLength={80} value={s.title} onChange={(e) => setS({ ...s, title: e.target.value })} />
            </div>
            <ImageUrlField label="Profile photo" value={s.avatarUrl} onChange={(avatarUrl) => setS({ ...s, avatarUrl })} previewClass="w-12 h-12" />
          </div>
          <div>
            <label className="label">Short bio</label>
            <textarea className="input" rows={2} maxLength={300} value={s.bio} onChange={(e) => setS({ ...s, bio: e.target.value })} />
          </div>
        </div>

        <div className="card p-4">
          <div className="flex items-center justify-between mb-3">
            <p className="text-sm font-medium">Links</p>
            <button className="btn-secondary min-h-[44px] text-xs" disabled={s.links.length >= 20} onClick={() => setS({ ...s, links: [...s.links, { label: "", url: "" }] })}>
              + Add link
            </button>
          </div>
          {s.links.length === 0 ? <p className="text-sm text-neutral-500">Add your website, booking page, latest gallery or a print sale.</p> : null}
          <ul className="space-y-3" data-bio-links>
            {s.links.map((l, i) => (
              <li key={i} className="border border-neutral-200 rounded-md p-3 flex flex-col sm:flex-row gap-2">
                <input className="input min-h-[44px] sm:w-48" placeholder="Button text" value={l.label} onChange={(e) => setLink(i, { label: e.target.value })} />
                <input className="input min-h-[44px] flex-1" placeholder="https://, an email or tel:+1…" value={l.url} onChange={(e) => setLink(i, { url: e.target.value })} />
                <div className="flex">
                  <button className="w-11 h-11 text-neutral-500 disabled:opacity-30" aria-label="Move link up" disabled={i === 0} onClick={() => moveLink(i, -1)}>▲</button>
                  <button className="w-11 h-11 text-neutral-500 disabled:opacity-30" aria-label="Move link down" disabled={i === s.links.length - 1} onClick={() => moveLink(i, 1)}>▼</button>
                  <button className="w-11 h-11 text-neutral-400 hover:text-red-600" aria-label="Remove link" onClick={() => setS({ ...s, links: s.links.filter((_, j) => j !== i) })}>✕</button>
                </div>
              </li>
            ))}
          </ul>
          <p className="text-xs text-neutral-400 mt-2">Links without text or a valid address are left out when you save.</p>
        </div>

        <div className="card p-4">
          <p className="text-sm font-medium mb-3">Social profiles</p>
          <div className="grid sm:grid-cols-2 gap-3">
            {SOCIAL_KEYS.map((k) => (
              <div key={k}>
                <label className="label">{SOCIAL_LABELS[k]}</label>
                <input
                  className="input min-h-[44px]"
                  placeholder={k === "email" ? "you@studio.com" : "@handle or https://…"}
                  value={s.socials[k] ?? ""}
                  onChange={(e) => setS({ ...s, socials: { ...s.socials, [k]: e.target.value } })}
                />
              </div>
            ))}
          </div>
        </div>

        <div className="card p-4 space-y-4">
          <div>
            <p className="label">Colours</p>
            <div className="flex flex-wrap gap-2">
              {BIO_THEMES.map((th) => (
                <button
                  key={th.id}
                  onClick={() => setS({ ...s, theme: th.id })}
                  className={`min-h-[44px] px-3 rounded-md border text-sm flex items-center gap-2 ${s.theme === th.id ? "border-neutral-900 ring-1 ring-neutral-900" : "border-neutral-200"}`}
                >
                  <span className="w-5 h-5 rounded-full border border-neutral-200" style={{ background: th.bg }} />
                  <span className="w-5 h-5 rounded-full -ml-3 border border-neutral-200" style={{ background: th.btnBg }} />
                  {th.name}
                </button>
              ))}
            </div>
          </div>
          <div>
            <p className="label">Buttons</p>
            <div className="flex flex-wrap gap-2">
              {BIO_BUTTON_STYLES.map((b) => (
                <button key={b.id} onClick={() => setS({ ...s, buttonStyle: b.id })} className={`min-h-[44px] px-4 rounded-md border text-sm ${s.buttonStyle === b.id ? "border-neutral-900 ring-1 ring-neutral-900" : "border-neutral-200"}`}>
                  {b.name}
                </button>
              ))}
            </div>
          </div>
          <label className="flex items-center gap-3 min-h-[44px] cursor-pointer">
            <input type="checkbox" className="w-5 h-5" checked={s.published} onChange={(e) => setS({ ...s, published: e.target.checked })} />
            <span className="text-sm">Page is live</span>
          </label>
        </div>

        <div className="flex items-center gap-3 flex-wrap">
          <button className="btn-primary min-h-[44px]" disabled={busy} onClick={save}>{busy ? "Saving…" : saved ? "Save changes" : "Create link page"}</button>
          {msg ? <p className="text-sm text-emerald-700">{msg}</p> : null}
          {err ? <p className="text-sm text-red-600">{err}</p> : null}
        </div>
      </div>

      <div>
        <p className="text-xs uppercase tracking-wider text-neutral-500 mb-2">Preview</p>
        <div className="rounded-[28px] border-8 border-neutral-900 overflow-hidden lg:sticky lg:top-4" style={{ background: t.bg, color: t.text }}>
          <div className="px-5 py-8 min-h-[480px] flex flex-col items-center text-center">
            {s.avatarUrl ? <img src={s.avatarUrl} alt="" className="w-16 h-16 rounded-full object-cover mb-3" /> : null}
            <p className="font-medium">{s.title || "Your name"}</p>
            {s.bio ? <p className="text-xs mt-1" style={{ color: t.sub }}>{s.bio}</p> : null}
            <div className="w-full mt-5 space-y-2">
              {s.links.filter((l) => l.label).map((l, i) => (
                <div
                  key={i}
                  className="py-2.5 text-xs font-medium"
                  style={s.buttonStyle === "outline" ? { border: `1.5px solid ${t.text}`, borderRadius: radius } : { background: t.btnBg, color: t.btnText, borderRadius: radius }}
                >
                  {l.label}
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
