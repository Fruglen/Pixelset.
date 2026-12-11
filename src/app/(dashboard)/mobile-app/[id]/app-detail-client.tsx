"use client";

import { ownerThumb } from "@/lib/utils";
import Link from "next/link";
import QRCode from "qrcode";
import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { PxToggle } from "@/components/px-toggle";
import { ArrowLeftIcon, ChevronDownIcon, HeartIcon } from "@/components/icons";
import { ClientInstalls, type AppClient, type Contact } from "../client-installs";

type AppInfo = {
  id: string;
  slug: string;
  appName: string;
  accentColor: string;
  contactEmail: string;
  contactPhone: string;
  enabled: boolean;
  collectionId: string;
  collectionName: string;
  coverUrl: string;
};
type Photo = { id: string; url: string; filename: string };
type Tab = "photos" | "design" | "settings";

type CoverStyle = "full" | "third" | "none";
type Theme = "echo" | "spring" | "lark" | "sage";
type Design = { cover: CoverStyle; theme: Theme; grid: "vertical" | "horizontal"; color: "light" | "dark" };

const THEMES: { id: Theme; label: string; font: string; title: string }[] = [
  { id: "echo", label: "Echo", font: "font-serif uppercase tracking-[0.2em] text-center", title: "Echo" },
  { id: "spring", label: "Spring", font: "font-serif italic text-center", title: "Spring" },
  { id: "lark", label: "Lark", font: "font-sans uppercase tracking-[0.35em] text-center text-[11px]", title: "Lark" },
  { id: "sage", label: "Sage", font: "font-serif text-left", title: "Sage" },
];

// Not stored on MobileApp: these controls only drive the phone preview.
function LocalBadge() {
  return <span className="ml-2 text-[10px] uppercase tracking-wide text-neutral-400 border border-neutral-200 rounded px-1.5 py-0.5">Preview only</span>;
}

export default function AppDetailClient({
  app,
  photos,
  brandName,
  clients,
  contacts,
  initialTab,
}: {
  app: AppInfo;
  photos: Photo[];
  brandName: string;
  clients: AppClient[];
  contacts: Contact[];
  initialTab: Tab;
}) {
  const [tab, setTab] = useState<Tab>(initialTab);
  const [shareOpen, setShareOpen] = useState(false);
  const [design, setDesign] = useState<Design>({ cover: "full", theme: "echo", grid: "vertical", color: "light" });
  const [accent, setAccent] = useState(app.accentColor);

  function switchTab(t: Tab) {
    setTab(t);
    const url = new URL(window.location.href);
    if (t === "photos") url.searchParams.delete("tab");
    else url.searchParams.set("tab", t);
    window.history.replaceState(null, "", url.toString());
  }

  const TABS: { id: Tab; label: string }[] = [
    { id: "photos", label: "Photos" },
    { id: "design", label: "Design" },
    { id: "settings", label: "App Settings" },
  ];

  return (
    <div>
      <Link href="/mobile-app" className="inline-flex items-center gap-1.5 text-sm text-neutral-500 hover:text-neutral-800 mb-3">
        <ArrowLeftIcon className="h-4 w-4" /> Mobile Gallery Apps
      </Link>
      <div className="flex flex-wrap items-center gap-4 mb-4">
        <div className="min-w-0">
          <h1 className="text-2xl font-display truncate">{app.appName}</h1>
          <p className="text-xs text-neutral-400 mt-0.5">
            From client gallery{" "}
            <Link href={`/collections/${app.collectionId}`} className="underline hover:text-neutral-700">
              {app.collectionName}
            </Link>
          </p>
        </div>
        <div className="flex-1" />
        <PreviewMenu slug={app.slug} />
        <button className="btn-primary" onClick={() => setShareOpen(true)}>
          Share
        </button>
      </div>

      <div className="border-b border-neutral-200 flex gap-6 mb-6">
        {TABS.map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => switchTab(t.id)}
            className={`pb-3 text-sm border-b-2 transition-colors ${
              tab === t.id ? "border-brand-500 text-neutral-900 font-medium" : "border-transparent text-neutral-500 hover:text-neutral-700"
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {tab === "photos" && <PhotosTab app={app} photos={photos} />}
      {tab === "design" && (
        <DesignTab app={app} photos={photos} brandName={brandName} design={design} setDesign={setDesign} accent={accent} setAccent={setAccent} />
      )}
      {tab === "settings" && <SettingsTab app={app} />}

      {shareOpen && <ShareDialog app={app} clients={clients} contacts={contacts} onClose={() => setShareOpen(false)} />}
    </div>
  );
}

// ------------------------------------------------------------------ header bits

function PreviewMenu({ slug }: { slug: string }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const close = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, []);
  return (
    <div className="relative" ref={ref}>
      <button type="button" className="btn-secondary inline-flex items-center gap-1.5" aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        Preview <ChevronDownIcon className="h-3.5 w-3.5" />
      </button>
      {open && (
        <div role="menu" className="absolute right-0 mt-1 w-52 rounded-lg border border-neutral-200 bg-white shadow-lift py-1 z-30 text-sm">
          <a href={`/app/${slug}`} target="_blank" className="block px-4 py-2 hover:bg-neutral-50" onClick={() => setOpen(false)}>
            Open app in new tab ↗
          </a>
          <a
            href={`/app/${slug}`}
            className="block px-4 py-2 hover:bg-neutral-50"
            onClick={(e) => {
              e.preventDefault();
              setOpen(false);
              window.open(`/app/${slug}`, "pixora-app-preview", "width=400,height=820");
            }}
          >
            Preview in phone window
          </a>
        </div>
      )}
    </div>
  );
}

function ShareDialog({ app, clients, contacts, onClose }: { app: AppInfo; clients: AppClient[]; contacts: Contact[]; onClose: () => void }) {
  const [url, setUrl] = useState("");
  const [qr, setQr] = useState("");
  const [copied, setCopied] = useState("");

  useEffect(() => {
    const u = `${window.location.origin}/app/${app.slug}`;
    setUrl(u);
    QRCode.toDataURL(u, { width: 200, margin: 1 })
      .then(setQr)
      .catch(() => setQr(""));
  }, [app.slug]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  function copy(slug: string) {
    navigator.clipboard.writeText(`${window.location.origin}/app/${slug}`).then(() => {
      setCopied(slug);
      setTimeout(() => setCopied(""), 1500);
    });
  }

  return (
    <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div role="dialog" aria-modal="true" aria-labelledby="share-app-title" className="bg-white rounded-lg shadow-lift w-full max-w-lg p-8 max-h-[90vh] overflow-y-auto">
        <h2 id="share-app-title" className="text-center text-sm font-semibold tracking-[0.2em] text-neutral-900 mb-6">
          SHARE APP
        </h2>
        {!app.enabled && (
          <p className="text-xs text-amber-700 bg-amber-50 rounded p-2 mb-4">This app is unpublished, the link will not open until you publish it in App Settings.</p>
        )}
        <label className="label">App Link</label>
        <div className="flex gap-2">
          <input className="input font-mono text-xs" readOnly value={url} onFocus={(e) => e.currentTarget.select()} />
          <button type="button" className="btn-primary shrink-0" onClick={() => copy(app.slug)}>
            {copied === app.slug ? "Copied ✓" : "Copy"}
          </button>
        </div>
        <div className="flex items-center gap-4 mt-5">
          {qr ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={qr} alt="QR code for the app link" className="h-28 w-28 border border-neutral-200 rounded" />
          ) : null}
          <p className="text-xs text-neutral-500">
            Clients scan this code with their phone camera, then use &ldquo;Add to Home Screen&rdquo; to install the app with its icon.
          </p>
        </div>
        <div className="border-t border-neutral-100 mt-6 pt-4">
          <p className="text-sm font-medium text-neutral-900 mb-2">Personal client apps</p>
          <ClientInstalls appId={app.id} clients={clients} contacts={contacts} copy={copy} copied={copied} defaultOpen />
        </div>
        <div className="flex justify-end mt-6">
          <button type="button" className="btn-secondary" onClick={onClose}>
            Done
          </button>
        </div>
      </div>
    </div>
  );
}

// ------------------------------------------------------------------ Photos

function PhotosTab({ app, photos }: { app: AppInfo; photos: Photo[] }) {
  const [sort, setSort] = useState<"gallery" | "az" | "za">("gallery");
  const sorted = useMemo(() => {
    if (sort === "gallery") return photos;
    const s = [...photos].sort((a, b) => a.filename.localeCompare(b.filename, undefined, { numeric: true }));
    return sort === "az" ? s : s.reverse();
  }, [photos, sort]);

  return (
    <div>
      <div className="flex items-center gap-3 mb-4">
        <p className="text-sm text-neutral-500">
          {photos.length} photo{photos.length === 1 ? "" : "s"}
        </p>
        <div className="flex-1" />
        <label className="sr-only" htmlFor="app-photo-sort">
          Sort
        </label>
        <select id="app-photo-sort" className="input !w-auto !py-1.5 text-sm" value={sort} onChange={(e) => setSort(e.target.value as typeof sort)}>
          <option value="gallery">Sort: Gallery order</option>
          <option value="az">Sort: Name A to Z</option>
          <option value="za">Sort: Name Z to A</option>
        </select>
        <Link href={`/collections/${app.collectionId}`} className="btn-primary">
          + Add Photos
        </Link>
      </div>
      <p className="text-xs text-neutral-400 mb-4">
        The app shows the photos of the client gallery &ldquo;{app.collectionName}&rdquo;. Add, remove or reorder photos in the gallery and the app
        follows. Sorting here only changes this view.
      </p>
      {sorted.length === 0 ? (
        <div className="border border-dashed border-neutral-300 rounded-lg py-16 text-center text-sm text-neutral-500">
          No photos yet.{" "}
          <Link href={`/collections/${app.collectionId}`} className="text-brand-600 underline">
            Add photos to the gallery
          </Link>
        </div>
      ) : (
        <div className="grid grid-cols-3 sm:grid-cols-4 lg:grid-cols-6 gap-2">
          {sorted.map((p) => (
            <div key={p.id} className="aspect-square bg-neutral-100 rounded overflow-hidden" title={p.filename}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={ownerThumb(p)} alt={p.filename} loading="lazy" decoding="async" className="w-full h-full object-cover" />
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

// ------------------------------------------------------------------ Design

function Section({ title, open, onToggle, children }: { title: string; open: boolean; onToggle: () => void; children: React.ReactNode }) {
  return (
    <div className="border-b border-neutral-200">
      <button type="button" className="w-full flex items-center justify-between py-4 text-sm font-medium text-neutral-900" onClick={onToggle} aria-expanded={open}>
        {title}
        <ChevronDownIcon className={`h-4 w-4 text-neutral-400 transition-transform ${open ? "rotate-180" : ""}`} />
      </button>
      {open && <div className="pb-5">{children}</div>}
    </div>
  );
}

function Choice<T extends string>({ value, current, onPick, children }: { value: T; current: T; onPick: (v: T) => void; children: React.ReactNode }) {
  const on = value === current;
  return (
    <button
      type="button"
      onClick={() => onPick(value)}
      aria-pressed={on}
      className={`text-xs pb-1 border-b-2 transition-colors ${on ? "border-brand-500 text-neutral-900 font-medium" : "border-transparent text-neutral-500 hover:text-neutral-800"}`}
    >
      {children}
    </button>
  );
}

function DesignTab({
  app,
  photos,
  brandName,
  design,
  setDesign,
  accent,
  setAccent,
}: {
  app: AppInfo;
  photos: Photo[];
  brandName: string;
  design: Design;
  setDesign: React.Dispatch<React.SetStateAction<Design>>;
  accent: string;
  setAccent: (v: string) => void;
}) {
  const router = useRouter();
  const [open, setOpen] = useState<"cover" | "layout" | "icon">("cover");
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const set = <K extends keyof Design>(k: K, v: Design[K]) => setDesign((d) => ({ ...d, [k]: v }));
  const toggle = (s: typeof open) => setOpen((o) => (o === s ? o : s));

  async function saveAccent() {
    setMsg(null);
    const res = await fetch(`/api/mobile-apps/${app.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ accentColor: accent }),
    });
    const j = await res.json().catch(() => ({}));
    setMsg({ ok: res.ok, text: res.ok ? "Accent color saved" : j.error || "Could not save" });
    if (res.ok) router.refresh();
  }

  return (
    <div className="grid lg:grid-cols-[340px_1fr] gap-10">
      <div>
        <p className="text-xs text-neutral-500 mb-2">
          Cover style, theme, grid style, color theme and icon upload are previews only, Pixora does not store them on apps yet. The accent color is
          saved.
        </p>
        <Section title="Cover Style" open={open === "cover"} onToggle={() => toggle("cover")}>
          <p className="text-xs font-medium text-neutral-700 mb-2">
            Photo Cover
            <LocalBadge />
          </p>
          <div className="flex gap-5 mb-4">
            <Choice value="full" current={design.cover} onPick={(v) => set("cover", v)}>
              Full
            </Choice>
            <Choice value="third" current={design.cover} onPick={(v) => set("cover", v)}>
              Third
            </Choice>
            <Choice value="none" current={design.cover} onPick={(v) => set("cover", v)}>
              None
            </Choice>
          </div>
          <div className="flex gap-3 mb-5">
            <Link href={`/collections/${app.collectionId}`} className="btn-secondary !py-1 text-xs">
              Change photo
            </Link>
            <Link href={`/collections/${app.collectionId}/settings`} className="btn-secondary !py-1 text-xs">
              Set focal
            </Link>
          </div>
          <p className="text-xs font-medium text-neutral-700 mb-2">
            Theme
            <LocalBadge />
          </p>
          <div className="grid grid-cols-2 gap-2">
            {THEMES.map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => set("theme", t.id)}
                aria-pressed={design.theme === t.id}
                className={`rounded border px-3 py-4 text-sm ${design.theme === t.id ? "border-brand-500 ring-1 ring-brand-500" : "border-neutral-200 hover:border-neutral-400"}`}
              >
                <span className={`block ${t.font}`}>{t.label}</span>
              </button>
            ))}
          </div>
          <p className="text-xs text-neutral-400 mt-2">Each cover theme offers a unique font and layout.</p>
        </Section>

        <Section title="Photos Layout & Color" open={open === "layout"} onToggle={() => toggle("layout")}>
          <p className="text-xs font-medium text-neutral-700 mb-2">
            Grid Style
            <LocalBadge />
          </p>
          <div className="flex gap-5 mb-4">
            <Choice value="vertical" current={design.grid} onPick={(v) => set("grid", v)}>
              Vertical
            </Choice>
            <Choice value="horizontal" current={design.grid} onPick={(v) => set("grid", v)}>
              Horizontal
            </Choice>
          </div>
          <p className="text-xs font-medium text-neutral-700 mb-2">
            Color Theme
            <LocalBadge />
          </p>
          <div className="flex gap-5 mb-5">
            <Choice value="light" current={design.color} onPick={(v) => set("color", v)}>
              Light
            </Choice>
            <Choice value="dark" current={design.color} onPick={(v) => set("color", v)}>
              Dark
            </Choice>
          </div>
          <p className="text-xs font-medium text-neutral-700 mb-2">Accent Color</p>
          <div className="flex items-center gap-3">
            <input type="color" className="h-9 w-12 rounded border border-neutral-200 p-0.5" value={accent} onChange={(e) => setAccent(e.target.value)} aria-label="Accent color" />
            <span className="text-xs font-mono text-neutral-500">{accent}</span>
            <button type="button" className="btn-primary !py-1 text-xs" onClick={saveAccent} disabled={accent === app.accentColor}>
              Save
            </button>
          </div>
          {msg && <p className={`text-xs mt-2 ${msg.ok ? "text-emerald-600" : "text-red-600"}`}>{msg.text}</p>}
        </Section>

        <Section title="App Icon" open={open === "icon"} onToggle={() => toggle("icon")}>
          <p className="text-xs text-neutral-700 mb-3">Upload your app icon</p>
          <div className="flex items-center gap-4">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={`/api/app-icon/${app.slug}?size=160`} alt="Current app icon" className="h-16 w-16 rounded-2xl border border-neutral-200 object-cover" />
            <button type="button" className="btn-secondary text-xs" disabled title="Custom icon upload is not available yet">
              Upload Icon
            </button>
          </div>
          <p className="text-xs text-neutral-400 mt-2">Recommended size: 1024x1024px.</p>
          <p className="text-xs text-neutral-400 mt-1">
            Custom icon upload is not available yet. The icon is generated from the gallery cover photo (or a monogram in your accent color).
          </p>
        </Section>
      </div>

      <div className="flex flex-col sm:flex-row items-center sm:items-start justify-center gap-10 lg:sticky lg:top-40 self-start">
        <PhonePreview app={app} photos={photos} brandName={brandName} design={design} accent={accent} />
        <HomeScreenPreview app={app} />
      </div>
    </div>
  );
}

function PhonePreview({ app, photos, brandName, design, accent }: { app: AppInfo; photos: Photo[]; brandName: string; design: Design; accent: string }) {
  const dark = design.color === "dark";
  const theme = THEMES.find((t) => t.id === design.theme)!;
  const grid = photos.slice(0, 12);
  const coverH = design.cover === "full" ? "h-[440px]" : design.cover === "third" ? "h-[180px]" : "h-0";

  const title = (
    <div className={theme.font}>
      <p className={design.theme === "spring" ? "text-xl" : "text-base"}>{app.appName}</p>
      <p className="text-[9px] tracking-[0.2em] uppercase opacity-70 mt-1 not-italic">{brandName}</p>
    </div>
  );

  return (
    <div className="w-[260px] shrink-0">
      <div className="rounded-[36px] border-[10px] border-neutral-900 bg-neutral-900 shadow-lift overflow-hidden">
        <div className={`relative h-[520px] overflow-y-auto ${dark ? "bg-neutral-950 text-white" : "bg-white text-neutral-900"}`}>
          {design.cover !== "none" && (
            <div className={`relative ${coverH} w-full overflow-hidden`}>
              {app.coverUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={app.coverUrl} alt="" className="absolute inset-0 w-full h-full object-cover" />
              ) : (
                <div className="absolute inset-0" style={{ background: accent }} />
              )}
              {design.cover === "full" && (
                <div className={`absolute inset-0 bg-black/25 flex flex-col justify-end p-5 text-white ${design.theme === "sage" ? "items-start" : "items-center"}`}>
                  {title}
                  <span className="mt-3 text-[9px] tracking-[0.2em] uppercase border border-white/80 px-3 py-1">View Gallery</span>
                </div>
              )}
            </div>
          )}
          {design.cover !== "full" && <div className="px-4 pt-4 pb-2">{title}</div>}
          <div className="h-0.5 w-8 mx-auto my-2" style={{ background: accent }} />
          {design.grid === "vertical" ? (
            <div className="columns-2 gap-1 px-1 pb-14">
              {grid.map((p, i) => (
                // eslint-disable-next-line @next/next/no-img-element
                <img key={p.id} src={ownerThumb(p)} alt="" className={`w-full mb-1 object-cover ${i % 3 === 0 ? "aspect-[3/4]" : "aspect-square"}`} />
              ))}
            </div>
          ) : (
            <div className="space-y-1 px-1 pb-14">
              {grid.map((p) => (
                // eslint-disable-next-line @next/next/no-img-element
                <img key={p.id} src={ownerThumb(p)} alt="" className="w-full aspect-[3/2] object-cover" />
              ))}
            </div>
          )}
          {grid.length === 0 && <p className="text-[10px] text-center opacity-60 pb-16">Photos from the gallery appear here.</p>}
        </div>
        <div className={`h-11 flex items-center justify-around border-t ${dark ? "bg-neutral-950 border-neutral-800 text-neutral-300" : "bg-white border-neutral-100 text-neutral-500"}`}>
          <svg viewBox="0 0 20 20" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="1.6">
            <path d="M3 9.5 10 4l7 5.5V16a1 1 0 0 1-1 1h-3.5v-4.5h-5V17H4a1 1 0 0 1-1-1z" strokeLinejoin="round" />
          </svg>
          <HeartIcon className="h-4 w-4" />
          <svg viewBox="0 0 20 20" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="1.6">
            <path d="M17.5 2.5 2.5 9l6 2.5 2.5 6z" strokeLinejoin="round" />
          </svg>
          <svg viewBox="0 0 20 20" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="1.6">
            <circle cx="10" cy="7" r="3.2" />
            <path d="M4 17c.8-3 3.2-4.5 6-4.5s5.2 1.5 6 4.5" strokeLinecap="round" />
          </svg>
        </div>
      </div>
    </div>
  );
}

function HomeScreenPreview({ app }: { app: AppInfo }) {
  return (
    <div className="w-[150px] shrink-0 text-center">
      <div className="rounded-3xl bg-gradient-to-br from-sky-200 via-indigo-200 to-rose-200 p-5 grid grid-cols-2 gap-4">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={`/api/app-icon/${app.slug}?size=160`} alt="" className="h-12 w-12 rounded-xl object-cover shadow" />
        <div className="h-12 w-12 rounded-xl bg-white/50" />
        <div className="h-12 w-12 rounded-xl bg-white/50" />
        <div className="h-12 w-12 rounded-xl bg-white/50" />
      </div>
      <p className="text-xs text-neutral-500 mt-2 truncate">{app.appName}</p>
      <p className="text-[10px] text-neutral-400">Home screen icon</p>
    </div>
  );
}

// ------------------------------------------------------------------ App Settings

function Row({ label, children, hint }: { label: string; children: React.ReactNode; hint?: string }) {
  return (
    <div className="py-5 grid sm:grid-cols-[200px_1fr] gap-2 sm:gap-6 items-start">
      <p className="text-sm font-medium text-neutral-900 pt-2">{label}</p>
      <div>
        {children}
        {hint && <p className="text-xs text-neutral-400 mt-1">{hint}</p>}
      </div>
    </div>
  );
}

function SettingsTab({ app }: { app: AppInfo }) {
  const router = useRouter();
  const [appName, setAppName] = useState(app.appName);
  const [enabled, setEnabled] = useState(app.enabled);
  const [contactEmail, setContactEmail] = useState(app.contactEmail);
  const [contactPhone, setContactPhone] = useState(app.contactPhone);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  const dirty = appName !== app.appName || enabled !== app.enabled || contactEmail !== app.contactEmail || contactPhone !== app.contactPhone;

  async function save() {
    setMsg(null);
    if (!appName.trim()) return setMsg({ ok: false, text: "App Name cannot be empty" });
    setBusy(true);
    const res = await fetch(`/api/mobile-apps/${app.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ appName, enabled, contactEmail, contactPhone }),
    });
    const j = await res.json().catch(() => ({}));
    setBusy(false);
    setMsg({ ok: res.ok, text: res.ok ? "Saved" : j.error || "Could not save" });
    if (res.ok) router.refresh();
  }

  return (
    <div className="max-w-3xl">
      <div className="divide-y divide-neutral-100">
        <Row label="App Name">
          <input className="input" value={appName} onChange={(e) => setAppName(e.target.value)} />
        </Row>
        <Row label="Event Date" hint="Not available yet, event dates are not stored on apps in Pixora.">
          <input type="date" className="input" disabled aria-label="Event Date (not available)" />
        </Row>
        <Row label="Status">
          <div className="flex items-center gap-3 pt-1">
            <span className={`text-xs font-medium rounded-full px-2.5 py-1 ${enabled ? "bg-brand-50 text-brand-700" : "bg-neutral-100 text-neutral-600"}`}>
              {enabled ? "Published" : "Unpublished"}
            </span>
            <PxToggle checked={enabled} onChange={setEnabled} label="Published" />
          </div>
          <p className="text-xs text-neutral-400 mt-1">Unpublished apps and their client links stop opening.</p>
        </Row>
        <Row label="Contact Email" hint="Shown as a one-tap contact button in the app.">
          <input className="input" type="email" value={contactEmail} onChange={(e) => setContactEmail(e.target.value)} />
        </Row>
        <Row label="Contact Phone" hint="Optional, shown as a one-tap call button.">
          <input className="input" value={contactPhone} onChange={(e) => setContactPhone(e.target.value)} placeholder="+1 …" />
        </Row>
        <Row label="Call to Action" hint="Not available yet, a call to action button is not stored on apps in Pixora.">
          <div className="pt-1">
            <PxToggle checked={false} disabled label="Call to Action (not available)" />
          </div>
        </Row>
        <Row label="Button Label">
          <input className="input" disabled placeholder="Visit Website" aria-label="Button Label (not available)" />
        </Row>
        <Row label="Link URL">
          <input className="input" disabled placeholder="https://" aria-label="Link URL (not available)" />
        </Row>
      </div>
      <div className="flex items-center justify-end gap-3 border-t border-neutral-200 pt-5">
        {msg && <span className={`text-sm ${msg.ok ? "text-emerald-600" : "text-red-600"}`}>{msg.text}</span>}
        <button className="btn-primary" onClick={save} disabled={busy || !dirty}>
          {busy ? "Saving…" : "Save"}
        </button>
      </div>
    </div>
  );
}
