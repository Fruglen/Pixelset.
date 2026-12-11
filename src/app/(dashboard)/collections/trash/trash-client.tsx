"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { formatDate, ownerThumb } from "@/lib/utils";
import { SectionTabs } from "../starred/starred-client";

// GLE-203: Trash page — soft-deleted collections

type CollectionItem = {
  id: string;
  name: string;
  slug: string;
  photoCount: number;
  cover: string;
  deletedAt: string;
};

type PhotoItem = { id: string; url: string; filename: string; collectionName: string; deletedAt: string };

function TrashEmpty() {
  return (
    <div className="text-center py-20">
      <div className="w-14 h-14 mx-auto mb-4 rounded-full bg-neutral-100 flex items-center justify-center">
        <svg className="h-7 w-7 text-neutral-400" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.5}>
          <path d="M3 6h18M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6" />
        </svg>
      </div>
      <p className="text-lg font-medium text-neutral-900">Trash is empty</p>
      <p className="text-sm text-neutral-500 mt-1">Collections and photos you delete will appear here.</p>
      <p className="text-sm text-neutral-500">Items in Trash will be permanently deleted after 30 days.</p>
    </div>
  );
}

export default function TrashClient({
  tab,
  collections,
  photos,
}: {
  tab: "collections" | "photos";
  collections: CollectionItem[];
  photos: PhotoItem[];
}) {
  const router = useRouter();
  const [busy, setBusy] = useState<string | null>(null);

  async function restoreCollection(id: string) {
    setBusy(id);
    const res = await fetch(`/api/collections/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ deletedAt: null }),
    });
    setBusy(null);
    if (res.ok) router.refresh();
  }

  async function restorePhoto(id: string) {
    setBusy(id);
    const res = await fetch(`/api/photos/${id}/restore`, { method: "POST" });
    setBusy(null);
    if (res.ok) router.refresh();
  }

  async function deletePhotoForever(id: string) {
    if (!confirm("Permanently delete this photo? This cannot be undone.")) return;
    setBusy(id);
    const res = await fetch(`/api/photos/${id}?forever=1`, { method: "DELETE" });
    setBusy(null);
    if (res.ok) router.refresh();
  }

  async function permanentlyDelete(id: string) {
    if (!confirm("Permanently delete this collection and all its photos? This cannot be undone.")) return;
    setBusy(id);
    const res = await fetch(`/api/collections/${id}`, { method: "DELETE" });
    setBusy(null);
    if (res.ok) router.refresh();
  }

  const header = (
    <>
      <h1 className="text-2xl font-semibold text-neutral-900 mb-5">Trash</h1>
      <SectionTabs base="/collections/trash" tab={tab} />
    </>
  );

  if (tab === "photos") {
    return (
      <div>
        {header}
        {photos.length === 0 ? (
          <TrashEmpty />
        ) : (
          <>
            <p className="text-sm text-neutral-500 mb-4">Items in Trash will be permanently deleted after 30 days.</p>
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 gap-3">
              {photos.map((p) => (
                <div key={p.id} className="bg-white border border-neutral-200 rounded overflow-hidden">
                  <div className="aspect-square bg-neutral-100">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={ownerThumb(p)} alt={p.filename} className="w-full h-full object-cover opacity-70" loading="lazy" decoding="async" />
                  </div>
                  <div className="p-2">
                    <p className="text-xs text-neutral-900 truncate">{p.filename}</p>
                    <p className="text-[11px] text-neutral-500 truncate">
                      {p.collectionName} · {formatDate(p.deletedAt)}
                    </p>
                    <div className="flex gap-1 mt-2">
                      <button onClick={() => restorePhoto(p.id)} disabled={busy === p.id} className="btn-secondary !py-1 !px-2 text-xs flex-1">
                        Restore
                      </button>
                      <button
                        onClick={() => deletePhotoForever(p.id)}
                        disabled={busy === p.id}
                        className="text-xs px-2 py-1 text-red-600 hover:bg-red-50 rounded"
                      >
                        Delete forever
                      </button>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </>
        )}
      </div>
    );
  }

  if (collections.length === 0) {
    return (
      <div>
        {header}
        <TrashEmpty />
      </div>
    );
  }

  return (
    <div>
      {header}
      <p className="text-sm text-neutral-500 mb-4">Items in Trash will be permanently deleted after 30 days.</p>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
        {collections.map((c) => (
          <div
            key={c.id}
            className="bg-white rounded-xl border border-neutral-200 overflow-hidden"
          >
            <div className="aspect-[4/3] bg-neutral-100 relative overflow-hidden opacity-60">
              {c.cover ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={c.cover}
                  alt={c.name}
                  className="w-full h-full object-cover grayscale"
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
            </div>
            <div className="p-4">
              <h3 className="font-medium text-neutral-800 truncate mb-1">{c.name}</h3>
              <p className="text-sm text-neutral-500 mb-3">
                {c.photoCount} photo{c.photoCount !== 1 ? "s" : ""} · Deleted {formatDate(c.deletedAt)}
              </p>
              <div className="flex gap-2">
                <button
                  onClick={() => restoreCollection(c.id)}
                  disabled={busy === c.id}
                  className="btn-secondary text-sm flex-1"
                >
                  {busy === c.id ? "..." : "Restore"}
                </button>
                <button
                  onClick={() => permanentlyDelete(c.id)}
                  disabled={busy === c.id}
                  className="text-sm px-3 py-1.5 text-red-600 hover:bg-red-50 rounded transition-colors"
                >
                  Delete
                </button>
              </div>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
