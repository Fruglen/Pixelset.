"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

type ListRow = {
  id: string;
  name: string;
  clientName: string;
  clientEmail: string;
  selectionLimit: number | null;
  instructions?: string;
  submittedAt: string | null;
  favorites: { filename: string; note: string }[];
};

/** Lightroom ready filename list: base names without extension, comma separated. */
function lightroomList(files: string[]) {
  return files.map((f) => f.replace(/\.[^.]+$/, "")).join(", ");
}
/** Capture One: its filter box takes names separated by spaces (each word is an OR match). */
function captureOneList(files: string[]) {
  return files.map((f) => f.replace(/\.[^.]+$/, "")).join(" ");
}

// Favorite lists for the photographer: copy filenames for Lightroom or
// Capture One, download the picks, copy them into a new set or collection,
// send them as a download to the client or anyone else, set a pick limit.
export default function ListsPanel({ lists, slug }: { lists: ListRow[]; slug: string }) {
  const router = useRouter();
  const [copied, setCopied] = useState("");
  const [open, setOpen] = useState<string | null>(null);
  const [msg, setMsg] = useState<Record<string, { ok: boolean; text: string }>>({});
  const [busy, setBusy] = useState("");
  const [guide, setGuide] = useState(false);

  const say = (id: string, ok: boolean, text: string) => setMsg((m) => ({ ...m, [id]: { ok, text } }));

  async function sendAsDownload(list: ListRow) {
    const email = window.prompt("Send these photos as a download to which email address?", list.clientEmail);
    if (email === null) return;
    setBusy(list.id);
    try {
      const res = await fetch(`/api/gallery/lists/${list.id}/send-download`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: email.trim() }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) return say(list.id, false, data.error || "Could not send the download");
      say(list.id, true, `Download link created for ${data.email}: ${window.location.origin}${data.link} (the email goes out when the ZIP is ready, and the link works for 7 days)`);
    } finally {
      setBusy("");
    }
  }

  async function copyTo(list: ListRow, to: "set" | "collection") {
    const name = window.prompt(to === "set" ? "Name for the new set:" : "Name for the new collection:", list.name);
    if (!name || !name.trim()) return;
    setBusy(list.id);
    try {
      const res = await fetch(`/api/gallery/lists/${list.id}/copy`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ to, name: name.trim() }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) return say(list.id, false, data.error || "Could not copy the list");
      say(list.id, true, `${data.count} photo${data.count === 1 ? "" : "s"} copied to the new ${to} “${data.name}”.`);
      if (to === "collection") router.push(`/collections/${data.collectionId}`);
      else router.refresh();
    } finally {
      setBusy("");
    }
  }

  async function setLimit(list: ListRow) {
    const v = window.prompt("Most photos the client can pick in this list (leave empty for no limit):", list.selectionLimit ? String(list.selectionLimit) : "");
    if (v === null) return;
    const res = await fetch(`/api/gallery/lists/${list.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ selectionLimit: v.trim() === "" ? null : Number(v) }),
    });
    if (res.ok) router.refresh();
    else say(list.id, false, "Could not save the limit");
  }

  async function copy(list: ListRow, kind: "lr" | "c1") {
    const names = list.favorites.map((f) => f.filename);
    const text = kind === "lr" ? lightroomList(names) : captureOneList(names);
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      window.prompt("Copy the filenames:", text);
    }
    setCopied(`${list.id}-${kind}`);
    setTimeout(() => setCopied(""), 1800);
  }

  async function reopen(id: string) {
    await fetch(`/api/gallery/lists/${id}/submit`, { method: "DELETE" });
    router.refresh();
  }

  if (lists.length === 0) return null;
  const btn = "btn-secondary !py-1.5 !px-2.5 text-xs min-h-[36px]";
  return (
    <div className="card mb-5 divide-y divide-neutral-100">
      <div className="px-4 pt-4 pb-3 flex items-center justify-between gap-3">
        <p className="label !mb-0">Favorite lists ({lists.length})</p>
        <button className="text-xs underline text-neutral-500" onClick={() => setGuide((v) => !v)} aria-expanded={guide}>
          How to find these in Lightroom or Capture One
        </button>
      </div>
      {guide && (
        <div className="px-4 py-3 text-xs text-neutral-600 space-y-2" data-testid="favorites-guide">
          <p>
            <strong>Lightroom Classic:</strong> press “Copy for Lightroom”, open the Library module, click Text in the Library Filter bar, choose “Filename” and “Contains”, then paste.
          </p>
          <p>
            <strong>Capture One:</strong> press “Copy for Capture One”, open the Filters tool in the Library tab, click into the search box at the top and paste. Capture One matches any of the
            names, so the browser shows only the client’s picks. Select them all and give them a colour tag or add them to an album.
          </p>
        </div>
      )}
      {lists.map((l) => (
        <div key={l.id} className="p-4">
          <div className="flex items-center gap-x-3 gap-y-1 flex-wrap">
            <button className="text-sm font-medium hover:underline" onClick={() => setOpen(open === l.id ? null : l.id)}>
              {l.name}
            </button>
            <span className="text-xs text-neutral-500">
              {l.clientName ? `${l.clientName}, ` : ""}
              {l.clientEmail} · {l.favorites.length}
              {l.selectionLimit ? ` of ${l.selectionLimit}` : ""} photos
            </span>
            {l.submittedAt ? (
              <span className="text-[10px] uppercase tracking-wide bg-emerald-50 text-emerald-700 px-1.5 py-0.5 rounded">
                Submitted {new Date(l.submittedAt).toLocaleDateString()}
              </span>
            ) : (
              <span className="text-[10px] uppercase tracking-wide bg-neutral-100 text-neutral-500 px-1.5 py-0.5 rounded">In progress</span>
            )}
          </div>
          <div className="mt-3 flex flex-wrap gap-2">
            <button className={btn} onClick={() => copy(l, "lr")} disabled={l.favorites.length === 0}>
              {copied === `${l.id}-lr` ? "Copied!" : "Copy for Lightroom"}
            </button>
            <button className={btn} onClick={() => copy(l, "c1")} disabled={l.favorites.length === 0} data-testid="copy-capture-one">
              {copied === `${l.id}-c1` ? "Copied!" : "Copy for Capture One"}
            </button>
            {l.favorites.length > 0 && (
              <a className={`${btn} inline-flex items-center`} href={`/api/download?slug=${encodeURIComponent(slug)}&list=${l.id}&size=original`} data-testid="download-list">
                Download photos
              </a>
            )}
            <button className={btn} onClick={() => copyTo(l, "set")} disabled={l.favorites.length === 0 || busy === l.id} data-testid="copy-to-set">
              Copy to a new set
            </button>
            <button className={btn} onClick={() => copyTo(l, "collection")} disabled={l.favorites.length === 0 || busy === l.id}>
              Copy to a new collection
            </button>
            <button className={btn} onClick={() => sendAsDownload(l)} disabled={l.favorites.length === 0 || busy === l.id}>
              {busy === l.id ? "Working…" : "Send as download"}
            </button>
            <button className={btn} onClick={() => setLimit(l)}>
              {l.selectionLimit ? `Limit: ${l.selectionLimit}` : "Set a limit"}
            </button>
            {l.submittedAt && (
              <button className={btn} onClick={() => reopen(l.id)}>
                Reopen
              </button>
            )}
          </div>
          {msg[l.id] && <p className={`text-xs mt-2 break-all ${msg[l.id].ok ? "text-emerald-700" : "text-red-600"}`}>{msg[l.id].text}</p>}
          {open === l.id && (
            <ul className="mt-2 text-xs text-neutral-600 space-y-0.5">
              {l.favorites.map((f) => (
                <li key={f.filename}>
                  <span className="font-mono">{f.filename}</span>
                  {f.note && <span className="text-neutral-400"> · “{f.note}”</span>}
                </li>
              ))}
            </ul>
          )}
        </div>
      ))}
    </div>
  );
}
