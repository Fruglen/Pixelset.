"use client";

import Link from "next/link";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { EmptyState } from "@/components/empty-state";
import { MobileIcon } from "@/components/icons";
import type { AppClient, Contact } from "./client-installs";

type App = {
  id: string;
  slug: string;
  appName: string;
  accentColor: string;
  contactEmail: string;
  contactPhone: string;
  enabled: boolean;
  collectionName: string;
  coverUrl: string;
  clients: AppClient[];
};

// GLE-218: Mobile Gallery Apps list (inventory §7a) with the Pixieset style
// "CREATE NEW APP" dialog (§7c). Apps are built from a client gallery in
// Pixora, so the dialog also asks which gallery to use.
export default function MobileAppsClient({
  apps,
  collections,
  defaultEmail,
  planInfo,
  openCreate = false,
}: {
  apps: App[];
  collections: { id: string; name: string }[];
  defaultEmail: string;
  contacts?: Contact[];
  planInfo?: { label: string; limit: number | null; used: number };
  openCreate?: boolean;
}) {
  const atLimit = !!planInfo && planInfo.limit !== null && planInfo.used >= planInfo.limit;
  const router = useRouter();
  const [creating, setCreating] = useState(openCreate && !atLimit);
  const [query, setQuery] = useState("");
  const [copied, setCopied] = useState("");

  const q = query.trim().toLowerCase();
  const shown = q ? apps.filter((a) => a.appName.toLowerCase().includes(q) || a.collectionName.toLowerCase().includes(q)) : apps;

  async function toggle(a: App) {
    await fetch(`/api/mobile-apps/${a.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ enabled: !a.enabled }),
    });
    router.refresh();
  }

  async function remove(id: string) {
    if (!confirm("Delete this app? The client gallery itself is unaffected.")) return;
    await fetch(`/api/mobile-apps/${id}`, { method: "DELETE" });
    router.refresh();
  }

  function copy(slug: string) {
    const url = `${window.location.origin}/app/${slug}`;
    navigator.clipboard.writeText(url).then(() => {
      setCopied(slug);
      setTimeout(() => setCopied(""), 1500);
    });
  }

  return (
    <div>
      <div className="flex items-center justify-between gap-4 mb-6">
        <h1 className="text-2xl font-display">Mobile Gallery Apps</h1>
        <button className="btn-primary shrink-0" onClick={() => setCreating(true)} disabled={atLimit}>
          + Create New
        </button>
      </div>

      <div className="flex flex-wrap items-center gap-4 mb-6">
        <div className="relative w-full max-w-xs">
          <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6" className="h-4 w-4 text-neutral-400 absolute left-3 top-1/2 -translate-y-1/2">
            <circle cx="9" cy="9" r="6" />
            <path d="M13.5 13.5 17 17" strokeLinecap="round" />
          </svg>
          <input className="input !pl-9" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search apps" aria-label="Search apps" />
        </div>
        {planInfo ? (
          <p className="text-xs text-neutral-500">
            {planInfo.label} plan: {planInfo.used} of {planInfo.limit === null ? "unlimited" : planInfo.limit} apps used.
            {atLimit ? " You have reached your plan's app limit, delete an app or upgrade in Settings, Plan to add more." : ""}
          </p>
        ) : null}
      </div>

      {apps.length === 0 ? (
        <EmptyState icon={MobileIcon} line="No apps yet. Create one from any client gallery to give clients a home-screen gallery." />
      ) : shown.length === 0 ? (
        <p className="text-sm text-neutral-500 py-10 text-center">No apps match &ldquo;{query}&rdquo;.</p>
      ) : (
        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-6">
          {shown.map((a) => (
            <AppCard key={a.id} app={a} copied={copied} onCopy={copy} onToggle={toggle} onDelete={remove} />
          ))}
        </div>
      )}

      {creating && (
        <CreateAppDialog
          collections={collections}
          defaultEmail={defaultEmail}
          onClose={() => setCreating(false)}
          onCreated={(id) => {
            setCreating(false);
            router.push(`/mobile-app/${id}`);
            router.refresh();
          }}
        />
      )}
    </div>
  );
}

function AppCard({
  app: a,
  copied,
  onCopy,
  onToggle,
  onDelete,
}: {
  app: App;
  copied: string;
  onCopy: (slug: string) => void;
  onToggle: (a: App) => void;
  onDelete: (id: string) => void;
}) {
  const [menu, setMenu] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const close = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setMenu(false);
    };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, []);

  return (
    <div className={`group ${a.enabled ? "" : "opacity-60"}`}>
      <Link href={`/mobile-app/${a.id}`} className="block aspect-[4/3] rounded-md overflow-hidden bg-neutral-100 border border-neutral-200">
        {a.coverUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={a.coverUrl} alt="" className="w-full h-full object-cover group-hover:scale-[1.02] transition-transform" />
        ) : (
          <div className="w-full h-full" style={{ background: a.accentColor }} />
        )}
      </Link>
      <div className="flex items-start gap-2 mt-3">
        <div className="flex-1 min-w-0">
          <Link href={`/mobile-app/${a.id}`} className="block text-sm font-medium uppercase tracking-wide truncate hover:text-brand-700">
            {a.appName}
          </Link>
          <p className="text-xs text-neutral-400 truncate">
            {a.collectionName} · {a.enabled ? "Published" : "Unpublished"}
            {a.clients.length ? ` · ${a.clients.length} client app${a.clients.length === 1 ? "" : "s"}` : ""}
          </p>
        </div>
        <div className="relative" ref={ref}>
          <button
            type="button"
            className="h-7 w-7 rounded hover:bg-neutral-100 text-neutral-500 flex items-center justify-center"
            aria-label={`More actions for ${a.appName}`}
            aria-haspopup="menu"
            aria-expanded={menu}
            onClick={() => setMenu((m) => !m)}
          >
            <span className="text-lg leading-none">⋯</span>
          </button>
          {menu && (
            <div role="menu" className="absolute right-0 mt-1 w-44 rounded-lg border border-neutral-200 bg-white shadow-lift py-1 z-30 text-sm">
              <Link href={`/mobile-app/${a.id}`} className="block px-4 py-2 hover:bg-neutral-50">
                Edit
              </Link>
              <a href={`/app/${a.slug}`} target="_blank" className="block px-4 py-2 hover:bg-neutral-50">
                Open app ↗
              </a>
              <button type="button" className="block w-full text-left px-4 py-2 hover:bg-neutral-50" onClick={() => onCopy(a.slug)}>
                {copied === a.slug ? "Copied ✓" : "Copy link"}
              </button>
              <button
                type="button"
                className="block w-full text-left px-4 py-2 hover:bg-neutral-50"
                onClick={() => {
                  setMenu(false);
                  onToggle(a);
                }}
              >
                {a.enabled ? "Unpublish" : "Publish"}
              </button>
              <div className="h-px bg-neutral-100 my-1" />
              <button
                type="button"
                className="block w-full text-left px-4 py-2 hover:bg-neutral-50 text-red-600"
                onClick={() => {
                  setMenu(false);
                  onDelete(a.id);
                }}
              >
                Delete
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function CreateAppDialog({
  collections,
  defaultEmail,
  onClose,
  onCreated,
}: {
  collections: { id: string; name: string }[];
  defaultEmail: string;
  onClose: () => void;
  onCreated: (id: string) => void;
}) {
  const [appName, setAppName] = useState("");
  const [eventDate, setEventDate] = useState("");
  const [collectionId, setCollectionId] = useState(collections[0]?.id ?? "");
  const [learnMore, setLearnMore] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  async function create(e: FormEvent) {
    e.preventDefault();
    setError("");
    if (!collectionId) return setError("Choose the client gallery this app shows.");
    setBusy(true);
    // Event Date has no column on MobileApp yet, so it is not sent.
    const res = await fetch("/api/mobile-apps", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ collectionId, appName, contactEmail: defaultEmail }),
    });
    const json = await res.json().catch(() => ({}));
    setBusy(false);
    if (!res.ok) return setError(json.error || "Could not create the app");
    onCreated(json.id);
  }

  return (
    <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <form onSubmit={create} role="dialog" aria-modal="true" aria-labelledby="create-app-title" className="bg-white rounded-lg shadow-lift w-full max-w-md p-8">
        <h2 id="create-app-title" className="text-center text-sm font-semibold tracking-[0.2em] text-neutral-900 mb-8">
          CREATE NEW APP
        </h2>

        <label className="label" htmlFor="new-app-name">
          Mobile Gallery App Name
        </label>
        <input id="new-app-name" className="input mb-5" autoFocus value={appName} onChange={(e) => setAppName(e.target.value)} placeholder="e.g. John & Jane" />

        <label className="label" htmlFor="new-app-date">
          Event Date
        </label>
        <input id="new-app-date" type="date" className="input" value={eventDate} onChange={(e) => setEventDate(e.target.value)} aria-describedby="new-app-date-note" />
        <p id="new-app-date-note" className="text-xs text-neutral-400 mt-1 mb-5">
          Pick a date (optional). Not saved yet, event dates are not stored on apps in Pixora.
        </p>

        <label className="label" htmlFor="new-app-gallery">
          Client Gallery
        </label>
        {collections.length ? (
          <select id="new-app-gallery" className="input" value={collectionId} onChange={(e) => setCollectionId(e.target.value)}>
            {collections.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        ) : (
          <p className="text-sm text-neutral-500">
            Every gallery already has an app. <Link href="/collections" className="text-brand-600 underline">Create a client gallery</Link> first.
          </p>
        )}

        <p className="text-sm text-neutral-500 mt-5">
          Looking to create an app from a client gallery?{" "}
          <button type="button" className="text-brand-600 hover:underline" onClick={() => setLearnMore((v) => !v)}>
            Learn more
          </button>
        </p>
        {learnMore && (
          <p className="text-xs text-neutral-500 mt-2 bg-neutral-50 rounded p-3">
            Each Mobile Gallery App shows the photos of one client gallery. Pick the gallery above, and the app uses its cover and photos. You can also
            open a gallery and use its share options to send the app link.
          </p>
        )}

        {error && <p className="text-sm text-red-600 mt-4">{error}</p>}

        <div className="flex justify-end gap-3 mt-8">
          <button type="button" className="btn-secondary" onClick={onClose}>
            Cancel
          </button>
          <button className="btn-primary" disabled={busy || !collectionId}>
            {busy ? "Creating…" : "Create"}
          </button>
        </div>
      </form>
    </div>
  );
}
