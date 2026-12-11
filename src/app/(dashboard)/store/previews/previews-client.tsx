"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

const MAX = 12;

export default function PreviewsClient({
  galleries,
  galleryId,
  gallerySlug,
  photos,
  chosen,
}: {
  galleries: { id: string; name: string }[];
  galleryId: string;
  gallerySlug: string;
  photos: { id: string; url: string; filename: string }[];
  chosen: string[];
}) {
  const router = useRouter();
  const [picked, setPicked] = useState<string[]>(chosen);
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState("");
  const dirty = picked.join(",") !== chosen.join(",");

  const toggle = (id: string) => {
    setMsg("");
    setPicked((cur) => (cur.includes(id) ? cur.filter((x) => x !== id) : cur.length >= MAX ? cur : [...cur, id]));
  };
  const save = async () => {
    setSaving(true);
    setMsg("");
    const res = await fetch("/api/store/showcase", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ collectionId: galleryId, photoIds: picked }) });
    const data = await res.json().catch(() => ({}));
    setSaving(false);
    if (!res.ok) return setMsg(data.error || "Could not save. Please try again.");
    setMsg("Saved. Clients now see these photos first in the shop.");
    router.refresh();
  };

  return (
    <div className="space-y-4">
      <div className="card p-4 sm:p-5">
        <h2 className="font-medium">Product previews</h2>
        <p className="text-sm text-neutral-600 mt-1">
          In the gallery shop, every product is shown as the finished item with this gallery&apos;s own photos, drawn to real size on a wall, a shelf or a
          table. Pick up to {MAX} photos to show first. Leave it empty and the first photos of the gallery are used. Clients can still try any photo.
        </p>
        <div className="mt-3 flex flex-col sm:flex-row sm:items-end gap-3">
          <label className="block flex-1">
            <span className="label">Gallery</span>
            <select className="input mt-1 min-h-[44px]" value={galleryId} onChange={(e) => router.push(`/store/previews?gallery=${e.target.value}`)}>
              {galleries.map((g) => (
                <option key={g.id} value={g.id}>
                  {g.name}
                </option>
              ))}
            </select>
          </label>
          <a href={`/g/${gallerySlug}`} target="_blank" rel="noreferrer" className="btn-secondary min-h-[44px] inline-flex items-center justify-center">
            Open the gallery
          </a>
        </div>
      </div>

      <div className="card p-4 sm:p-5">
        <div className="flex items-center justify-between gap-3 flex-wrap">
          <p className="text-sm text-neutral-700" aria-live="polite">
            {picked.length} of {MAX} chosen
          </p>
          <div className="flex gap-2">
            {picked.length > 0 && (
              <button type="button" className="btn-secondary min-h-[44px]" onClick={() => setPicked([])}>
                Clear
              </button>
            )}
            <button type="button" className="btn-primary min-h-[44px]" disabled={!dirty || saving} onClick={save}>
              {saving ? "Saving…" : "Save"}
            </button>
          </div>
        </div>
        {msg && <p className="text-sm text-neutral-700 mt-2">{msg}</p>}
        {photos.length === 0 ? (
          <p className="text-sm text-neutral-600 mt-4">This gallery has no photos yet.</p>
        ) : (
          <div className="mt-4 grid grid-cols-3 sm:grid-cols-5 lg:grid-cols-8 gap-2">
            {photos.map((p) => {
              const n = picked.indexOf(p.id);
              return (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => toggle(p.id)}
                  aria-pressed={n >= 0}
                  aria-label={`${p.filename}${n >= 0 ? `, chosen, number ${n + 1}` : ""}`}
                  className={`relative aspect-square rounded overflow-hidden border-2 ${n >= 0 ? "border-neutral-900" : "border-transparent"}`}
                >
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={p.url} alt="" className="h-full w-full object-cover" loading="lazy" />
                  {n >= 0 && (
                    <span className="absolute top-1 left-1 h-6 min-w-6 px-1 rounded-full bg-neutral-900 text-white text-xs flex items-center justify-center">{n + 1}</span>
                  )}
                </button>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
