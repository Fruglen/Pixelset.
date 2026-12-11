"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

// G32: photos a client hid from guests. The photographer can show them again.
export default function HiddenPanel({ photos }: { photos: { id: string; filename: string; thumb: string; by: string; at: string }[] }) {
  const router = useRouter();
  const [busy, setBusy] = useState("");
  async function unhide(id: string) {
    setBusy(id);
    await fetch(`/api/photos/${id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ unhide: true }) });
    setBusy("");
    router.refresh();
  }
  if (photos.length === 0) return null;
  return (
    <div className="card mb-5 divide-y divide-neutral-100" data-testid="hidden-photos">
      <p className="label px-4 pt-4">Hidden from guests right now ({photos.length})</p>
      {photos.map((p) => (
        <div key={p.id} className="flex items-center gap-3 p-3">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          {p.thumb ? <img src={p.thumb} alt="" className="h-12 w-12 rounded object-cover bg-neutral-100" /> : <div className="h-12 w-12 rounded bg-neutral-100" />}
          <div className="min-w-0 flex-1">
            <p className="text-sm font-mono truncate">{p.filename}</p>
            <p className="text-xs text-neutral-500">
              Hidden by {p.by}
              {p.at ? ` on ${new Date(p.at).toLocaleDateString()}` : ""}
            </p>
          </div>
          <button className="btn-secondary text-xs min-h-[44px]" onClick={() => unhide(p.id)} disabled={busy === p.id}>
            {busy === p.id ? "Saving…" : "Show to guests"}
          </button>
        </div>
      ))}
    </div>
  );
}
