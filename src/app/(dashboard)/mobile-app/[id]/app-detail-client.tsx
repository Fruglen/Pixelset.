"use client";

import { ownerThumb } from "@/lib/utils";
import Link from "next/link";
import QRCode from "qrcode";
import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { PxToggle } from "@/components/px-toggle";
import { ArrowLeftIcon, ChevronDownIcon, HeartIcon } from "@/components/icons";
import { ClientInstalls, type AppClient, type Contact } from "../client-installs";
import { SocialIcon } from "@/app/app/[slug]/app-experience";
import {
  APP_COVER_STYLES,
  APP_FONT_STYLES,
  APP_LAYOUTS,
  APP_THEMES,
  CTA_LABEL_MAX,
  FONT_TOKENS,
  MAX_APP_PHOTOS,
  SOCIAL_KEYS,
  SOCIAL_LABELS,
  THEME_TOKENS,
  dnsRecordFor,
  normalizeSocialLink,
  validateAppDomain,
  validateCta,
  type AppCoverStyle,
  type AppDesign,
  type AppFontStyle,
  type AppLayout,
  type AppTheme,
  type SocialKey,
  type SocialLinks,
} from "@/lib/mobile-app-design";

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
  galleryCoverId: string;
};
type Photo = { id: string; url: string; filename: string; setId?: string };
type PhotoSet = { id: string; name: string };
type Tab = "photos" | "design" | "settings";
type Msg = { ok: boolean; text: string } | null;

async function patchApp(id: string, body: Record<string, unknown>): Promise<{ ok: boolean; error?: string }> {
  const res = await fetch(`/api/mobile-apps/${id}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const j = await res.json().catch(() => ({}));
  return { ok: res.ok, error: j.error };
}

function SaveBar({ msg, busy, dirty, onSave, label = "Save" }: { msg: Msg; busy: boolean; dirty: boolean; onSave: () => void; label?: string }) {
  return (
    <div className="sticky bottom-0 z-20 -mx-4 sm:mx-0 bg-white/95 backdrop-blur border-t border-neutral-200 px-4 sm:px-0 py-3 flex items-center justify-end gap-3">
      {msg && <span className={`text-sm ${msg.ok ? "text-emerald-600" : "text-red-600"}`} role="status">{msg.text}</span>}
      {!msg && dirty && <span className="text-xs text-neutral-500">Unsaved changes</span>}
      <button className="btn-primary min-h-[44px]" onClick={onSave} disabled={busy || !dirty}>
        {busy ? "Saving…" : label}
      </button>
    </div>
  );
}

export default function AppDetailClient({
  app,
  settings,
  sets,
  photos,
  brandName,
  brandLogoUrl,
  canRemoveBranding,
  canUseDomain,
  cnameTarget,
  rootDomain,
  importableSocial,
  clients,
  contacts,
  initialTab,
}: {
  app: AppInfo;
  settings: AppDesign;
  sets: PhotoSet[];
  photos: Photo[];
  brandName: string;
  brandLogoUrl: string;
  canRemoveBranding: boolean;
  canUseDomain: boolean;
  cnameTarget: string;
  rootDomain: string;
  importableSocial: Partial<Record<SocialKey, string>>;
  clients: AppClient[];
  contacts: Contact[];
  initialTab: Tab;
}) {
  const [tab, setTab] = useState<Tab>(initialTab);
  const [shareOpen, setShareOpen] = useState(false);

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
      <Link href="/mobile-app" className="inline-flex min-h-[44px] items-center gap-1.5 text-sm text-neutral-500 hover:text-neutral-800 mb-1">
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
        <button className="btn-primary min-h-[44px]" onClick={() => setShareOpen(true)}>
          Share
        </button>
      </div>

      <div className="border-b border-neutral-200 flex gap-6 mb-6 overflow-x-auto">
        {TABS.map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => switchTab(t.id)}
            className={`min-h-[44px] whitespace-nowrap pb-2 text-sm border-b-2 transition-colors ${
              tab === t.id ? "border-brand-500 text-neutral-900 font-medium" : "border-transparent text-neutral-500 hover:text-neutral-700"
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {tab === "photos" && <PhotosTab app={app} photos={photos} sets={sets} initialIds={settings.photoIds} />}
      {tab === "design" && <DesignTab app={app} photos={photos} settings={settings} brandName={brandName} brandLogoUrl={brandLogoUrl} />}
      {tab === "settings" && (
        <SettingsTab
          app={app}
          settings={settings}
          canRemoveBranding={canRemoveBranding}
          canUseDomain={canUseDomain}
          cnameTarget={cnameTarget}
          rootDomain={rootDomain}
          importableSocial={importableSocial}
        />
      )}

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

// ------------------------------------------------------------------ Photos (A02)

function PhotosTab({ app, photos, sets, initialIds }: { app: AppInfo; photos: Photo[]; sets: PhotoSet[]; initialIds: string[] | null }) {
  const router = useRouter();
  const byId = useMemo(() => new Map(photos.map((p) => [p.id, p])), [photos]);
  // Ids of photos since deleted or made private drop out here, so a save never fails on them.
  const start = useMemo(() => (initialIds ?? []).filter((id) => byId.has(id)), [initialIds, byId]);
  const [mode, setMode] = useState<"all" | "pick">(initialIds ? "pick" : "all");
  const [chosen, setChosen] = useState<string[]>(start);
  const [setFilter, setSetFilter] = useState("all");
  const [view, setView] = useState<"pick" | "order">("pick");
  const [msg, setMsg] = useState<Msg>(null);
  const [busy, setBusy] = useState(false);

  const chosenIndex = useMemo(() => new Map(chosen.map((id, i) => [id, i])), [chosen]);
  const shown = setFilter === "all" ? photos : photos.filter((p) => p.setId === setFilter);
  const full = chosen.length >= MAX_APP_PHOTOS;
  const dirty = mode !== (initialIds ? "pick" : "all") || (mode === "pick" && JSON.stringify(chosen) !== JSON.stringify(start));
  const wholeCount = Math.min(photos.length, MAX_APP_PHOTOS);

  function toggle(id: string) {
    setMsg(null);
    setChosen((c) => {
      if (c.includes(id)) return c.filter((x) => x !== id);
      if (c.length >= MAX_APP_PHOTOS) {
        setMsg({ ok: false, text: `An app holds up to ${MAX_APP_PHOTOS} photos. Remove one to add another.` });
        return c;
      }
      return [...c, id];
    });
  }
  function addShown() {
    setMsg(null);
    setChosen((c) => {
      const room = MAX_APP_PHOTOS - c.length;
      const add = shown.map((p) => p.id).filter((id) => !c.includes(id));
      if (add.length > room) setMsg({ ok: false, text: `Added ${room} photos, the app is now full at ${MAX_APP_PHOTOS}.` });
      return [...c, ...add.slice(0, Math.max(0, room))];
    });
  }
  function move(i: number, d: -1 | 1) {
    setChosen((c) => {
      const j = i + d;
      if (j < 0 || j >= c.length) return c;
      const n = [...c];
      [n[i], n[j]] = [n[j], n[i]];
      return n;
    });
  }
  function sortChosen(by: "gallery" | "name") {
    const pos = new Map(photos.map((p, i) => [p.id, i]));
    setChosen((c) =>
      [...c].sort((a, b) =>
        by === "gallery"
          ? (pos.get(a) ?? 0) - (pos.get(b) ?? 0)
          : (byId.get(a)?.filename ?? "").localeCompare(byId.get(b)?.filename ?? "", undefined, { numeric: true })
      )
    );
  }

  async function save() {
    setMsg(null);
    if (mode === "pick" && chosen.length === 0) return setMsg({ ok: false, text: "Choose at least one photo, or show the whole gallery." });
    setBusy(true);
    const r = await patchApp(app.id, { photoIds: mode === "all" ? null : chosen });
    setBusy(false);
    setMsg({ ok: r.ok, text: r.ok ? "Saved. The app now shows these photos." : r.error || "Could not save" });
    if (r.ok) router.refresh();
  }

  return (
    <div>
      <div className="grid sm:grid-cols-2 gap-2 mb-4" role="radiogroup" aria-label="Which photos the app shows">
        <button
          type="button"
          role="radio"
          aria-checked={mode === "all"}
          onClick={() => setMode("all")}
          className={`min-h-[44px] rounded-lg border p-3 text-left ${mode === "all" ? "border-brand-500 ring-1 ring-brand-500" : "border-neutral-200 hover:border-neutral-400"}`}
        >
          <span className="block text-sm font-medium text-neutral-900">Whole gallery</span>
          <span className="block text-xs text-neutral-500">Follows the gallery order, first {MAX_APP_PHOTOS} photos</span>
        </button>
        <button
          type="button"
          role="radio"
          aria-checked={mode === "pick"}
          onClick={() => setMode("pick")}
          className={`min-h-[44px] rounded-lg border p-3 text-left ${mode === "pick" ? "border-brand-500 ring-1 ring-brand-500" : "border-neutral-200 hover:border-neutral-400"}`}
        >
          <span className="block text-sm font-medium text-neutral-900">Choose photos</span>
          <span className="block text-xs text-neutral-500">Your best {MAX_APP_PHOTOS} or fewer, in the order you set</span>
        </button>
      </div>

      {/* running count */}
      <div className="card p-3 mb-4" aria-live="polite">
        {mode === "all" ? (
          <p className="text-sm text-neutral-700" data-photo-count={wholeCount}>
            The app shows <strong>{wholeCount}</strong> of {photos.length} photo{photos.length === 1 ? "" : "s"}
            {photos.length > MAX_APP_PHOTOS && <span className="text-amber-700"> (only the first {MAX_APP_PHOTOS} fit; choose photos to pick which)</span>}.
          </p>
        ) : (
          <>
            <div className="flex items-center justify-between text-sm">
              <span className="text-neutral-700" data-photo-count={chosen.length}>
                <strong>{chosen.length}</strong> / {MAX_APP_PHOTOS} chosen
              </span>
              <span className={`text-xs ${full ? "text-amber-700" : "text-neutral-400"}`}>{full ? "App is full" : `${MAX_APP_PHOTOS - chosen.length} left`}</span>
            </div>
            <div className="h-1.5 rounded-full bg-neutral-100 mt-2 overflow-hidden">
              <div className={`h-full ${full ? "bg-amber-500" : "bg-brand-500"}`} style={{ width: `${(chosen.length / MAX_APP_PHOTOS) * 100}%` }} />
            </div>
          </>
        )}
      </div>

      {mode === "pick" && (
        <div className="flex flex-wrap items-center gap-2 mb-4">
          <div className="inline-flex rounded-lg border border-neutral-200 overflow-hidden">
            <button type="button" onClick={() => setView("pick")} className={`min-h-[44px] px-4 text-sm ${view === "pick" ? "bg-neutral-900 text-white" : "text-neutral-600"}`}>
              Pick
            </button>
            <button type="button" onClick={() => setView("order")} className={`min-h-[44px] px-4 text-sm ${view === "order" ? "bg-neutral-900 text-white" : "text-neutral-600"}`}>
              Order ({chosen.length})
            </button>
          </div>
          {view === "pick" ? (
            <>
              {sets.length > 1 && (
                <>
                  <label className="sr-only" htmlFor="app-set-filter">
                    Photo set
                  </label>
                  <select id="app-set-filter" className="input !w-auto min-h-[44px] text-sm" value={setFilter} onChange={(e) => setSetFilter(e.target.value)}>
                    <option value="all">All sets</option>
                    {sets.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name}
                      </option>
                    ))}
                  </select>
                </>
              )}
              <button type="button" className="btn-secondary min-h-[44px] text-sm" onClick={addShown} disabled={full}>
                Add all {setFilter === "all" ? "" : "in set"}
              </button>
              <button type="button" className="btn-secondary min-h-[44px] text-sm" onClick={() => setChosen([])} disabled={!chosen.length}>
                Clear
              </button>
            </>
          ) : (
            <>
              <button type="button" className="btn-secondary min-h-[44px] text-sm" onClick={() => sortChosen("gallery")} disabled={chosen.length < 2}>
                Gallery order
              </button>
              <button type="button" className="btn-secondary min-h-[44px] text-sm" onClick={() => sortChosen("name")} disabled={chosen.length < 2}>
                By name
              </button>
            </>
          )}
          <div className="flex-1" />
          <Link href={`/collections/${app.collectionId}`} className="btn-secondary min-h-[44px] inline-flex items-center text-sm">
            + Add to gallery
          </Link>
        </div>
      )}

      {photos.length === 0 ? (
        <div className="border border-dashed border-neutral-300 rounded-lg py-16 text-center text-sm text-neutral-500">
          No photos yet.{" "}
          <Link href={`/collections/${app.collectionId}`} className="text-brand-600 underline">
            Add photos to the gallery
          </Link>
        </div>
      ) : mode === "all" ? (
        <div className="grid grid-cols-3 sm:grid-cols-4 lg:grid-cols-6 gap-2">
          {photos.map((p, i) => (
            <div key={p.id} className={`relative aspect-square bg-neutral-100 rounded overflow-hidden ${i >= MAX_APP_PHOTOS ? "opacity-30" : ""}`} title={p.filename}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={ownerThumb(p)} alt={p.filename} loading="lazy" className="w-full h-full object-cover" />
            </div>
          ))}
        </div>
      ) : view === "pick" ? (
        <div className="grid grid-cols-3 sm:grid-cols-4 lg:grid-cols-6 gap-2">
          {shown.map((p) => {
            const at = chosenIndex.get(p.id);
            const on = at !== undefined;
            return (
              <button
                key={p.id}
                type="button"
                onClick={() => toggle(p.id)}
                aria-pressed={on}
                aria-label={`${on ? "Remove" : "Add"} ${p.filename}`}
                className={`relative aspect-square rounded overflow-hidden bg-neutral-100 ${on ? "ring-2 ring-brand-500 ring-offset-1" : full ? "opacity-50" : ""}`}
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={ownerThumb(p)} alt="" loading="lazy" className="w-full h-full object-cover" />
                <span
                  className={`absolute top-1 right-1 h-6 min-w-[1.5rem] px-1 rounded-full text-[11px] font-semibold flex items-center justify-center ${
                    on ? "bg-brand-500 text-white" : "bg-white/85 text-neutral-500 border border-neutral-300"
                  }`}
                >
                  {on ? at + 1 : "+"}
                </span>
              </button>
            );
          })}
        </div>
      ) : chosen.length === 0 ? (
        <p className="text-sm text-neutral-500 py-10 text-center">Nothing chosen yet. Switch to Pick and tap photos to add them.</p>
      ) : (
        <ol className="divide-y divide-neutral-100 border border-neutral-200 rounded-lg">
          {chosen.map((id, i) => {
            const p = byId.get(id);
            if (!p) return null;
            return (
              <li key={id} className="flex items-center gap-3 px-2 py-1.5">
                <span className="w-8 text-right text-xs text-neutral-400">{i + 1}</span>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={ownerThumb(p, 160)} alt="" loading="lazy" className="h-11 w-11 rounded object-cover bg-neutral-100" />
                <span className="flex-1 min-w-0 truncate text-sm text-neutral-700">{p.filename}</span>
                <button type="button" className="h-11 w-11 rounded hover:bg-neutral-100 disabled:opacity-30" onClick={() => move(i, -1)} disabled={i === 0} aria-label={`Move ${p.filename} up`}>
                  ↑
                </button>
                <button
                  type="button"
                  className="h-11 w-11 rounded hover:bg-neutral-100 disabled:opacity-30"
                  onClick={() => move(i, 1)}
                  disabled={i === chosen.length - 1}
                  aria-label={`Move ${p.filename} down`}
                >
                  ↓
                </button>
                <button type="button" className="h-11 w-11 rounded text-neutral-400 hover:bg-neutral-100 hover:text-red-600" onClick={() => toggle(id)} aria-label={`Remove ${p.filename}`}>
                  ×
                </button>
              </li>
            );
          })}
        </ol>
      )}

      <SaveBar msg={msg} busy={busy} dirty={dirty} onSave={save} />
    </div>
  );
}

// ------------------------------------------------------------------ Design (A05, A06, A11 logo)

function Section({ title, open, onToggle, children }: { title: string; open: boolean; onToggle: () => void; children: React.ReactNode }) {
  return (
    <div className="border-b border-neutral-200">
      <button type="button" className="w-full min-h-[44px] flex items-center justify-between py-3 text-sm font-medium text-neutral-900" onClick={onToggle} aria-expanded={open}>
        {title}
        <ChevronDownIcon className={`h-4 w-4 text-neutral-400 transition-transform ${open ? "rotate-180" : ""}`} />
      </button>
      {open && <div className="pb-5">{children}</div>}
    </div>
  );
}

function OptionCards<T extends string>({
  name,
  options,
  value,
  onPick,
}: {
  name: string;
  options: readonly { id: T; label: string; hint: string }[];
  value: T;
  onPick: (v: T) => void;
}) {
  return (
    <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label={name}>
      {options.map((o) => {
        const on = o.id === value;
        return (
          <button
            key={o.id}
            type="button"
            role="radio"
            aria-checked={on}
            onClick={() => onPick(o.id)}
            className={`min-h-[44px] rounded-lg border px-3 py-2 text-left ${on ? "border-brand-500 ring-1 ring-brand-500 bg-brand-50/40" : "border-neutral-200 hover:border-neutral-400"}`}
          >
            <span className="block text-sm font-medium text-neutral-900">{o.label}</span>
            <span className="block text-[11px] text-neutral-500 leading-snug">{o.hint}</span>
          </button>
        );
      })}
    </div>
  );
}

type DesignState = { layout: AppLayout; theme: AppTheme; fontStyle: AppFontStyle; coverStyle: AppCoverStyle; coverPhotoId: string; accent: string };

function DesignTab({
  app,
  photos,
  settings,
  brandName,
  brandLogoUrl,
}: {
  app: AppInfo;
  photos: Photo[];
  settings: AppDesign;
  brandName: string;
  brandLogoUrl: string;
}) {
  const router = useRouter();
  const initial: DesignState = {
    layout: settings.layout,
    theme: settings.theme,
    fontStyle: settings.fontStyle,
    coverStyle: settings.coverStyle,
    coverPhotoId: photos.some((p) => p.id === settings.coverPhotoId) ? settings.coverPhotoId : "",
    accent: app.accentColor,
  };
  const [d, setD] = useState<DesignState>(initial);
  const [logo, setLogo] = useState(settings.logoUrl);
  const [open, setOpen] = useState<"cover" | "layout" | "logo" | "icon">("cover");
  const [msg, setMsg] = useState<Msg>(null);
  const [logoMsg, setLogoMsg] = useState<Msg>(null);
  const [busy, setBusy] = useState(false);
  const set = <K extends keyof DesignState>(k: K, v: DesignState[K]) => {
    setMsg(null);
    setD((x) => ({ ...x, [k]: v }));
  };
  const toggle = (s: typeof open) => setOpen((o) => (o === s ? o : s));
  const dirty = JSON.stringify(d) !== JSON.stringify(initial);
  const previewPhotos = useMemo(() => {
    if (!settings.photoIds) return photos;
    const byId = new Map(photos.map((p) => [p.id, p]));
    return settings.photoIds.map((id) => byId.get(id)).filter((p): p is Photo => !!p);
  }, [photos, settings.photoIds]);
  const coverUrl = (d.coverPhotoId ? photos.find((p) => p.id === d.coverPhotoId)?.url : undefined) ?? app.coverUrl;

  async function save() {
    setMsg(null);
    setBusy(true);
    const r = await patchApp(app.id, {
      layout: d.layout,
      theme: d.theme,
      fontStyle: d.fontStyle,
      coverStyle: d.coverStyle,
      coverPhotoId: d.coverPhotoId,
      accentColor: d.accent,
    });
    setBusy(false);
    setMsg({ ok: r.ok, text: r.ok ? "Design saved. Clients see it next time they open the app." : r.error || "Could not save" });
    if (r.ok) router.refresh();
  }

  async function uploadLogo(file: File) {
    setLogoMsg(null);
    const fd = new FormData();
    fd.append("file", file);
    const res = await fetch(`/api/mobile-apps/${app.id}/logo`, { method: "POST", body: fd });
    const j = await res.json().catch(() => ({}));
    if (res.ok) setLogo(j.url);
    setLogoMsg({ ok: res.ok, text: res.ok ? "Logo uploaded" : j.error || "Upload failed" });
    if (res.ok) router.refresh();
  }
  async function setLogoUrl(url: string) {
    setLogoMsg(null);
    const r = await patchApp(app.id, { logoUrl: url });
    if (r.ok) setLogo(url);
    setLogoMsg({ ok: r.ok, text: r.ok ? (url ? "Logo saved" : "Logo removed") : r.error || "Could not save" });
    if (r.ok) router.refresh();
  }

  return (
    <div className="grid lg:grid-cols-[360px_1fr] gap-10">
      <div>
        <Section title="Cover" open={open === "cover"} onToggle={() => toggle("cover")}>
          <p className="label">Cover style</p>
          <OptionCards name="Cover style" options={APP_COVER_STYLES} value={d.coverStyle} onPick={(v) => set("coverStyle", v)} />
          {d.coverStyle !== "MINIMAL" && (
            <>
              <p className="label mt-5">Cover photo</p>
              <p className="text-xs text-neutral-500 mb-2">Pick any photo from the gallery. It is also the app icon on your client&rsquo;s home screen.</p>
              <div className="grid grid-cols-4 gap-1.5 max-h-64 overflow-y-auto pr-1">
                <button
                  type="button"
                  onClick={() => set("coverPhotoId", "")}
                  aria-pressed={d.coverPhotoId === ""}
                  className={`aspect-square rounded border text-[11px] leading-tight px-1 ${d.coverPhotoId === "" ? "border-brand-500 ring-2 ring-brand-500" : "border-neutral-200 text-neutral-500"}`}
                >
                  Gallery cover
                </button>
                {photos.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => set("coverPhotoId", p.id)}
                    aria-pressed={d.coverPhotoId === p.id}
                    aria-label={`Use ${p.filename} as cover`}
                    className={`aspect-square rounded overflow-hidden ${d.coverPhotoId === p.id ? "ring-2 ring-brand-500 ring-offset-1" : ""}`}
                  >
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={ownerThumb(p)} alt="" loading="lazy" className="w-full h-full object-cover" />
                  </button>
                ))}
              </div>
            </>
          )}
        </Section>

        <Section title="Photo layout & colours" open={open === "layout"} onToggle={() => toggle("layout")}>
          <p className="label">Layout</p>
          <OptionCards name="Photo layout" options={APP_LAYOUTS} value={d.layout} onPick={(v) => set("layout", v)} />
          <p className="label mt-5">Colour theme</p>
          <div className="grid grid-cols-3 gap-2" role="radiogroup" aria-label="Colour theme">
            {APP_THEMES.map((o) => (
              <button
                key={o.id}
                type="button"
                role="radio"
                aria-checked={d.theme === o.id}
                onClick={() => set("theme", o.id)}
                className={`min-h-[44px] rounded-lg border px-2 py-2 text-sm ${d.theme === o.id ? "ring-2 ring-brand-500 border-brand-500" : "border-neutral-200"}`}
                style={{ background: THEME_TOKENS[o.id].bg, color: THEME_TOKENS[o.id].text }}
              >
                {o.label}
              </button>
            ))}
          </div>
          <p className="label mt-5">Font style</p>
          <div className="grid grid-cols-3 gap-2" role="radiogroup" aria-label="Font style">
            {APP_FONT_STYLES.map((o) => (
              <button
                key={o.id}
                type="button"
                role="radio"
                aria-checked={d.fontStyle === o.id}
                onClick={() => set("fontStyle", o.id)}
                title={o.hint}
                className={`min-h-[44px] rounded-lg border px-2 py-2 ${d.fontStyle === o.id ? "ring-2 ring-brand-500 border-brand-500" : "border-neutral-200"}`}
              >
                <span className={`block text-sm ${FONT_TOKENS[o.id].title}`}>{o.label}</span>
              </button>
            ))}
          </div>
          <p className="label mt-5">Accent colour</p>
          <div className="flex items-center gap-3">
            <input type="color" className="h-11 w-14 rounded border border-neutral-200 p-0.5" value={d.accent} onChange={(e) => set("accent", e.target.value)} aria-label="Accent colour" />
            <span className="text-xs font-mono text-neutral-500">{d.accent}</span>
          </div>
        </Section>

        <Section title="Logo" open={open === "logo"} onToggle={() => toggle("logo")}>
          <div className="flex items-center gap-4 mb-3">
            {logo ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={logo} alt="App logo" className="max-h-14 max-w-[160px] object-contain border border-neutral-200 rounded p-1" />
            ) : (
              <span className="text-xs text-neutral-500">No logo. The app shows your business name instead.</span>
            )}
          </div>
          <div className="flex flex-wrap gap-2">
            <label className="btn-secondary min-h-[44px] inline-flex items-center cursor-pointer text-sm">
              {logo ? "Upload a new logo" : "Upload logo"}
              <input type="file" accept="image/png,image/jpeg,image/webp,image/gif,image/svg+xml" className="sr-only" onChange={(e) => e.target.files?.[0] && uploadLogo(e.target.files[0])} />
            </label>
            {brandLogoUrl && brandLogoUrl !== logo && (
              <button type="button" className="btn-secondary min-h-[44px] text-sm" onClick={() => setLogoUrl(brandLogoUrl)}>
                Use my studio logo
              </button>
            )}
            {logo && (
              <button type="button" className="min-h-[44px] px-2 text-sm text-neutral-500 underline" onClick={() => setLogoUrl("")}>
                Remove
              </button>
            )}
          </div>
          <p className="text-xs text-neutral-400 mt-2">PNG with a transparent background works best on every cover. Up to 5 MB.</p>
          {logoMsg && <p className={`text-xs mt-2 ${logoMsg.ok ? "text-emerald-600" : "text-red-600"}`}>{logoMsg.text}</p>}
        </Section>

        <Section title="App icon" open={open === "icon"} onToggle={() => toggle("icon")}>
          <div className="flex items-center gap-4">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={`/api/app-icon/${app.slug}?size=160`} alt="Current app icon" className="h-16 w-16 rounded-2xl border border-neutral-200 object-cover" />
            <p className="text-xs text-neutral-500">The home screen icon is made from the cover photo you pick above (or a monogram in your accent colour).</p>
          </div>
        </Section>

        <SaveBar msg={msg} busy={busy} dirty={dirty} onSave={save} label="Save design" />
      </div>

      <div className="flex flex-col sm:flex-row items-center sm:items-start justify-center gap-10 lg:sticky lg:top-40 self-start">
        <PhonePreview app={app} photos={previewPhotos} brandName={brandName} design={d} coverUrl={coverUrl} logoUrl={logo} />
        <HomeScreenPreview app={app} />
      </div>
    </div>
  );
}

// Mirrors the client app (same theme and font tokens) at phone size.
function PhonePreview({
  app,
  photos,
  brandName,
  design,
  coverUrl,
  logoUrl,
}: {
  app: AppInfo;
  photos: Photo[];
  brandName: string;
  design: DesignState;
  coverUrl: string;
  logoUrl: string;
}) {
  const t = THEME_TOKENS[design.theme];
  const f = FONT_TOKENS[design.fontStyle];
  const grid = photos.slice(0, 12);
  const cover = (cls: string) =>
    coverUrl ? (
      // eslint-disable-next-line @next/next/no-img-element
      <img src={coverUrl} alt="" className={`${cls} object-cover`} />
    ) : (
      <div className={cls} style={{ background: design.accent }} />
    );
  const title = (light?: boolean) => (
    <div className="text-center">
      {logoUrl ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={logoUrl} alt="" className="mx-auto max-h-7 max-w-[110px] object-contain mb-2" />
      ) : (
        <p className={`text-[8px] mb-1 ${f.small}`} style={{ color: light ? "rgba(255,255,255,.8)" : t.muted }}>
          {brandName}
        </p>
      )}
      <p className={`text-base leading-tight ${f.title}`}>{app.collectionName}</p>
      <span
        className={`inline-block mt-3 text-[8px] border px-3 py-1 ${f.small}`}
        style={light ? { borderColor: "rgba(255,255,255,.85)" } : { borderColor: design.accent, color: design.accent }}
      >
        View Photos
      </span>
    </div>
  );

  return (
    <div className="w-[260px] shrink-0">
      <div className="rounded-[36px] border-[10px] border-neutral-900 bg-neutral-900 shadow-lift overflow-hidden">
        <div className="relative h-[520px] overflow-y-auto" style={{ background: t.bg, color: t.text }}>
          {design.coverStyle === "FULL" && (
            <div className="relative h-[440px] w-full overflow-hidden">
              {cover("absolute inset-0 w-full h-full")}
              <div className="absolute inset-0 bg-black/30 flex items-center justify-center p-5 text-white">{title(true)}</div>
            </div>
          )}
          {design.coverStyle === "SPLIT" && (
            <div className="h-[440px] flex flex-col">
              <div className="relative h-[250px] overflow-hidden">{cover("absolute inset-0 w-full h-full")}</div>
              <div className="flex-1 flex items-center justify-center p-4">{title()}</div>
            </div>
          )}
          {design.coverStyle === "FRAMED" && (
            <div className="h-[440px] flex flex-col items-center justify-center gap-4 px-6">
              <div className="w-full p-1 border" style={{ borderColor: t.line, background: t.surface }}>
                {cover("w-full aspect-[4/5]")}
              </div>
              {title()}
            </div>
          )}
          {design.coverStyle === "MINIMAL" && <div className="h-[300px] flex items-center justify-center p-4">{title()}</div>}
          <div className="h-0.5 w-8 mx-auto my-3" style={{ background: design.accent }} />
          {design.layout === "GRID" && (
            <div className="grid grid-cols-2 gap-0.5 px-0.5 pb-4">
              {grid.map((p) => (
                // eslint-disable-next-line @next/next/no-img-element
                <img key={p.id} src={ownerThumb(p)} alt="" className="w-full aspect-square object-cover" />
              ))}
            </div>
          )}
          {design.layout === "MASONRY" && (
            <div className="columns-2 gap-1 px-1 pb-4">
              {grid.map((p, i) => (
                // eslint-disable-next-line @next/next/no-img-element
                <img key={p.id} src={ownerThumb(p)} alt="" className={`w-full mb-1 object-cover ${i % 3 === 0 ? "aspect-[3/4]" : i % 3 === 1 ? "aspect-[4/3]" : "aspect-square"}`} />
              ))}
            </div>
          )}
          {design.layout === "STORY" && (
            <div className="space-y-2 px-2 pb-4">
              {grid.map((p) => (
                // eslint-disable-next-line @next/next/no-img-element
                <img key={p.id} src={ownerThumb(p)} alt="" className="w-full aspect-[4/5] object-cover" />
              ))}
            </div>
          )}
          {grid.length === 0 && (
            <p className="text-[10px] text-center pb-16" style={{ color: t.muted }}>
              Photos from the gallery appear here.
            </p>
          )}
        </div>
        <div className="h-11 flex items-center justify-around border-t" style={{ background: t.bar, borderColor: t.line, color: t.muted }}>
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


// ------------------------------------------------------------------ App Settings (A09, A10, A11)

function Row({ label, children, hint, id }: { label: string; children: React.ReactNode; hint?: string; id?: string }) {
  return (
    <div className="py-5 grid sm:grid-cols-[200px_1fr] gap-2 sm:gap-6 items-start" id={id}>
      <p className="text-sm font-medium text-neutral-900 sm:pt-2">{label}</p>
      <div className="min-w-0">
        {children}
        {hint && <p className="text-xs text-neutral-400 mt-1">{hint}</p>}
      </div>
    </div>
  );
}

const CTA_IDEAS = ["Book your next session", "Order prints", "Leave a review", "Visit my website"];

function SettingsTab({
  app,
  settings,
  canRemoveBranding,
  canUseDomain,
  cnameTarget,
  rootDomain,
  importableSocial,
}: {
  app: AppInfo;
  settings: AppDesign;
  rootDomain: string;
  canRemoveBranding: boolean;
  canUseDomain: boolean;
  cnameTarget: string;
  importableSocial: Partial<Record<SocialKey, string>>;
}) {
  const router = useRouter();
  const initial = {
    appName: app.appName,
    enabled: app.enabled,
    contactEmail: app.contactEmail,
    contactPhone: app.contactPhone,
    ctaOn: !!settings.ctaLabel,
    ctaLabel: settings.ctaLabel,
    ctaUrl: settings.ctaUrl,
    social: settings.social,
    showBranding: settings.showBranding,
    customDomain: settings.customDomain,
  };
  const [v, setV] = useState(initial);
  const [msg, setMsg] = useState<Msg>(null);
  const [busy, setBusy] = useState(false);
  const [dns, setDns] = useState<{ connected: boolean; note: string } | null>(null);
  const [checking, setChecking] = useState(false);
  const set = <K extends keyof typeof initial>(k: K, val: (typeof initial)[K]) => {
    setMsg(null);
    setV((x) => ({ ...x, [k]: val }));
  };
  const setSocial = (k: SocialKey, val: string) => set("social", { ...v.social, [k]: val });
  const dirty = JSON.stringify(v) !== JSON.stringify(initial);

  // Live checks with the same rules the server uses.
  const ctaCheck = v.ctaOn ? validateCta(v.ctaLabel, v.ctaUrl) : null;
  const socialErrors = Object.fromEntries(
    SOCIAL_KEYS.map((k) => {
      const n = normalizeSocialLink(k, v.social[k]);
      return [k, n.ok ? "" : n.error];
    })
  ) as Record<SocialKey, string>;
  const domainCheck = validateAppDomain(v.customDomain, { rootDomain, appHost: cnameTarget });
  const savedDomain = initial.customDomain;
  const record = savedDomain ? dnsRecordFor(savedDomain, cnameTarget) : null;
  const importKeys = (Object.keys(importableSocial) as SocialKey[]).filter((k) => importableSocial[k] && importableSocial[k] !== v.social[k]);

  async function save() {
    setMsg(null);
    if (!v.appName.trim()) return setMsg({ ok: false, text: "App name cannot be empty" });
    if (ctaCheck && !ctaCheck.ok) return setMsg({ ok: false, text: ctaCheck.error });
    const firstSocial = SOCIAL_KEYS.find((k) => socialErrors[k]);
    if (firstSocial) return setMsg({ ok: false, text: socialErrors[firstSocial] });
    if (!domainCheck.ok) return setMsg({ ok: false, text: domainCheck.error });
    setBusy(true);
    const body: Record<string, unknown> = {
      appName: v.appName,
      enabled: v.enabled,
      contactEmail: v.contactEmail,
      contactPhone: v.contactPhone,
      ctaLabel: v.ctaOn ? v.ctaLabel : "",
      ctaUrl: v.ctaOn ? v.ctaUrl : "",
      social: v.social,
    };
    if (v.showBranding !== initial.showBranding) body.showBranding = v.showBranding;
    if (v.customDomain !== initial.customDomain) body.customDomain = v.customDomain;
    const r = await patchApp(app.id, body);
    setBusy(false);
    setMsg({ ok: r.ok, text: r.ok ? "Saved" : r.error || "Could not save" });
    if (r.ok) {
      setDns(null);
      router.refresh();
    }
  }

  async function checkDns() {
    setChecking(true);
    const res = await fetch(`/api/mobile-apps/${app.id}/domain`);
    const j = await res.json().catch(() => ({}));
    setChecking(false);
    setDns(res.ok ? { connected: !!j.connected, note: j.note || "" } : { connected: false, note: j.error || "Could not check DNS" });
  }

  return (
    <div className="max-w-3xl">
      <div className="divide-y divide-neutral-100">
        <Row label="App Name">
          <input className="input" value={v.appName} maxLength={80} onChange={(e) => set("appName", e.target.value)} />
        </Row>
        <Row label="Status">
          <label className="flex min-h-[44px] items-center gap-3">
            <PxToggle checked={v.enabled} onChange={(b) => set("enabled", b)} label="Published" />
            <span className={`text-xs font-medium rounded-full px-2.5 py-1 ${v.enabled ? "bg-brand-50 text-brand-700" : "bg-neutral-100 text-neutral-600"}`}>
              {v.enabled ? "Published" : "Unpublished"}
            </span>
          </label>
          <p className="text-xs text-neutral-400 mt-1">Unpublished apps and their client links stop opening.</p>
        </Row>

        {/* A09 */}
        <Row label="Call to action" id="cta" hint="One button inside the app: on the cover, under the photos and on the account screen.">
          <label className="flex min-h-[44px] items-center gap-3">
            <PxToggle checked={v.ctaOn} onChange={(b) => set("ctaOn", b)} label="Show a call to action button" />
            <span className="text-sm text-neutral-700">{v.ctaOn ? "Button shown in the app" : "No button"}</span>
          </label>
          {v.ctaOn && (
            <div className="mt-3 space-y-3">
              <div>
                <label className="label" htmlFor="cta-label">
                  Button label
                </label>
                <input
                  id="cta-label"
                  className="input"
                  value={v.ctaLabel}
                  maxLength={CTA_LABEL_MAX}
                  placeholder="Book your next session"
                  onChange={(e) => set("ctaLabel", e.target.value)}
                />
                <div className="flex flex-wrap gap-1.5 mt-2">
                  {CTA_IDEAS.map((idea) => (
                    <button key={idea} type="button" className="min-h-[44px] rounded-full border border-neutral-200 px-3 text-xs text-neutral-600 hover:border-neutral-400" onClick={() => set("ctaLabel", idea)}>
                      {idea}
                    </button>
                  ))}
                </div>
              </div>
              <div>
                <label className="label" htmlFor="cta-url">
                  Link
                </label>
                <input
                  id="cta-url"
                  className="input"
                  inputMode="url"
                  value={v.ctaUrl}
                  placeholder="https://yourstudio.com/book, an email or a phone number"
                  onChange={(e) => set("ctaUrl", e.target.value)}
                  aria-invalid={!!ctaCheck && !ctaCheck.ok}
                />
                {ctaCheck && !ctaCheck.ok && (v.ctaLabel || v.ctaUrl) ? (
                  <p className="text-xs text-red-600 mt-1">{ctaCheck.error}</p>
                ) : ctaCheck && ctaCheck.ok && ctaCheck.url ? (
                  <p className="text-xs text-neutral-500 mt-1 break-all">Opens {ctaCheck.url}</p>
                ) : null}
              </div>
              {ctaCheck && ctaCheck.ok && ctaCheck.label && (
                <div className="rounded-lg bg-neutral-50 p-3">
                  <p className="text-[11px] text-neutral-400 mb-2">Preview</p>
                  <span className="flex min-h-[44px] items-center justify-center rounded-full px-5 text-sm font-medium text-white" style={{ background: app.accentColor }}>
                    {ctaCheck.label}
                  </span>
                </div>
              )}
            </div>
          )}
        </Row>

        {/* A10 */}
        <Row label="Contact Email" hint="Shown as a one-tap email button in the app.">
          <input className="input" type="email" value={v.contactEmail} onChange={(e) => set("contactEmail", e.target.value)} />
        </Row>
        <Row label="Contact Phone" hint="Optional, shown as a one-tap call button.">
          <input className="input" type="tel" value={v.contactPhone} onChange={(e) => set("contactPhone", e.target.value)} placeholder="+1 …" />
        </Row>
        <Row label="Social links" id="social" hint="Type your @handle or paste a profile link. Links show as icons in the app.">
          {importKeys.length > 0 && (
            <button
              type="button"
              className="btn-secondary min-h-[44px] text-sm mb-3"
              onClick={() => set("social", { ...v.social, ...(Object.fromEntries(importKeys.map((k) => [k, importableSocial[k] as string])) as Partial<SocialLinks>) })}
            >
              Use links from my website ({importKeys.map((k) => SOCIAL_LABELS[k]).join(", ")})
            </button>
          )}
          <div className="space-y-2">
            {SOCIAL_KEYS.map((k) => (
              <div key={k}>
                <label className="flex items-center gap-2">
                  <span className="h-11 w-11 shrink-0 rounded-full border border-neutral-200 flex items-center justify-center text-neutral-600" aria-hidden="true">
                    <SocialIcon name={k} className="h-5 w-5" />
                  </span>
                  <span className="sr-only">{SOCIAL_LABELS[k]}</span>
                  <input
                    className="input"
                    value={v.social[k]}
                    placeholder={k === "website" ? "https://yourstudio.com" : `${SOCIAL_LABELS[k]} @handle or link`}
                    onChange={(e) => setSocial(k, e.target.value)}
                    aria-invalid={!!socialErrors[k]}
                  />
                </label>
                {socialErrors[k] && <p className="text-xs text-red-600 mt-1 ml-[52px]">{socialErrors[k]}</p>}
              </div>
            ))}
          </div>
        </Row>

        {/* A11 */}
        <Row label="Made with Pixora" id="branding">
          <label className="flex min-h-[44px] items-center gap-3">
            <PxToggle
              checked={canRemoveBranding ? v.showBranding : true}
              onChange={(b) => set("showBranding", b)}
              disabled={!canRemoveBranding}
              label="Show the Made with Pixora mark"
            />
            <span className="text-sm text-neutral-700">{!canRemoveBranding || v.showBranding ? "Shown at the bottom of the app" : "Hidden, the app carries only your brand"}</span>
          </label>
          {!canRemoveBranding && (
            <p className="text-xs text-neutral-500 mt-1">
              Removing the mark is part of the paid gallery plans.{" "}
              <Link href="/settings/plan" className="underline">
                See plans
              </Link>
            </p>
          )}
        </Row>
        <Row label="Custom domain" id="domain">
          {!canUseDomain ? (
            <p className="text-sm text-neutral-600">
              Open the app at your own address, like app.yourstudio.com. Custom domains are part of the paid gallery plans.{" "}
              <Link href="/settings/plan" className="underline">
                See plans
              </Link>
            </p>
          ) : (
            <>
              <input
                className="input font-mono text-sm"
                value={v.customDomain}
                placeholder="app.yourstudio.com"
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
                onChange={(e) => set("customDomain", e.target.value)}
                aria-invalid={!domainCheck.ok}
              />
              {!domainCheck.ok && <p className="text-xs text-red-600 mt-1">{domainCheck.error}</p>}
              <p className="text-xs text-neutral-400 mt-1">Use a subdomain you own. Leave empty to use only the Pixora link.</p>
              {record && v.customDomain === savedDomain && (
                <div className="mt-3 rounded-lg border border-neutral-200 p-3 text-sm">
                  <p className="text-neutral-700 mb-2">Add this record at your domain provider:</p>
                  <div className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 font-mono text-xs">
                    <span className="text-neutral-400">Type</span>
                    <span>{record.type}</span>
                    <span className="text-neutral-400">Name</span>
                    <span className="break-all">{record.name}</span>
                    <span className="text-neutral-400">Value</span>
                    <span className="break-all" data-cname-target>
                      {record.value}
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-3 mt-3">
                    <button type="button" className="btn-secondary min-h-[44px] text-sm" onClick={checkDns} disabled={checking}>
                      {checking ? "Checking…" : "Check DNS"}
                    </button>
                    {dns && <span className={`text-xs ${dns.connected ? "text-emerald-600" : "text-amber-700"}`}>{dns.note}</span>}
                  </div>
                  <p className="text-xs text-neutral-400 mt-2">
                    Once the record is live, https://{savedDomain} opens this app. Client links keep working at the Pixora address too.
                  </p>
                </div>
              )}
            </>
          )}
        </Row>
      </div>
      <SaveBar msg={msg} busy={busy} dirty={dirty} onSave={save} />
    </div>
  );
}
