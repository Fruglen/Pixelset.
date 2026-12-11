"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { GalleryHomeView, type HomeCollection } from "@/components/gallery-home-view";
import { PxToggle } from "@/components/px-toggle";

type Initial = {
  enabled: boolean;
  slug: string;
  title: string;
  businessName: string;
  about: string;
  email: string;
  phone: string;
  address: string;
};
type Coll = HomeCollection & { status: string; expired: boolean; show: boolean };
type SectionId = "cover" | "collections" | "about" | "contact" | "footer" | "options";

function Panel({ id, title, open, onToggle, children }: { id: SectionId; title: string; open: boolean; onToggle: (id: SectionId) => void; children: React.ReactNode }) {
  return (
    <div className="border-b border-neutral-200">
      <button className="w-full flex items-center justify-between px-5 py-4 text-sm font-medium text-neutral-900" onClick={() => onToggle(id)}>
        {title}
        <span className={`text-neutral-400 transition-transform ${open ? "rotate-180" : ""}`}>⌄</span>
      </button>
      {open && <div className="px-5 pb-5 space-y-4">{children}</div>}
    </div>
  );
}

function Field({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <div>
      <label className="block text-xs font-medium text-neutral-600 mb-1">{label}</label>
      {children}
      {hint ? <p className="text-[11px] text-neutral-400 mt-1">{hint}</p> : null}
    </div>
  );
}

export default function HomepageClient({ initial, logoUrl, collections, options }: { initial: Initial; logoUrl: string; collections: Coll[]; options?: React.ReactNode }) {
  const router = useRouter();
  const [v, setV] = useState(initial);
  const [show, setShow] = useState<Record<string, boolean>>(() => Object.fromEntries(collections.map((c) => [c.id, c.show])));
  const [open, setOpen] = useState<SectionId | null>("cover");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const toggle = (id: SectionId) => setOpen(open === id ? null : id);
  const set = (k: keyof Initial) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setV({ ...v, [k]: e.target.value });

  const visible = useMemo(() => collections.filter((c) => show[c.id] && c.status === "PUBLISHED" && !c.expired), [collections, show]);
  const dirty = JSON.stringify(v) !== JSON.stringify(initial) || collections.some((c) => c.show !== show[c.id]);

  async function publish() {
    setBusy(true);
    setMsg(null);
    const results = await Promise.all([
      fetch("/api/account", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ galleryHomeSlug: v.enabled ? v.slug : "", galleryHomeTitle: v.title, businessName: v.businessName }),
      }),
      fetch("/api/studio/profile", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ homepageAbout: v.about, businessEmail: v.email, businessPhone: v.phone, businessAddress: v.address }),
      }),
      ...collections
        .filter((c) => c.show !== show[c.id])
        .map((c) =>
          fetch(`/api/collections/${c.id}`, {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ showOnHomepage: show[c.id] }),
          })
        ),
    ]);
    setBusy(false);
    const bad = results.find((r) => !r.ok);
    const err = bad ? ((await bad.json().catch(() => ({}))) as { error?: string }).error : "";
    setMsg({ ok: !bad, text: bad ? err || "Could not publish" : "Changes published" });
    if (!bad) router.refresh();
  }

  const liveUrl = initial.enabled && initial.slug ? `/gh/${initial.slug}` : "";

  return (
    // Mobile fix 2026-12-10: the negative margin matches the shell padding at
    // each breakpoint (p-4 / p-6 / p-8); a fixed -m-8 overflowed the viewport
    // on phones. The panel + preview stack below lg and the page scrolls
    // normally there instead of being pinned to one screen height.
    <div className="-m-4 sm:-m-6 md:-m-8 flex flex-col lg:h-screen min-h-[640px]">
      <div className="flex flex-wrap items-center justify-between gap-3 px-4 sm:px-6 py-3 border-b border-neutral-200 bg-white">
        <h1 className="text-lg font-semibold text-neutral-900">Homepage</h1>
        <div className="flex flex-wrap items-center gap-2">
          {msg && <span className={`text-sm ${msg.ok ? "text-emerald-600" : "text-red-600"}`}>{msg.text}</span>}
          {liveUrl ? (
            <a href={liveUrl} target="_blank" rel="noreferrer" className="btn-secondary">
              Preview
            </a>
          ) : (
            <button className="btn-secondary opacity-60 cursor-not-allowed" disabled title="Set a homepage address and publish first">
              Preview
            </button>
          )}
          <button className="btn-primary" onClick={publish} disabled={busy || !dirty}>
            {busy ? "Publishing…" : "Publish Changes"}
          </button>
          <Link href="/collections/settings" className="h-9 w-9 grid place-items-center rounded border border-neutral-200 text-neutral-500 hover:text-neutral-900" aria-label="Settings">
            <svg className="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8}>
              <circle cx="12" cy="12" r="3" />
              <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06A1.65 1.65 0 0 0 4.68 15a1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06A1.65 1.65 0 0 0 9 4.68a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06A1.65 1.65 0 0 0 19.4 9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" />
            </svg>
          </Link>
        </div>
      </div>

      <div className="flex flex-col lg:flex-row flex-1 min-h-0">
        <aside className="w-full lg:w-80 shrink-0 border-b lg:border-b-0 lg:border-r border-neutral-200 bg-white lg:overflow-y-auto">
          <Panel id="cover" title="Cover" open={open === "cover"} onToggle={toggle}>
            <div className="flex items-center justify-between">
              <span className="text-sm text-neutral-900">Homepage enabled</span>
              <PxToggle checked={v.enabled} onChange={(on) => setV({ ...v, enabled: on })} label="Homepage enabled" />
            </div>
            <Field label="Homepage Address" hint={`Your homepage lives at /gh/${v.slug || "your-studio"}`}>
              <div className="flex items-center gap-1">
                <span className="text-sm text-neutral-400">/gh/</span>
                <input
                  className="input"
                  value={v.slug}
                  disabled={!v.enabled}
                  placeholder="your-studio"
                  onChange={(e) => setV({ ...v, slug: e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, "") })}
                />
              </div>
            </Field>
            <Field label="Title" hint="Shown above the cover collection's name.">
              <input className="input" value={v.title} placeholder="Client Galleries" onChange={set("title")} />
            </Field>
            <p className="text-xs text-neutral-500">
              The cover shows the first collection in your homepage list. Logo: {logoUrl ? "your business logo" : "none yet"} (
              <Link href="/collections/settings?tab=branding" className="underline">
                Branding
              </Link>
              ).
            </p>
          </Panel>
          <Panel id="collections" title="Collections" open={open === "collections"} onToggle={toggle}>
            <p className="text-xs text-neutral-500">Published collections you tick appear on your homepage.</p>
            {collections.length === 0 ? (
              <p className="text-sm text-neutral-500">No collections yet.</p>
            ) : (
              <ul className="space-y-2">
                {collections.map((c) => (
                  <li key={c.id} className="flex items-center justify-between gap-2 text-sm">
                    <label className="flex items-center gap-2 min-w-0">
                      <input type="checkbox" checked={!!show[c.id]} onChange={(e) => setShow({ ...show, [c.id]: e.target.checked })} />
                      <span className="truncate">{c.name}</span>
                    </label>
                    <span className="text-[11px] text-neutral-400 shrink-0">{c.expired ? "expired" : c.status.toLowerCase()}</span>
                  </li>
                ))}
              </ul>
            )}
          </Panel>
          {options ? (
            <Panel id="options" title="Password, order and details" open={open === "options"} onToggle={toggle}>
              {options}
            </Panel>
          ) : null}
          <Panel id="about" title="About" open={open === "about"} onToggle={toggle}>
            <Field label="About Text" hint="Shown on your gallery homepage only. Your booking page has its own welcome text.">
              <textarea className="input h-32" value={v.about} onChange={set("about")} />
            </Field>
          </Panel>
          <Panel id="contact" title="Contact" open={open === "contact"} onToggle={toggle}>
            <Field label="Email">
              <input className="input" value={v.email} onChange={set("email")} />
            </Field>
            <Field label="Phone">
              <input className="input" value={v.phone} onChange={set("phone")} />
            </Field>
            <Field label="Address">
              <textarea className="input h-20" value={v.address} onChange={set("address")} />
            </Field>
          </Panel>
          <Panel id="footer" title="Footer" open={open === "footer"} onToggle={toggle}>
            <Field label="Business Name" hint="Footer reads © year and this name.">
              <input className="input" value={v.businessName} onChange={set("businessName")} />
            </Field>
          </Panel>
        </aside>

        <div className="flex-1 min-w-0 bg-neutral-100 lg:overflow-y-auto p-3 sm:p-6">
          <div className="max-w-5xl mx-auto shadow-sm border border-neutral-200">
            <GalleryHomeView
              interactive={false}
              data={{
                businessName: v.businessName,
                title: v.title,
                logoUrl,
                collections: visible,
                about: v.about,
                contact: { email: v.email, phone: v.phone, address: v.address },
                year: new Date().getFullYear(),
              }}
            />
          </div>
        </div>
      </div>
    </div>
  );
}
