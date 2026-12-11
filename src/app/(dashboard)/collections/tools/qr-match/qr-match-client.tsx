"use client";

import { useMemo, useState } from "react";
import QRCode from "qrcode";
import jsQR from "jsqr";
import { matchCode, parseMatchCode, planMatches, type MatchPlan } from "@/lib/qr-match";
import { uploadOne, clientLimitError } from "@/lib/upload-client";

type Col = { id: string; name: string; setId: string };

/** Read a QR card from an image file in the browser. Looks at the whole frame, then at the middle. */
async function readCard(file: File): Promise<string | null> {
  if (!/^image\/(jpeg|png|webp)$/.test(file.type)) return null;
  let bmp: ImageBitmap;
  try {
    bmp = await createImageBitmap(file);
  } catch {
    return null;
  }
  const tryAt = (max: number, crop: number) => {
    const sw = bmp.width * crop;
    const sh = bmp.height * crop;
    const scale = Math.min(1, max / Math.max(sw, sh));
    const w = Math.max(1, Math.round(sw * scale));
    const h = Math.max(1, Math.round(sh * scale));
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    if (!ctx) return null;
    ctx.drawImage(bmp, (bmp.width - sw) / 2, (bmp.height - sh) / 2, sw, sh, 0, 0, w, h);
    const data = ctx.getImageData(0, 0, w, h);
    return jsQR(data.data, w, h)?.data ?? null;
  };
  const found = tryAt(900, 1) ?? tryAt(1400, 1) ?? tryAt(1200, 0.5);
  bmp.close();
  return parseMatchCode(found);
}

export default function QrMatchClient({ collections }: { collections: Col[] }) {
  const [picked, setPicked] = useState<Record<string, boolean>>({});
  const [files, setFiles] = useState<File[]>([]);
  const [plan, setPlan] = useState<MatchPlan | null>(null);
  const [scan, setScan] = useState({ done: 0, total: 0 });
  const [phase, setPhase] = useState<"idle" | "scanning" | "ready" | "uploading" | "done">("idle");
  const [progress, setProgress] = useState({ done: 0, total: 0, errors: [] as string[] });
  const [search, setSearch] = useState("");
  const byId = useMemo(() => new Map(collections.map((c) => [c.id, c])), [collections]);
  const shown = collections.filter((c) => !search.trim() || c.name.toLowerCase().includes(search.trim().toLowerCase()));

  async function printCards() {
    const chosen = collections.filter((c) => picked[c.id]);
    if (chosen.length === 0) return;
    const cards = await Promise.all(chosen.map(async (c) => ({ name: c.name, qr: await QRCode.toDataURL(matchCode(c.id), { width: 900, margin: 2, errorCorrectionLevel: "H" }) })));
    const w = window.open("", "_blank");
    if (!w) return alert("Allow pop-ups to print the cards.");
    const esc = (t: string) => t.replace(/&/g, "&amp;").replace(/</g, "&lt;");
    w.document.write(
      `<html><head><title>QR cards</title><style>body{font-family:Arial,sans-serif;margin:0}.card{page-break-after:always;height:100vh;display:flex;flex-direction:column;align-items:center;justify-content:center;text-align:center;padding:24px;box-sizing:border-box}img{width:70vmin;height:70vmin}h1{font-size:28px;margin:18px 0 6px}p{color:#666;font-size:14px;margin:0}</style></head><body>${cards
        .map((c) => `<div class="card"><img src="${c.qr}"/><h1>${esc(c.name)}</h1><p>Photograph this card before this client's photos.</p></div>`)
        .join("")}<script>window.onload=function(){window.print()}<\/script></body></html>`
    );
    w.document.close();
  }

  async function choose(list: FileList | null) {
    if (!list || list.length === 0) return;
    const sorted = Array.from(list).sort((a, b) => a.name.localeCompare(b.name, "en", { numeric: true }) || a.lastModified - b.lastModified);
    setFiles(sorted);
    setPhase("scanning");
    setScan({ done: 0, total: sorted.length });
    const scanned = [];
    for (let i = 0; i < sorted.length; i++) {
      scanned.push({ name: sorted[i].name, card: await readCard(sorted[i]) });
      setScan({ done: i + 1, total: sorted.length });
    }
    setPlan(planMatches(scanned, collections.map((c) => c.id)));
    setPhase("ready");
  }

  async function upload() {
    if (!plan) return;
    const fileBy = new Map(files.map((f) => [f.name, f]));
    const jobs = plan.groups.flatMap((g) => g.files.map((name) => ({ col: byId.get(g.collectionId)!, file: fileBy.get(name)! })));
    setPhase("uploading");
    const errors: string[] = [];
    setProgress({ done: 0, total: jobs.length, errors });
    let done = 0;
    for (const j of jobs) {
      const limit = clientLimitError(j.file);
      const err = limit ?? (await uploadOne(j.col.id, j.col.setId, j.file, () => undefined));
      if (err) errors.push(`${j.file.name}: ${err}`);
      done++;
      setProgress({ done, total: jobs.length, errors: [...errors] });
    }
    setPhase("done");
  }

  const matched = plan ? plan.groups.reduce((n, g) => n + g.files.length, 0) : 0;
  return (
    <div className="space-y-6">
      <section className="card p-5">
        <h2 className="font-medium mb-1">1. Print the cards</h2>
        <p className="text-xs text-neutral-500 mb-3">Tick the collections for this shoot. Each card prints on its own page.</p>
        {collections.length > 8 && <input className="input mb-2" placeholder="Search collections" value={search} onChange={(e) => setSearch(e.target.value)} />}
        <div className="max-h-64 overflow-y-auto border border-neutral-200 rounded-lg divide-y divide-neutral-100">
          {shown.length === 0 && <p className="p-3 text-sm text-neutral-500">No collections yet.</p>}
          {shown.map((c) => (
            <label key={c.id} className="flex items-center gap-3 px-3 py-2.5 text-sm cursor-pointer">
              <input type="checkbox" className="h-5 w-5 accent-brand-600" checked={!!picked[c.id]} onChange={(e) => setPicked({ ...picked, [c.id]: e.target.checked })} />
              <span className="truncate">{c.name}</span>
            </label>
          ))}
        </div>
        <button className="btn-secondary mt-3 min-h-[44px]" onClick={printCards} disabled={!Object.values(picked).some(Boolean)} data-testid="qr-print">
          Print {Object.values(picked).filter(Boolean).length || ""} card{Object.values(picked).filter(Boolean).length === 1 ? "" : "s"}
        </button>
      </section>

      <section className="card p-5">
        <h2 className="font-medium mb-1">2. Drop the shoot</h2>
        <p className="text-xs text-neutral-500 mb-3">Choose every photo from the shoot, cards included (JPEG or PNG). They are read in file-name order, right here in your browser.</p>
        <input type="file" multiple accept="image/jpeg,image/png,image/webp" onChange={(e) => choose(e.target.files)} className="block w-full text-sm" data-testid="qr-files" disabled={phase === "scanning" || phase === "uploading"} />
        {phase === "scanning" && (
          <p className="text-sm text-neutral-600 mt-3">
            Looking for cards… {scan.done} of {scan.total}
          </p>
        )}
        {plan && phase !== "scanning" && (
          <div className="mt-4" data-testid="qr-plan">
            <p className="text-sm mb-2">
              Found {plan.cards.length} card{plan.cards.length === 1 ? "" : "s"} and matched {matched} photo{matched === 1 ? "" : "s"}.
            </p>
            <ul className="divide-y divide-neutral-100 border border-neutral-200 rounded-lg">
              {plan.groups.map((g) => (
                <li key={g.collectionId} className="px-3 py-2 text-sm flex justify-between gap-3">
                  <span className="truncate">{byId.get(g.collectionId)?.name}</span>
                  <span className="text-neutral-500 shrink-0">
                    {g.files.length} photo{g.files.length === 1 ? "" : "s"}
                  </span>
                </li>
              ))}
            </ul>
            {plan.unmatched.length > 0 && (
              <p className="text-xs text-amber-700 mt-2">
                {plan.unmatched.length} photo{plan.unmatched.length === 1 ? " comes" : "s come"} before the first card and will not be uploaded: {plan.unmatched.slice(0, 5).join(", ")}
                {plan.unmatched.length > 5 ? "…" : ""}
              </p>
            )}
            {plan.unknownCards.length > 0 && <p className="text-xs text-amber-700 mt-2">{plan.unknownCards.length} card(s) belong to a collection that is no longer in your account. Photos after them are skipped.</p>}
            {phase === "ready" && (
              <button className="btn-primary mt-4 min-h-[44px]" onClick={upload} disabled={matched === 0} data-testid="qr-upload">
                Upload {matched} photo{matched === 1 ? "" : "s"}
              </button>
            )}
            {(phase === "uploading" || phase === "done") && (
              <div className="mt-4">
                <div className="h-2 rounded-full bg-neutral-100 overflow-hidden">
                  <div className="h-full bg-brand-500" style={{ width: `${progress.total ? (progress.done / progress.total) * 100 : 0}%` }} />
                </div>
                <p className="text-sm mt-2">
                  {phase === "done" ? `Finished. ${progress.done - progress.errors.length} of ${progress.total} uploaded.` : `Uploading ${progress.done} of ${progress.total}…`}
                </p>
                {progress.errors.length > 0 && (
                  <ul className="text-xs text-red-600 mt-2 space-y-0.5">
                    {progress.errors.slice(0, 8).map((e) => (
                      <li key={e}>{e}</li>
                    ))}
                  </ul>
                )}
              </div>
            )}
          </div>
        )}
      </section>
    </div>
  );
}
