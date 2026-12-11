"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";

export type ExtraItem = { id: string; name: string; status: string; expiresAt: string | null; tags: string[]; clientEmail: string; clientName: string };

const DAY = 86400000;

// Gallery build 2026-12-11: tag filter (G88), share several collections at
// once (G79), gallery details CSV (G80), folders link (G77) and the
// "expiring soon" heads-up with one-tap extend (G37).
export function CollectionExtras({ items, tag, onTag, now }: { items: ExtraItem[]; tag: string; onTag: (t: string) => void; now: number }) {
  const router = useRouter();
  const [tagSearch, setTagSearch] = useState("");
  const [share, setShare] = useState(false);
  const [busyId, setBusyId] = useState("");
  const tags = useMemo(() => {
    const count = new Map<string, number>();
    for (const c of items) for (const t of c.tags) count.set(t, (count.get(t) ?? 0) + 1);
    return Array.from(count.entries()).sort((a, b) => a[0].localeCompare(b[0]));
  }, [items]);
  const shownTags = tags.filter(([t]) => !tagSearch.trim() || t.toLowerCase().includes(tagSearch.trim().toLowerCase()));
  const expiring = items
    .filter((c) => c.expiresAt && new Date(c.expiresAt).getTime() > now && new Date(c.expiresAt).getTime() - now < 7 * DAY)
    .sort((a, b) => a.expiresAt!.localeCompare(b.expiresAt!));

  async function extend(c: ExtraItem, days: number) {
    setBusyId(c.id);
    const next = new Date(new Date(c.expiresAt!).getTime() + days * DAY).toISOString().slice(0, 10);
    await fetch(`/api/collections/${c.id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ expiresAt: next }) });
    setBusyId("");
    router.refresh();
  }

  return (
    <div className="mb-6 space-y-4">
      {expiring.length > 0 && (
        <div className="rounded-lg border border-amber-200 bg-amber-50 p-4" data-testid="expiring-soon">
          <p className="text-sm font-medium text-amber-900 mb-2">
            {expiring.length === 1 ? "1 collection expires" : `${expiring.length} collections expire`} within a week
          </p>
          <ul className="space-y-2">
            {expiring.slice(0, 5).map((c) => {
              const days = Math.max(1, Math.ceil((new Date(c.expiresAt!).getTime() - now) / DAY));
              return (
                <li key={c.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
                  <Link href={`/collections/${c.id}/settings`} className="underline text-amber-900 min-w-0 truncate">
                    {c.name}
                  </Link>
                  <span className="text-xs text-amber-800">
                    in {days} day{days === 1 ? "" : "s"}
                  </span>
                  <button className="btn-secondary !py-1.5 text-xs min-h-[36px]" disabled={busyId === c.id} onClick={() => extend(c, 30)} data-testid="extend-30">
                    {busyId === c.id ? "Saving…" : "Add 30 days"}
                  </button>
                </li>
              );
            })}
          </ul>
        </div>
      )}

      <div className="flex flex-wrap items-center gap-2">
        <button className="btn-secondary min-h-[40px] text-sm" onClick={() => setShare(true)} data-testid="bulk-share-open">
          Share several
        </button>
        <a className="btn-secondary min-h-[40px] text-sm inline-flex items-center" href="/api/collections/export-details" data-testid="export-details">
          Export details (CSV)
        </a>
        <Link className="btn-secondary min-h-[40px] text-sm inline-flex items-center" href="/collections/folders">
          Folders
        </Link>
      </div>

      {tags.length > 0 && (
        <div data-testid="tag-filter">
          {tags.length > 8 && <input className="input !w-56 mb-2" placeholder="Search tags" value={tagSearch} onChange={(e) => setTagSearch(e.target.value)} />}
          <div className="flex flex-wrap gap-2">
            <button onClick={() => onTag("")} className={`px-3 py-1.5 rounded-full text-xs border ${!tag ? "border-brand-600 bg-brand-50 text-brand-800" : "border-neutral-200 text-neutral-600"}`}>
              All tags
            </button>
            {shownTags.map(([t, n]) => (
              <button key={t} onClick={() => onTag(tag === t ? "" : t)} className={`px-3 py-1.5 rounded-full text-xs border ${tag === t ? "border-brand-600 bg-brand-50 text-brand-800" : "border-neutral-200 text-neutral-600"}`}>
                {t} ({n})
              </button>
            ))}
          </div>
        </div>
      )}

      {share && <BulkShareDialog items={items.filter((c) => c.status !== "DRAFT")} onClose={() => setShare(false)} />}
    </div>
  );
}

type Result = { collectionId: string; name: string; email: string; status: string; detail: string };

function BulkShareDialog({ items, onClose }: { items: ExtraItem[]; onClose: () => void }) {
  const [picked, setPicked] = useState<Record<string, boolean>>({});
  const [emails, setEmails] = useState<Record<string, string>>(() => Object.fromEntries(items.map((c) => [c.id, c.clientEmail])));
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [results, setResults] = useState<Result[] | null>(null);
  const [connected, setConnected] = useState(true);
  const chosen = items.filter((c) => picked[c.id]);

  async function send() {
    setBusy(true);
    setErr("");
    const res = await fetch("/api/collections/bulk-share", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ note, items: chosen.map((c) => ({ collectionId: c.id, email: emails[c.id] || "", name: c.clientName })) }),
    });
    const d = await res.json().catch(() => ({}));
    setBusy(false);
    if (!res.ok) return setErr(d.error || "Could not share");
    setConnected(!!d.connected);
    setResults(d.results);
  }

  return (
    <div className="fixed inset-0 bg-black/40 z-50 flex items-end sm:items-center justify-center sm:p-4" role="dialog" aria-label="Share several collections">
      <div className="bg-white rounded-t-2xl sm:rounded-xl w-full max-w-2xl max-h-[92vh] flex flex-col shadow-xl">
        <div className="px-5 py-4 border-b border-neutral-100 flex items-center justify-between">
          <h2 className="text-lg font-medium">Share several collections</h2>
          <button className="h-11 w-11 grid place-items-center text-neutral-500" onClick={onClose} aria-label="Close">
            ✕
          </button>
        </div>
        <div className="px-5 py-4 overflow-y-auto">
          {results ? (
            <div data-testid="bulk-share-results">
              {!connected && <p className="text-sm text-amber-700 bg-amber-50 rounded p-3 mb-3">No email service is connected yet, so these emails were recorded but not delivered. Connect email in Settings to send them for real.</p>}
              <ul className="divide-y divide-neutral-100">
                {results.map((r) => (
                  <li key={r.collectionId} className="py-2 text-sm">
                    <span className="font-medium">{r.name}</span> <span className="text-neutral-500">{r.email}</span>
                    <span className={`ml-2 text-xs px-2 py-0.5 rounded-full ${r.status === "sent" ? "bg-emerald-50 text-emerald-700" : r.status === "skipped" || r.status === "failed" ? "bg-red-50 text-red-700" : "bg-amber-50 text-amber-700"}`}>
                      {r.status === "sent" ? "Sent" : r.status === "logged" ? "Recorded only" : r.status === "failed" ? "Failed" : "Skipped"}
                    </span>
                    {r.status !== "sent" && <p className="text-xs text-neutral-500">{r.detail}</p>}
                  </li>
                ))}
              </ul>
            </div>
          ) : (
            <>
              <p className="text-sm text-neutral-600 mb-3">
                Each client gets their own email with their gallery link, a preview photo, and the password and download PIN if the gallery has them. Draft collections are not listed.
              </p>
              {items.length === 0 ? (
                <p className="text-sm text-neutral-500">Publish a collection first.</p>
              ) : (
                <ul className="divide-y divide-neutral-100 border border-neutral-200 rounded-lg">
                  {items.map((c) => (
                    <li key={c.id} className="p-3 flex flex-wrap items-center gap-3">
                      <label className="flex items-center gap-3 flex-1 min-w-[10rem] cursor-pointer">
                        <input type="checkbox" className="h-5 w-5 accent-brand-600" checked={!!picked[c.id]} onChange={(e) => setPicked({ ...picked, [c.id]: e.target.checked })} />
                        <span className="text-sm truncate">{c.name}</span>
                      </label>
                      <input
                        className="input !w-full sm:!w-64"
                        type="email"
                        placeholder="Client email"
                        value={emails[c.id] || ""}
                        onChange={(e) => setEmails({ ...emails, [c.id]: e.target.value })}
                        aria-label={`Client email for ${c.name}`}
                      />
                    </li>
                  ))}
                </ul>
              )}
              <label className="block mt-4">
                <span className="label">Add a note to every email (optional)</span>
                <textarea className="input" rows={2} value={note} onChange={(e) => setNote(e.target.value)} />
              </label>
              {err && <p className="text-sm text-red-600 mt-2">{err}</p>}
            </>
          )}
        </div>
        <div className="px-5 py-4 border-t border-neutral-100 flex flex-wrap items-center justify-end gap-2">
          {!results && chosen.length > 0 && (
            <a className="btn-secondary min-h-[44px] inline-flex items-center text-sm" href={`/api/collections/export-details?ids=${chosen.map((c) => c.id).join(",")}`}>
              Export these as CSV
            </a>
          )}
          <button className="btn-secondary min-h-[44px]" onClick={onClose}>
            {results ? "Done" : "Cancel"}
          </button>
          {!results && (
            <button className="btn-primary min-h-[44px]" disabled={busy || chosen.length === 0} onClick={send} data-testid="bulk-share-send">
              {busy ? "Sending…" : `Send ${chosen.length || ""} email${chosen.length === 1 ? "" : "s"}`}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
