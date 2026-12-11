"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { formatDate, ownerThumb } from "@/lib/utils";

// GLE-203: Starred collections page

type CollectionItem = {
  id: string;
  name: string;
  slug: string;
  status: string;
  starred: boolean;
  eventDate: string | null;
  photoCount: number;
  cover: string;
};

type PhotoItem = { id: string; url: string; filename: string; collectionId: string; collectionName: string };

export function SectionTabs({ base, tab }: { base: string; tab: "collections" | "photos" }) {
  return (
    <div className="border-b border-neutral-200 flex gap-6 mb-6">
      {(["collections", "photos"] as const).map((t) => (
        <Link key={t} href={t === "collections" ? base : `${base}?tab=photos`} className={`pb-2.5 text-sm ${tab === t ? "tab-active" : "tab-inactive"}`}>
          {t === "collections" ? "Collections" : "Photos"}
        </Link>
      ))}
    </div>
  );
}

function Empty({ title, body }: { title: string; body: string }) {
  return (
    <div className="text-center py-20">
      <div className="w-14 h-14 mx-auto mb-4 rounded-full bg-neutral-100 flex items-center justify-center">
        <svg className="h-7 w-7 text-neutral-400" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.5}>
          <polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2" />
        </svg>
      </div>
      <p className="text-lg font-medium text-neutral-900">{title}</p>
      <p className="text-sm text-neutral-500 mt-1">{body}</p>
    </div>
  );
}

export default function StarredClient({
  tab,
  collections,
  photos,
}: {
  tab: "collections" | "photos";
  collections: CollectionItem[];
  photos: PhotoItem[];
}) {
  const router = useRouter();
  async function unstarPhoto(id: string) {
    const res = await fetch(`/api/photos/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ starred: false }),
    });
    if (res.ok) router.refresh();
  }

  return (
    <div>
      <h1 className="text-2xl font-semibold text-neutral-900 mb-5">Starred</h1>
      <SectionTabs base="/collections/starred" tab={tab} />
      {tab === "collections" ? (
        collections.length === 0 ? (
          <Empty title="You have no starred collections yet" body="Track your favorite collections with stars." />
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-6">
            {collections.map((c) => (
              <CollectionCard key={c.id} collection={c} />
            ))}
          </div>
        )
      ) : photos.length === 0 ? (
        <Empty title="You have no starred photos yet" body="Track your favorite photos with stars." />
      ) : (
        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 gap-2">
          {photos.map((p) => (
            <div key={p.id} className="group relative aspect-square bg-neutral-100 overflow-hidden">
              <Link href={`/collections/${p.collectionId}`}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={ownerThumb(p)} alt={p.filename} className="w-full h-full object-cover" loading="lazy" decoding="async" />
              </Link>
              <button
                onClick={() => unstarPhoto(p.id)}
                title="Remove star"
                className="absolute top-2 right-2 p-1 rounded-full bg-amber-400 text-white"
              >
                <svg className="h-3.5 w-3.5" viewBox="0 0 24 24" fill="currentColor">
                  <polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2" />
                </svg>
              </button>
              <p className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/60 to-transparent p-2 text-xs text-white truncate opacity-0 group-hover:opacity-100">
                {p.collectionName}
              </p>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function CollectionCard({ collection: c }: { collection: CollectionItem }) {
  const router = useRouter();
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
    else router.refresh();
  }

  const STATUS_STYLES: Record<string, string> = {
    DRAFT: "bg-neutral-100 text-neutral-600",
    PRERELEASE: "bg-amber-50 text-amber-700",
    PUBLISHED: "bg-emerald-50 text-emerald-700",
  };

  return (
    <Link
      href={`/collections/${c.id}`}
      className="group block bg-white rounded-xl border border-neutral-200 overflow-hidden hover:border-neutral-300 hover:shadow-md transition-all"
    >
      <div className="aspect-[4/3] bg-neutral-100 relative overflow-hidden">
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
          className="absolute top-3 right-3 p-1.5 rounded-full bg-amber-400 text-white"
        >
          <svg className="h-4 w-4" viewBox="0 0 24 24" fill="currentColor" stroke="currentColor" strokeWidth={2}>
            <polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2" />
          </svg>
        </button>
      </div>
      <div className="p-4">
        <div className="flex items-start justify-between gap-2 mb-1">
          <h3 className="font-medium text-neutral-800 truncate">{c.name}</h3>
          <span className={`text-[10px] uppercase tracking-wide px-2 py-0.5 rounded shrink-0 ${STATUS_STYLES[c.status] ?? "bg-neutral-100"}`}>
            {c.status.toLowerCase()}
          </span>
        </div>
        <p className="text-sm text-neutral-500">
          {c.photoCount} photo{c.photoCount !== 1 ? "s" : ""}
          {c.eventDate ? ` · ${formatDate(c.eventDate)}` : ""}
        </p>
      </div>
    </Link>
  );
}
