"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";

interface TrashPageRow { id: string; title: string; type: string; slug: string; blockCount: number; deletedAt: string }
interface TrashBlockRow { id: string; pageId: string; pageTitle: string; type: string; name: string; deletedAt: string }

export function TrashClient({ pages, blocks }: { pages: TrashPageRow[]; blocks: TrashBlockRow[] }) {
  const router = useRouter();
  const [busy, setBusy] = useState("");
  const [msg, setMsg] = useState<{ text: string; href?: string } | null>(null);
  const [err, setErr] = useState("");

  async function act(action: string, kind: string, id: string, done: string) {
    setBusy(action + id);
    setErr("");
    setMsg(null);
    const res = await fetch("/api/website/trash", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action, kind, id }),
    });
    const data = await res.json().catch(() => ({}));
    setBusy("");
    if (!res.ok) return setErr(data.error ?? "Something went wrong");
    setMsg({ text: done, href: data.pageId ? `/website/pages/${data.pageId}` : undefined });
    router.refresh();
  }

  const when = (iso: string) => new Date(iso).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
  const empty = pages.length === 0 && blocks.length === 0;

  return (
    <div className="space-y-6">
      {msg ? (
        <p className="text-sm text-emerald-700">
          {msg.text} {msg.href ? <Link href={msg.href} className="underline">Open it</Link> : null}
        </p>
      ) : null}
      {err ? <p className="text-sm text-red-600">{err}</p> : null}
      {empty ? <p className="text-sm text-neutral-500 card p-6 text-center" data-trash-empty>The trash is empty.</p> : null}

      {pages.length ? (
        <section>
          <h2 className="text-sm font-medium mb-2">Pages</h2>
          <ul className="card divide-y divide-neutral-100">
            {pages.map((p) => (
              <li key={p.id} data-trash-page={p.id} className="px-4 py-3 flex flex-wrap items-center gap-x-3 gap-y-2">
                <div className="flex-1 min-w-[10rem]">
                  <p className="text-sm font-medium">{p.title}</p>
                  <p className="text-xs text-neutral-500">/{p.slug} · {p.blockCount} block{p.blockCount === 1 ? "" : "s"} · deleted {when(p.deletedAt)}</p>
                </div>
                <button className="btn-secondary min-h-[44px] text-xs" disabled={!!busy} onClick={() => act("restore", "page", p.id, `"${p.title}" is back in your pages.`)}>Restore</button>
                <button
                  className="text-xs underline text-red-600 min-h-[44px] px-1"
                  disabled={!!busy}
                  onClick={() => confirm(`Delete "${p.title}" for good? This cannot be undone.`) && act("delete", "page", p.id, "Page deleted for good.")}
                >
                  Delete for good
                </button>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {blocks.length ? (
        <section>
          <h2 className="text-sm font-medium mb-2">Blocks</h2>
          <ul className="card divide-y divide-neutral-100">
            {blocks.map((b) => (
              <li key={b.id} data-trash-block={b.id} className="px-4 py-3 flex flex-wrap items-center gap-x-3 gap-y-2">
                <div className="flex-1 min-w-[10rem]">
                  <p className="text-sm font-medium">{b.name}</p>
                  <p className="text-xs text-neutral-500">From {b.pageTitle || "a page"} · deleted {when(b.deletedAt)}</p>
                </div>
                <button className="btn-secondary min-h-[44px] text-xs" disabled={!!busy} onClick={() => act("restore", "block", b.id, `${b.name} block restored to ${b.pageTitle || "its page"}.`)}>Restore</button>
                <button
                  className="text-xs underline text-red-600 min-h-[44px] px-1"
                  disabled={!!busy}
                  onClick={() => confirm("Delete this block for good? This cannot be undone.") && act("delete", "block", b.id, "Block deleted for good.")}
                >
                  Delete for good
                </button>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {!empty ? (
        <button
          className="btn-secondary min-h-[44px] text-red-700"
          disabled={!!busy}
          onClick={() => confirm("Empty the trash? Every page and block in it is deleted for good.") && act("empty", "", "", "Trash emptied.")}
        >
          Empty trash
        </button>
      ) : null}
    </div>
  );
}
