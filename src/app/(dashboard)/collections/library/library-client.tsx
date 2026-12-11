"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { formatDate, ownerThumb } from "@/lib/utils";
import { GalleryToolbar } from "../gallery-toolbar";
import { PHOTO_SORTS, type PhotoSort } from "@/lib/gallery-prefs";

// GLE-202 / GLE-213: Library (Pixieset §3c).
type PhotoItem = {
  id: string;
  url: string;
  filename: string;
  collectionId: string;
  collectionName: string;
  createdAt: string;
  modifiedAt: string;
  favorites: number;
  comments: number;
};

type Chip = "all" | "favorites" | "comments";
type Sort = PhotoSort;

export default function LibraryClient({ photos, uploadHref, initialSort = "modified" }: { photos: PhotoItem[]; uploadHref: string; initialSort?: Sort }) {
  const [search, setSearch] = useState("");
  const [chip, setChip] = useState<Chip>("all");
  const [sort, setSort] = useState<Sort>(initialSort);
  const [view, setView] = useState<"grid" | "list">("grid");

  const counts = {
    all: photos.length,
    favorites: photos.filter((p) => p.favorites > 0).length,
    comments: photos.filter((p) => p.comments > 0).length,
  };

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const rows = photos.filter((p) => {
      if (chip === "favorites" && p.favorites === 0) return false;
      if (chip === "comments" && p.comments === 0) return false;
      return !q || p.filename.toLowerCase().includes(q) || p.collectionName.toLowerCase().includes(q);
    });
    const by: Record<Sort, (a: PhotoItem, b: PhotoItem) => number> = {
      modified: (a, b) => b.modifiedAt.localeCompare(a.modifiedAt) || b.createdAt.localeCompare(a.createdAt),
      "uploaded-new": (a, b) => b.createdAt.localeCompare(a.createdAt),
      "uploaded-old": (a, b) => a.createdAt.localeCompare(b.createdAt),
      name: (a, b) => a.filename.localeCompare(b.filename),
    };
    return [...rows].sort(by[sort]);
  }, [photos, search, chip, sort]);

  return (
    <div>
      <GalleryToolbar
        title="Library"
        search={search}
        onSearch={setSearch}
        searchPlaceholder="Search photos"
        sort={sort}
        onSort={(v) => setSort(v as Sort)}
        sortOptions={[...PHOTO_SORTS]}
        view={view}
        onView={setView}
        action={
          <Link href={uploadHref} className="btn-primary whitespace-nowrap">
            + Upload Photos
          </Link>
        }
      />

      <div className="flex gap-2 mb-6">
        {(
          [
            ["all", "All"],
            ["favorites", "Favorites"],
            ["comments", "Comments"],
          ] as [Chip, string][]
        ).map(([id, label]) => (
          <button
            key={id}
            onClick={() => setChip(id)}
            className={`px-3 py-1 rounded-full text-sm border transition-colors ${
              chip === id ? "border-neutral-900 bg-neutral-900 text-white" : "border-neutral-200 text-neutral-600 hover:border-neutral-400"
            }`}
          >
            {label} ({counts[id]})
          </button>
        ))}
      </div>

      {photos.length === 0 ? (
        <div className="text-center py-20">
          <p className="text-lg font-medium text-neutral-900">You have no photos yet</p>
          <p className="text-sm text-neutral-500 mt-1">Upload photos to your library to use them in your collections.</p>
          <p className="text-sm text-neutral-500">Or, create a collection to start uploading photos.</p>
          <Link href={uploadHref} className="btn-primary inline-block mt-5">
            Upload Photos
          </Link>
        </div>
      ) : filtered.length === 0 ? (
        <p className="text-center py-16 text-sm text-neutral-500">No photos match.</p>
      ) : view === "grid" ? (
        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 gap-2">
          {filtered.map((p) => (
            <Link key={p.id} href={`/collections/${p.collectionId}`} className="group block aspect-square bg-neutral-100 overflow-hidden relative">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={ownerThumb(p)} alt={p.filename} className="w-full h-full object-cover" loading="lazy" decoding="async" />
              <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/60 to-transparent p-2 opacity-0 group-hover:opacity-100 transition-opacity">
                <p className="text-xs text-white truncate">{p.collectionName}</p>
              </div>
            </Link>
          ))}
        </div>
      ) : (
        <div className="border border-neutral-200 rounded-lg divide-y divide-neutral-100 bg-white">
          {filtered.map((p) => (
            <Link key={p.id} href={`/collections/${p.collectionId}`} className="flex items-center gap-4 px-3 py-2 hover:bg-neutral-50">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={ownerThumb(p)} alt="" className="h-12 w-12 object-cover bg-neutral-100" loading="lazy" decoding="async" />
              <div className="min-w-0 flex-1">
                <p className="text-sm text-neutral-900 truncate">{p.filename}</p>
                <p className="text-xs text-neutral-500 truncate">{p.collectionName}</p>
              </div>
              <span className="text-xs text-neutral-500 w-20 text-right">{p.favorites} ♥</span>
              <span className="text-xs text-neutral-500 w-24 text-right">{p.comments} comments</span>
              <span className="text-xs text-neutral-500 w-36 text-right">{formatDate(p.createdAt)}</span>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}
