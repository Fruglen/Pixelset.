"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { formatDate } from "@/lib/utils";
import { useDashT } from "@/components/dash-lang";
import type { DashKey } from "@/lib/dashboard-i18n";
import { GalleryToolbar } from "./gallery-toolbar";
import { COLLECTION_SORTS, type CollectionSort } from "@/lib/gallery-prefs";
import { CollectionExtras } from "./collection-extras";

// GLE-201: Collections page.
// - Empty state: centered "Get Started", "Your first gallery is three steps away",
//   green button, hero visual with layered gallery mockups
// - List state: title + "New Collection" button, filter bar, collection cards

type CollectionItem = {
  id: string;
  name: string;
  slug: string;
  status: string;
  folderId: string | null;
  starred: boolean;
  eventDate: string | null;
  expiresAt: string | null;
  photoCount: number;
  downloadCount: number;
  favoriteCount: number;
  commentCount: number;
  createdAt: string;
  updatedAt: string;
  cover: string;
  // Gallery build 2026-12-11
  tags?: string[];
  clientEmail?: string;
  clientName?: string;
};

type FolderItem = { id: string; name: string; slug: string | null; isPublic: boolean };

// Run 3 wave C (C1): filter chips. Draft = DRAFT, Published = PUBLISHED,
// Expired = expiresAt in the past (any status), Unlisted = PRERELEASE (Pixora's
// not-publicly-listed state). A collection can count in Published and Expired.
type Chip = "all" | "draft" | "published" | "expired" | "unlisted";
const CHIPS: { id: Chip; label: string }[] = [
  { id: "all", label: "All" },
  { id: "draft", label: "Draft" },
  { id: "published", label: "Published" },
  { id: "expired", label: "Expired" },
  { id: "unlisted", label: "Unlisted" },
];

function isExpired(c: CollectionItem, now: number) {
  return !!c.expiresAt && new Date(c.expiresAt).getTime() < now;
}

function matchesChip(c: CollectionItem, chip: Chip, now: number) {
  if (chip === "draft") return c.status === "DRAFT";
  if (chip === "published") return c.status === "PUBLISHED";
  if (chip === "unlisted") return c.status === "PRERELEASE";
  if (chip === "expired") return isExpired(c, now);
  return true;
}

const SORTERS: Record<CollectionSort, (a: CollectionItem, b: CollectionItem) => number> = {
  modified: (a, b) => b.updatedAt.localeCompare(a.updatedAt),
  "created-new": (a, b) => b.createdAt.localeCompare(a.createdAt),
  "created-old": (a, b) => a.createdAt.localeCompare(b.createdAt),
  // Collections without an event date sort last in both directions.
  "event-new": (a, b) => (b.eventDate ?? "").localeCompare(a.eventDate ?? ""),
  "event-old": (a, b) => (a.eventDate ?? "\uffff").localeCompare(b.eventDate ?? "\uffff"),
  name: (a, b) => a.name.localeCompare(b.name),
};

const STATUS_LABELS: Record<string, string> = { DRAFT: "Draft", PRERELEASE: "Unlisted", PUBLISHED: "Published" };

export default function CollectionsClient({
  collections,
  folders,
  presets,
  defaultPresetId = "",
  initialSort = "modified",
}: {
  defaultPresetId?: string;
  initialSort?: CollectionSort;
  collections: CollectionItem[];
  folders: FolderItem[];
  presets: { id: string; name: string }[];
}) {
  const router = useRouter();
  const { t } = useDashT();
  const [showCreate, setShowCreate] = useState(false);
  const [name, setName] = useState("");
  const [eventDate, setEventDate] = useState("");
  const [slug, setSlug] = useState("");
  const [presetId, setPresetId] = useState(defaultPresetId);
  const [picflowUrl, setPicflowUrl] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  // Filters
  const [search, setSearch] = useState("");
  const [chip, setChip] = useState<Chip>("all");
  const [sort, setSort] = useState<CollectionSort>(initialSort);
  const [view, setView] = useState<"grid" | "list">("grid");
  const [now] = useState(() => Date.now());
  const [tag, setTag] = useState("");

  // GLE-150: /collections?new=1 (end of welcome tour) opens create dialog
  useEffect(() => {
    if (new URLSearchParams(window.location.search).get("new") === "1") {
      setShowCreate(true);
      router.replace("/collections");
    }
  }, [router]);

  const counts = useMemo(() => {
    const out = {} as Record<Chip, number>;
    for (const { id } of CHIPS) out[id] = collections.filter((c) => matchesChip(c, id, now)).length;
    return out;
  }, [collections, now]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const rows = collections.filter((c) => (!q || c.name.toLowerCase().includes(q) || (c.tags ?? []).some((t) => t.toLowerCase().includes(q))) && matchesChip(c, chip, now) && (!tag || (c.tags ?? []).includes(tag)));
    return [...rows].sort(SORTERS[sort] ?? SORTERS.modified);
  }, [collections, search, chip, sort, now, tag]);

  async function createCollection(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    const res = await fetch("/api/collections", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name,
        eventDate: eventDate || null,
        slug: slug || undefined,
        presetId: presetId || "none",
      }),
    });
    if (res.ok) {
      const data = await res.json();
      const secrets = [
        data.generated?.password ? `Gallery password: ${data.generated.password}` : "",
        data.generated?.pin ? `Download PIN: ${data.generated.pin}` : "",
      ].filter(Boolean);
      if (secrets.length) alert(`${secrets.join("\n")}\n\nCopy these now. They cannot be shown again.`);
      if (/^https?:\/\//.test(picflowUrl.trim())) {
        await fetch(`/api/collections/${data.id}/picflow`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ url: picflowUrl.trim(), newSetName: "External Gallery" }),
        }).catch(() => null);
      }
      setBusy(false);
      router.push(`/collections/${data.id}`);
      router.refresh();
    } else {
      setBusy(false);
      const data = await res.json().catch(() => ({}));
      setError(data.error || "Could not create collection");
    }
  }

  async function createWithSamples() {
    setBusy(true);
    const res = await fetch("/api/collections/sample", { method: "POST" });
    if (res.ok) {
      const data = await res.json();
      router.push(`/collections/${data.id}`);
      router.refresh();
    }
    setBusy(false);
  }

  // Empty state: hero with a sample-photos start
  if (collections.length === 0) {
    return (
      <div>
        <h1 className="text-3xl font-medium text-neutral-800 mb-10">Collections</h1>

        <div className="text-center py-12">
          <p className="text-sm text-neutral-400 uppercase tracking-wide mb-3">Get Started</p>
          <h2 className="text-2xl font-medium text-neutral-800 mb-6">
            Your first gallery is three steps away
          </h2>
          <button onClick={createWithSamples} disabled={busy} className="btn-primary mb-10">
            {busy ? "Creating..." : "Get Started with Sample Photos"}
          </button>

          {/* Hero visual: layered gallery mockups */}
          <div className="max-w-3xl mx-auto bg-neutral-100 border border-neutral-200 rounded p-5 sm:p-8 relative overflow-hidden">
            {/* Browser frame mockup */}
            <div className="bg-white border border-ink rounded overflow-hidden relative z-10 text-left">
              {/* Browser chrome */}
              <div className="px-4 py-2 flex items-center gap-2 border-b border-neutral-200">
                <div className="flex gap-1.5">
                  <div className="w-2.5 h-2.5 rounded-full bg-neutral-300" />
                  <div className="w-2.5 h-2.5 rounded-full bg-neutral-300" />
                  <div className="w-2.5 h-2.5 rounded-full bg-neutral-300" />
                </div>
              </div>
              {/* Gallery preview */}
              <div className="p-6">
                {/* Cover */}
                <p className="frame-meta">Gallery · 14.06.2026</p>
                <p className="font-display text-3xl leading-none text-ink mt-2">Autumn Florals</p>
                <p className="frame-meta mt-2 mb-4">
                  8 frames · <span className="text-brand-500">1 picked</span>
                </p>
                {/* Thumbnail grid: a contact sheet with frame numbers */}
                <div className="grid grid-cols-4 gap-x-2 gap-y-3">
                  {[1, 2, 3, 4, 5, 6, 7, 8].map((i) => (
                    <div key={i}>
                      <div className={`aspect-[4/5] ${i % 3 === 0 ? "bg-neutral-400" : i % 2 ? "bg-neutral-200" : "bg-neutral-300"} ${i === 2 ? "pick-ring" : ""}`} />
                      <p className={`frame-no ${i === 2 ? "is-picked mt-1.5" : "mt-1"}`}>
                        {String(i).padStart(3, "0")}
                        {i === 2 ? " \u2665" : ""}
                      </p>
                    </div>
                  ))}
                </div>
              </div>
            </div>
            {/* Background decorative elements */}
          </div>
        </div>
      </div>
    );
  }

  // List state with collections
  return (
    <div>
      <GalleryToolbar
        title="Collections"
        search={search}
        onSearch={setSearch}
        searchPlaceholder="Search collections"
        sort={sort}
        onSort={(v) => setSort(v as CollectionSort)}
        sortOptions={[...COLLECTION_SORTS]}
        view={view}
        onView={setView}
        action={
          <button className="btn-primary whitespace-nowrap" onClick={() => setShowCreate(true)}>
            + New Collection
          </button>
        }
      />

      {/* Filter chips with counts */}
      <div className="flex flex-wrap gap-2 mb-6">
        {CHIPS.map((c) => (
          <button
            key={c.id}
            onClick={() => setChip(c.id)}
            className={`px-3 py-1.5 rounded text-sm border ${
              chip === c.id ? "border-neutral-900 bg-neutral-900 text-white" : "border-neutral-200 text-neutral-600 hover:border-neutral-400"
            }`}
          >
            {c.label} ({counts[c.id]})
          </button>
        ))}
      </div>

      <CollectionExtras
        items={collections.map((c) => ({ id: c.id, name: c.name, status: c.status, expiresAt: c.expiresAt, tags: c.tags ?? [], clientEmail: c.clientEmail ?? "", clientName: c.clientName ?? "" }))}
        tag={tag}
        onTag={setTag}
        now={now}
      />

      {filtered.length === 0 ? (
        <div className="text-center py-16">
          <p className="text-neutral-500">No collections match your filters.</p>
        </div>
      ) : view === "grid" ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
          {filtered.map((c) => (
            <CollectionCard key={c.id} collection={c} now={now} />
          ))}
        </div>
      ) : (
        <div className="border border-neutral-200 rounded-lg divide-y divide-neutral-100 bg-white">
          {filtered.map((c) => (
            <CollectionRow key={c.id} collection={c} now={now} />
          ))}
        </div>
      )}

      {/* Create modal */}
      {showCreate && (
        <div className="fixed inset-0 bg-black/40 z-50 flex items-center justify-center p-4">
          <form onSubmit={createCollection} className="bg-white rounded-xl p-6 w-full max-w-md space-y-4 shadow-xl">
            <h2 className="text-xl font-medium">New Collection</h2>
            <div>
              <label className="block text-sm font-medium text-neutral-600 mb-1">Collection name</label>
              <input
                className="input"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Emma & James Wedding"
                required
                autoFocus
              />
            </div>
            <div>
              <label className="block text-sm font-medium text-neutral-600 mb-1">Event date (optional)</label>
              <input
                className="input"
                type="date"
                value={eventDate}
                onChange={(e) => setEventDate(e.target.value)}
              />
            </div>
            <div>
              <label className="block text-sm font-medium text-neutral-600 mb-1">Custom URL (optional)</label>
              <input
                className="input"
                value={slug}
                onChange={(e) => setSlug(e.target.value)}
                placeholder="emma-james-wedding"
              />
            </div>
            {presets.length > 0 && (
              <div>
                <label className="block text-sm font-medium text-neutral-600 mb-1">Apply preset</label>
                <select className="input" value={presetId} onChange={(e) => setPresetId(e.target.value)}>
                  <option value="">No preset</option>
                  {presets.map((p) => (
                    <option key={p.id} value={p.id}>{p.name}</option>
                  ))}
                </select>
              </div>
            )}
            {error && <p className="text-sm text-red-600">{error}</p>}
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" className="btn-secondary" onClick={() => setShowCreate(false)}>
                Cancel
              </button>
              <button className="btn-primary" disabled={busy}>
                {busy ? "Creating..." : "Create collection"}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}

function statusLabel(c: CollectionItem, now: number) {
  const base = STATUS_LABELS[c.status] ?? c.status;
  return isExpired(c, now) ? `${base} · Expired` : base;
}

function dateLine(c: CollectionItem) {
  return formatDate(c.eventDate ?? c.createdAt);
}

function CountsRow({ c }: { c: CollectionItem }) {
  const items = [
    [c.photoCount, "photo", "photos"],
    [c.downloadCount, "download", "downloads"],
    [c.favoriteCount, "favorite", "favorites"],
    [c.commentCount, "comment", "comments"],
  ] as const;
  return (
    <p className="text-xs text-neutral-500 flex flex-wrap gap-x-3 gap-y-1">
      {items.map(([n, one, many]) => (
        <span key={one}>
          {n} {n === 1 ? one : many}
        </span>
      ))}
    </p>
  );
}

function CardMenu({ c }: { c: CollectionItem }) {
  const [open, setOpen] = useState(false);
  const router = useRouter();
  // G83: copy the settings, sets and prepared lists into a new draft collection.
  async function duplicate() {
    const name = window.prompt("Name for the copy:", `${c.name} (copy)`);
    if (!name || !name.trim()) return;
    const res = await fetch(`/api/collections/${c.id}/duplicate`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name: name.trim() }) });
    const d = await res.json().catch(() => ({}));
    if (!res.ok) return alert(d.error || "Could not duplicate the collection");
    router.push(`/collections/${d.id}`);
  }
  return (
    <div className="relative">
      <button
        aria-label="More actions"
        onClick={(e) => {
          e.preventDefault();
          e.stopPropagation();
          setOpen((o) => !o);
        }}
        className="h-7 w-7 grid place-items-center rounded text-neutral-500 hover:bg-neutral-100"
      >
        <svg className="h-4 w-4" viewBox="0 0 24 24" fill="currentColor">
          <circle cx="5" cy="12" r="1.8" />
          <circle cx="12" cy="12" r="1.8" />
          <circle cx="19" cy="12" r="1.8" />
        </svg>
      </button>
      {open && (
        <div
          className="absolute right-0 bottom-8 z-20 w-40 bg-white border border-neutral-200 rounded-md shadow-lg py-1 text-sm"
          onMouseLeave={() => setOpen(false)}
        >
          <Link href={`/collections/${c.id}`} className="block px-3 py-1.5 hover:bg-neutral-50">
            Open
          </Link>
          <a href={`/g/${c.slug}`} target="_blank" rel="noreferrer" className="block px-3 py-1.5 hover:bg-neutral-50">
            Preview
          </a>
          <Link href={`/collections/${c.id}/settings`} className="block px-3 py-1.5 hover:bg-neutral-50">
            Settings
          </Link>
          <Link href={`/collections/${c.id}/activities`} className="block px-3 py-1.5 hover:bg-neutral-50">
            Activities
          </Link>
          <button type="button" onClick={duplicate} className="block w-full text-left px-3 py-1.5 hover:bg-neutral-50" data-testid="duplicate-collection">
            Duplicate
          </button>
        </div>
      )}
    </div>
  );
}

const STATUS_STYLES: Record<string, string> = {
  DRAFT: "text-neutral-500",
  PRERELEASE: "text-amber-700",
  PUBLISHED: "text-ok-700",
};

function CollectionRow({ collection: c, now }: { collection: CollectionItem; now: number }) {
  return (
    <div className="flex items-center gap-4 px-4 py-3 hover:bg-neutral-50">
      <Link href={`/collections/${c.id}`} className="h-14 w-20 shrink-0 bg-neutral-100 rounded overflow-hidden">
        {c.cover ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={c.cover} alt={c.name} className="w-full h-full object-cover" />
        ) : null}
      </Link>
      <Link href={`/collections/${c.id}`} className="flex-1 min-w-0">
        <p className="font-medium text-neutral-900 truncate">{c.name}</p>
        <p className="text-xs text-neutral-500">{dateLine(c)}</p>
      </Link>
      {/* Mobile fix 2026-12-10: the fixed 144px status column left ~60px for
          the collection name on a 390px phone (name truncated to a sliver). */}
      <span className={`text-xs sm:text-sm shrink-0 sm:w-36 ${STATUS_STYLES[c.status] ?? ""}`}>{statusLabel(c, now)}</span>
      <div className="w-72 shrink-0 hidden md:block">
        <CountsRow c={c} />
      </div>
      <CardMenu c={c} />
    </div>
  );
}

function CollectionCard({ collection: c, now }: { collection: CollectionItem; now: number }) {
  const [starred, setStarred] = useState(c.starred);

  async function toggleStar(e: React.MouseEvent) {
    e.preventDefault();
    e.stopPropagation();
    const next = !starred;
    setStarred(next);
    const res = await fetch(`/api/collections/${c.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ starred: next }),
    });
    if (!res.ok) setStarred(!next);
  }

  return (
    <div className="group bg-white rounded border border-neutral-200 hover:border-ink transition-colors">
      <Link href={`/collections/${c.id}`} className="block aspect-[4/3] bg-neutral-100 relative overflow-hidden">
        {c.cover ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={c.cover}
            alt={c.name}
            className="w-full h-full object-cover group-hover:scale-[1.02] transition-transform duration-300"
          />
        ) : (
          <div className="w-full h-full flex items-center justify-center">
            <svg className="h-12 w-12 text-neutral-300" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.5}>
              <rect x="3" y="3" width="18" height="18" rx="2" />
              <circle cx="9" cy="9" r="2" />
              <path d="m21 15-3.086-3.086a2 2 0 0 0-2.828 0L6 21" />
            </svg>
          </div>
        )}
        <button
          onClick={toggleStar}
          aria-label={starred ? "Unstar collection" : "Star collection"}
          className={`absolute top-3 right-3 p-1.5 rounded-full transition-colors ${
            starred ? "bg-brand-500 text-white" : "bg-white/90 text-neutral-500 hover:text-brand-500"
          }`}
        >
          <svg className="h-4 w-4" viewBox="0 0 24 24" fill={starred ? "currentColor" : "none"} stroke="currentColor" strokeWidth={2}>
            <polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2" />
          </svg>
        </button>
      </Link>
      <div className="p-4">
        <Link href={`/collections/${c.id}`} className="block">
          <h3 className="font-bold text-ink truncate text-base">{c.name}</h3>
          <p className={`text-xs mt-1 ${STATUS_STYLES[c.status] ?? "text-neutral-500"}`}>{statusLabel(c, now)}</p>
          <p className="frame-no mt-0.5 uppercase">{dateLine(c)}</p>
        </Link>
        {c.tags && c.tags.length > 0 && (
          <p className="flex flex-wrap gap-1 mt-2">
            {c.tags.slice(0, 4).map((t) => (
              <span key={t} className="text-[11px] px-2 py-0.5 rounded bg-neutral-100 text-neutral-600">
                {t}
              </span>
            ))}
          </p>
        )}
        <div className="flex items-center justify-between gap-2 mt-3">
          <CountsRow c={c} />
          <CardMenu c={c} />
        </div>
      </div>
    </div>
  );
}
