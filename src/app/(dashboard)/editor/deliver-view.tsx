"use client";

// Pixora Photo Editor: Deliver mode.
//  - Export to this device (E26): JPEG / TIFF / PSD / PNG, sRGB, Display P3 or
//    Adobe RGB with an embedded profile, original size, long edge or percent,
//    file names from a template. Rendered on the device one photo at a time,
//    downloaded as one file, a zip, or saved straight into a folder.
//  - Publish to a client gallery (E27): rendered here, saved as new photos in
//    a new or existing gallery and set, now or on a schedule, with an optional
//    email to the client when the photos are released.
// The pure logic lives in deliver-logic.ts.

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useEditorStore, type EditorItem, type Project } from "./editor-store";
import {
  FORMATS,
  PUBLISH_SIZES,
  SOURCE_LABEL,
  buildNames,
  defaultSchedule,
  defaultSource,
  destProblem,
  effectiveSpace,
  etaText,
  formatInfo,
  formatWhen,
  isEmailish,
  localToIso,
  maxEdgeFor,
  saveDestination,
  scheduleProblem,
  sourceItems,
  zipName,
  type DeliverSource,
  type ExportFormat,
  type PublishDest,
  type SizeSpec,
} from "./deliver-logic";
import { frameNo } from "./cull-logic";
import { renderFull, toBlob, toDataUrl } from "./render-client";
import { COLOR_SPACES, EXPORT_NAME_PRESETS, convertFromSrgb, encodePsd, encodeTiff, iccProfile, jpegWithIcc, type ColorSpace } from "@/lib/editor/encode";
import { neutralRecipe } from "@/lib/editor/recipe";
import { downscale } from "@/lib/editor/analysis";
import type { RGBAImage } from "@/lib/editor/types";
import { PxToggle } from "@/components/px-toggle";

// ---------------------------------------------------------------- types

interface Progress {
  label: string;
  done: number;
  total: number;
  started: number;
}

interface Delivery {
  id: string;
  collectionId: string;
  setId: string | null;
  photoIds: string[];
  publishAt: string;
  status: string;
  notifyEmail: string;
  message: string;
  publishedAt: string | null;
}

type DirHandle = {
  getFileHandle: (name: string, opts?: { create?: boolean }) => Promise<{ createWritable: () => Promise<{ write: (d: BlobPart) => Promise<void>; close: () => Promise<void> }> }>;
};

// ---------------------------------------------------------------- helpers

function plural(n: number, one: string, many = `${one}s`) {
  return `${n} ${n === 1 ? one : many}`;
}

function longEdge(it: EditorItem): number | null {
  const w = it.photo.width, h = it.photo.height;
  return w && h ? Math.max(w, h) : null;
}

/** Render one photo with its recipe at the asked size (never larger than the original). */
async function renderAt(it: EditorItem, size: SizeSpec): Promise<RGBAImage> {
  const recipe = it.state.recipe ?? neutralRecipe();
  const long = longEdge(it);
  let img = await renderFull(it.photo, recipe, { maxEdge: maxEdgeFor(size, long) });
  // When the original size was unknown, scale now that the picture is here.
  if (size.mode !== "original") {
    const want = maxEdgeFor(size, Math.max(img.width, img.height));
    if (want && want < Math.max(img.width, img.height)) img = downscale(img, want);
  }
  return img;
}

async function encodeFor(img: RGBAImage, format: ExportFormat, space: ColorSpace, quality: number): Promise<Uint8Array> {
  const sp = effectiveSpace(format, space);
  const conv = convertFromSrgb(img, sp);
  if (format === "png") return new Uint8Array(await (await toBlob(conv, "image/png")).arrayBuffer());
  const icc = iccProfile(sp);
  if (format === "tiff") return encodeTiff(conv, { icc, software: "Pixora" });
  if (format === "psd") return encodePsd(conv, { icc });
  const jpeg = new Uint8Array(await (await toBlob(conv, "image/jpeg", quality / 100)).arrayBuffer());
  return jpegWithIcc(jpeg, icc);
}

function downloadBlob(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}

async function freeName(dir: DirHandle, name: string): Promise<string> {
  const dot = name.lastIndexOf(".");
  const base = dot > 0 ? name.slice(0, dot) : name;
  const ext = dot > 0 ? name.slice(dot) : "";
  for (let k = 1; k < 1000; k++) {
    const candidate = k === 1 ? name : `${base}-${k}${ext}`;
    try {
      await dir.getFileHandle(candidate);
    } catch {
      return candidate; // not there yet
    }
  }
  return `${base}-${Date.now()}${ext}`;
}

function supportsFolder(): boolean {
  return typeof window !== "undefined" && "showDirectoryPicker" in window;
}

function timeZoneName(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || "";
  } catch {
    return "";
  }
}

// ---------------------------------------------------------------- view

export default function DeliverView({ project, destinations }: { project: Project | null; destinations: Project[] }) {
  const items = useEditorStore((s) => s.items);
  const selected = useEditorStore((s) => s.selected);

  const [source, setSource] = useState<DeliverSource>(() => defaultSource(items, selected));
  const list = useMemo(() => sourceItems(items, source, selected), [items, source, selected]);
  const counts: Record<DeliverSource, number> = useMemo(
    () => ({
      picks: items.filter((i) => i.state.flag === "PICK").length,
      inEdit: items.filter((i) => i.state.inEdit).length,
      selection: selected.length,
      all: items.length,
    }),
    [items, selected],
  );
  const edited = list.filter((it) => it.state.recipe).length;
  const frameOf = useMemo(() => {
    const m: Record<string, number> = {};
    for (let i = 0; i < items.length; i++) m[items[i].photo.id] = i + 1;
    return m;
  }, [items]);

  const [tab, setTab] = useState<"export" | "publish">("export");
  const [progress, setProgress] = useState<Progress | null>(null);
  const stopRef = useRef(false);
  const busy = !!progress;

  return (
    <div className="h-full overflow-y-auto">
      <div className="mx-auto max-w-5xl px-4 pb-24 pt-5 md:px-6">
        {/* Source */}
        <section>
          <p className="sheet-label mb-2">What to deliver</p>
          <div className="grid grid-cols-2 gap-1 sm:flex sm:flex-wrap" role="group" aria-label="Photos to deliver">
            {(["picks", "inEdit", "selection", "all"] as DeliverSource[]).map((s) => (
              <button
                key={s}
                type="button"
                disabled={busy}
                onClick={() => setSource(s)}
                className={`h-11 border px-3 text-sm ${source === s ? "border-ink bg-ink text-white" : "border-neutral-300 bg-white hover:border-ink"}`}
                aria-pressed={source === s}
              >
                {SOURCE_LABEL[s]} <span className="font-mono text-xs opacity-80">{counts[s]}</span>
              </button>
            ))}
          </div>
          <p className="frame-meta mt-3">
            {plural(list.length, "frame")} · {edited} edited · {list.length - edited} as shot
          </p>
          {list.length ? (
            <ul className="mt-2 flex gap-2 overflow-x-auto pb-1" aria-label="Photos in this delivery">
              {list.slice(0, 14).map((it) => (
                <li key={it.photo.id} className="w-16 shrink-0">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={it.photo.thumb} alt={it.photo.filename} loading="lazy" className="block aspect-square w-16 bg-neutral-100 object-cover" />
                  <span className={`frame-no mt-0.5 block ${it.state.flag === "PICK" ? "is-picked" : ""}`}>{frameNo(frameOf[it.photo.id] ?? 0)}</span>
                </li>
              ))}
              {list.length > 14 ? (
                <li className="flex h-16 shrink-0 items-center px-2">
                  <span className="frame-meta">+{list.length - 14} more</span>
                </li>
              ) : null}
            </ul>
          ) : (
            <p className="mt-3 text-sm text-neutral-600">
              {source === "picks"
                ? "No picks yet. Pick photos in Cull (press P), or choose another source."
                : source === "inEdit"
                  ? "Nothing is in Edit yet. Send photos to Edit from Cull, or choose another source."
                  : source === "selection"
                    ? "Nothing is selected. Select photos in Cull or Edit first."
                    : "This project has no photos."}
            </p>
          )}
        </section>

        {/* Where to */}
        <div className="mt-6 grid grid-cols-2 border-b border-neutral-200" role="tablist" aria-label="Delivery">
          <button type="button" role="tab" aria-selected={tab === "export"} onClick={() => !busy && setTab("export")} className={`h-11 text-sm ${tab === "export" ? "tab-active" : "tab-inactive"}`}>
            Export to this device
          </button>
          <button type="button" role="tab" aria-selected={tab === "publish"} onClick={() => !busy && setTab("publish")} className={`h-11 text-sm ${tab === "publish" ? "tab-active" : "tab-inactive"}`}>
            Publish to a client gallery
          </button>
        </div>

        {progress ? (
          <div className="mt-5 border border-ink p-4" aria-live="polite">
            <div className="flex items-center gap-3">
              <p className="text-sm font-bold">{progress.label}</p>
              <span className="frame-meta ml-auto">
                {progress.done} / {progress.total}
              </span>
            </div>
            <div className="mt-2 h-1.5 w-full bg-neutral-200" role="progressbar" aria-valuemin={0} aria-valuemax={progress.total} aria-valuenow={progress.done}>
              <div className="h-full bg-ink transition-all" style={{ width: `${(100 * progress.done) / Math.max(1, progress.total)}%` }} />
            </div>
            <div className="mt-3 flex items-center gap-3">
              <span className="frame-meta">{etaText(progress.done, progress.total, Date.now() - progress.started)}</span>
              <button
                type="button"
                className="btn-secondary ml-auto h-11"
                onClick={() => {
                  stopRef.current = true;
                }}
              >
                Cancel
              </button>
            </div>
          </div>
        ) : null}

        {tab === "export" ? (
          <ExportPanel list={list} projectName={project?.name ?? "photos"} busy={busy} setProgress={setProgress} stopRef={stopRef} />
        ) : (
          <PublishPanel list={list} project={project} destinations={destinations} busy={busy} setProgress={setProgress} stopRef={stopRef} />
        )}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- export

function ExportPanel({
  list,
  projectName,
  busy,
  setProgress,
  stopRef,
}: {
  list: EditorItem[];
  projectName: string;
  busy: boolean;
  setProgress: (p: Progress | null) => void;
  stopRef: React.MutableRefObject<boolean>;
}) {
  const [format, setFormat] = useState<ExportFormat>("jpeg");
  const [quality, setQuality] = useState(90);
  const [space, setSpace] = useState<ColorSpace>("srgb");
  const [sizeMode, setSizeMode] = useState<SizeSpec["mode"]>("original");
  const [px, setPx] = useState(2048);
  const [pct, setPct] = useState(50);
  const [preset, setPreset] = useState<string>("original");
  const [custom, setCustom] = useState("{project}-{seq}");
  const [done, setDone] = useState("");
  const [folderOk, setFolderOk] = useState(false);

  useEffect(() => setFolderOk(supportsFolder()), []);

  const fmt = formatInfo(format);
  const size: SizeSpec = sizeMode === "original" ? { mode: "original" } : sizeMode === "long" ? { mode: "long", px } : { mode: "percent", pct };
  const template = preset === "custom" ? custom : EXPORT_NAME_PRESETS.find((p) => p.id === preset)?.template ?? "{original}";
  const names = useMemo(() => buildNames(list.map((it) => it.photo), template, { project: projectName, ext: fmt.ext }), [list, template, projectName, fmt.ext]);
  const example = names[0] ?? buildNames([{ filename: "IMG_0001.jpg" }], template, { project: projectName, ext: fmt.ext })[0];
  const big = format === "tiff" || format === "psd";

  const run = useCallback(
    async (target: "download" | "folder") => {
      if (!list.length) return;
      setDone("");
      let dir: DirHandle | null = null;
      if (target === "folder") {
        try {
          dir = (await (window as unknown as { showDirectoryPicker: (o: { mode: string }) => Promise<DirHandle> }).showDirectoryPicker({ mode: "readwrite" })) as DirHandle;
        } catch {
          return; // the photographer closed the folder picker
        }
      }
      stopRef.current = false;
      const total = list.length;
      const started = Date.now();
      setProgress({ label: `Exporting ${plural(total, "photo")}`, done: 0, total, started });
      const files: { name: string; bytes: Uint8Array }[] = [];
      let failed = 0;
      let written = 0;
      for (let i = 0; i < total; i++) {
        if (stopRef.current) break;
        const it = list[i];
        try {
          const img = await renderAt(it, size);
          const bytes = await encodeFor(img, format, space, quality);
          if (dir) {
            const name = await freeName(dir, names[i]);
            const fh = await dir.getFileHandle(name, { create: true });
            const w = await fh.createWritable();
            await w.write(bytes as BlobPart);
            await w.close();
            written++;
          } else files.push({ name: names[i], bytes });
        } catch {
          failed++;
        }
        setProgress({ label: `Exporting ${plural(total, "photo")}`, done: i + 1, total, started });
      }
      const stopped = stopRef.current;
      try {
        if (!dir && files.length === 1) {
          downloadBlob(new Blob([files[0].bytes as BlobPart], { type: fmt.mime }), files[0].name);
          written = 1;
        } else if (!dir && files.length > 1) {
          setProgress({ label: "Packing the zip file", done: total, total, started });
          const JSZip = (await import("jszip")).default;
          const zip = new JSZip();
          for (let i = 0; i < files.length; i++) zip.file(files[i].name, files[i].bytes, { binary: true, compression: "STORE" });
          const blob = await zip.generateAsync({ type: "blob", compression: "STORE" });
          downloadBlob(blob, zipName(projectName));
          written = files.length;
        }
      } catch {
        failed += files.length;
        written = 0;
      }
      setProgress(null);
      const parts = [written ? `${plural(written, "photo")} ${dir ? "saved into the folder" : "downloaded"}` : "Nothing was exported"];
      if (failed) parts.push(`${failed} could not be exported`);
      if (stopped) parts.push("stopped early");
      setDone(parts.join(" · "));
    },
    [list, size, format, space, quality, names, fmt.mime, projectName, setProgress, stopRef],
  );

  return (
    <div className="mt-5 grid gap-6 md:grid-cols-2">
      <div className="space-y-5">
        <div>
          <p className="label">Format</p>
          <div className="grid grid-cols-4 gap-1" role="group" aria-label="Format">
            {FORMATS.map((f) => (
              <button
                key={f.id}
                type="button"
                disabled={busy}
                onClick={() => setFormat(f.id)}
                className={`h-11 border text-sm font-bold ${format === f.id ? "border-ink bg-ink text-white" : "border-neutral-300 bg-white hover:border-ink"}`}
                aria-pressed={format === f.id}
              >
                {f.label}
              </button>
            ))}
          </div>
          <p className="mt-1 text-xs text-neutral-500">{fmt.note}</p>
        </div>

        {format === "jpeg" ? (
          <div>
            <label className="label" htmlFor="exp-quality">
              Quality <span className="normal-case tracking-normal">· {quality}</span>
            </label>
            <input id="exp-quality" type="range" min={50} max={100} value={quality} disabled={busy} onChange={(e) => setQuality(Number(e.target.value))} className="h-11 w-full accent-ink" />
            <div className="-mt-1 flex justify-between text-xs text-neutral-500">
              <span>Smaller file</span>
              <span>Best quality</span>
            </div>
          </div>
        ) : null}

        <div>
          <label className="label" htmlFor="exp-space">
            Colour space
          </label>
          <select id="exp-space" className="input h-11" value={effectiveSpace(format, space)} disabled={busy || format === "png"} onChange={(e) => setSpace(e.target.value as ColorSpace)}>
            {COLOR_SPACES.map((c) => (
              <option key={c.id} value={c.id}>
                {c.label}
              </option>
            ))}
          </select>
          {format === "png" ? <p className="mt-1 text-xs text-neutral-500">PNG exports are sRGB.</p> : null}
        </div>

        <div>
          <p className="label">Size</p>
          <div className="flex flex-wrap items-center gap-2">
            <select aria-label="Size" className="input h-11 w-44" value={sizeMode} disabled={busy} onChange={(e) => setSizeMode(e.target.value as SizeSpec["mode"])}>
              <option value="original">Original size</option>
              <option value="long">Long edge</option>
              <option value="percent">Percent</option>
            </select>
            {sizeMode === "long" ? (
              <label className="flex items-center gap-2">
                <input type="number" inputMode="numeric" min={16} max={20000} className="input h-11 w-28" value={px} disabled={busy} onChange={(e) => setPx(Math.max(16, Math.min(20000, Math.floor(Number(e.target.value) || 0))))} aria-label="Long edge in pixels" />
                <span className="text-sm text-neutral-600">px</span>
              </label>
            ) : sizeMode === "percent" ? (
              <label className="flex items-center gap-2">
                <input type="number" inputMode="numeric" min={1} max={100} className="input h-11 w-24" value={pct} disabled={busy} onChange={(e) => setPct(Math.max(1, Math.min(100, Math.floor(Number(e.target.value) || 0))))} aria-label="Percent of the original size" />
                <span className="text-sm text-neutral-600">%</span>
              </label>
            ) : null}
          </div>
          <p className="mt-1 text-xs text-neutral-500">Photos are never made larger than the original.</p>
        </div>
      </div>

      <div className="space-y-5">
        <div>
          <label className="label" htmlFor="exp-names">
            File names
          </label>
          <select id="exp-names" className="input h-11" value={preset} disabled={busy} onChange={(e) => setPreset(e.target.value)}>
            {EXPORT_NAME_PRESETS.map((p) => (
              <option key={p.id} value={p.id}>
                {p.label}
              </option>
            ))}
            <option value="custom">Custom</option>
          </select>
          {preset === "custom" ? (
            <>
              <input aria-label="Custom file name" className="input mt-2 h-11 font-mono" value={custom} disabled={busy} onChange={(e) => setCustom(e.target.value)} spellCheck={false} />
              <p className="mt-1 text-xs text-neutral-500">
                Use <span className="font-mono">{"{original}"}</span>, <span className="font-mono">{"{seq}"}</span>, <span className="font-mono">{"{seq4}"}</span>,{" "}
                <span className="font-mono">{"{date}"}</span> and <span className="font-mono">{"{project}"}</span>.
              </p>
            </>
          ) : null}
          <p className="frame-meta mt-2 !normal-case break-all">Example: {example}</p>
        </div>

        <div className="border-t border-neutral-200 pt-4">
          <button type="button" className="btn-primary h-11 w-full" disabled={busy || !list.length} onClick={() => run("download")}>
            {list.length > 1 ? `Export ${plural(list.length, "photo")} as a zip` : list.length ? "Export 1 photo" : "Export"}
          </button>
          {folderOk ? (
            <button type="button" className="btn-secondary mt-2 h-11 w-full" disabled={busy || !list.length} onClick={() => run("folder")}>
              Save into a folder
            </button>
          ) : null}
          {big && list.length > 10 ? (
            <p className="mt-2 text-xs text-neutral-500">
              {fmt.label} files are large.{folderOk ? " Saving into a folder uses less memory than a zip." : " Export in smaller batches if your device runs low on memory."}
            </p>
          ) : null}
          <p className="mt-2 text-xs text-neutral-500">Every photo is rendered on this device, one at a time. Nothing is uploaded.</p>
          {done ? (
            <p className="mt-3 text-sm font-medium text-ok-700" role="status">
              {done}
            </p>
          ) : null}
        </div>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- publish

function PublishPanel({
  list,
  project,
  destinations,
  busy,
  setProgress,
  stopRef,
}: {
  list: EditorItem[];
  project: Project | null;
  destinations: Project[];
  busy: boolean;
  setProgress: (p: Progress | null) => void;
  stopRef: React.MutableRefObject<boolean>;
}) {
  const uploadable = list.filter((it) => !it.photo.local);
  const localCount = list.length - uploadable.length;
  const [dest, setDest] = useState<PublishDest>({
    kind: project ? "existing" : "new",
    newName: project ? `${project.name} · Finals` : "",
    collectionId: project?.id ?? destinations[0]?.id ?? "",
    setMode: "default",
    setId: "",
    newSetName: "",
  });
  const [sizeId, setSizeId] = useState("2560");
  const [watermark, setWatermark] = useState(false);
  const [when, setWhen] = useState<"now" | "later">("now");
  const initial = useMemo(() => defaultSchedule(), []);
  const [date, setDate] = useState(initial.date);
  const [time, setTime] = useState(initial.time);
  const [email, setEmail] = useState("");
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [note, setNote] = useState("");
  const [result, setResult] = useState<{ text: string; collectionId: string; name: string } | null>(null);
  const [deliveries, setDeliveries] = useState<Delivery[]>([]);
  const [watchIds, setWatchIds] = useState<string[]>(project ? [project.id] : []);
  const [names, setNames] = useState<Record<string, string>>(() => {
    const m: Record<string, string> = {};
    destinations.forEach((d) => (m[d.id] = d.name));
    return m;
  });
  const tz = useMemo(() => timeZoneName(), []);

  const chosen = destinations.find((d) => d.id === dest.collectionId) ?? null;
  const iso = when === "later" ? localToIso(date, time) : null;
  const schedErr = when === "later" ? scheduleProblem(iso) : "";
  const emailErr = email.trim() && !isEmailish(email) ? "Check the email address" : "";
  const problem = !uploadable.length ? "" : destProblem(dest) || schedErr || emailErr;

  const loadDeliveries = useCallback(async (ids: string[]) => {
    const all: Delivery[] = [];
    for (let i = 0; i < ids.length; i++) {
      try {
        const res = await fetch(`/api/editor/deliveries?collectionId=${encodeURIComponent(ids[i])}`, { cache: "no-store" });
        if (!res.ok) continue;
        const json = (await res.json()) as { deliveries?: Delivery[] };
        if (Array.isArray(json.deliveries)) all.push(...json.deliveries);
      } catch {
        // skip that gallery
      }
    }
    all.sort((a, b) => (a.publishAt < b.publishAt ? 1 : -1));
    setDeliveries(all);
  }, []);

  useEffect(() => {
    if (watchIds.length) void loadDeliveries(watchIds);
  }, [watchIds, loadDeliveries]);

  async function cancelDelivery(id: string) {
    setError("");
    const res = await fetch(`/api/editor/deliveries?id=${encodeURIComponent(id)}`, { method: "DELETE" });
    const json = (await res.json().catch(() => ({}))) as { error?: string };
    if (!res.ok) setError(json.error || "Could not cancel that delivery");
    else setResult(null);
    setNote(res.ok ? "Delivery cancelled. Those photos stay hidden from the client until you publish them in the gallery." : "");
    await loadDeliveries(watchIds);
  }

  async function publish() {
    if (!uploadable.length || problem) return;
    setError("");
    setNote("");
    setResult(null);
    stopRef.current = false;
    const scheduled = when === "later";
    const notify = email.trim();
    // Hidden until release when scheduled, or when the client should get an email on release.
    const hidden = scheduled || !!notify;
    const px = PUBLISH_SIZES.find((s) => s.id === sizeId)?.px ?? null;
    const size: SizeSpec = px ? { mode: "long", px } : { mode: "original" };
    const total = uploadable.length;
    const started = Date.now();
    const label = scheduled ? `Preparing ${plural(total, "photo")} for delivery` : `Publishing ${plural(total, "photo")}`;
    setProgress({ label, done: 0, total, started });

    let created: { collectionId: string; setId: string } | null = null;
    const newIds: string[] = [];
    let failed = 0;
    let fatal = "";
    for (let i = 0; i < total; i++) {
      if (stopRef.current) break;
      const it = uploadable[i];
      try {
        const img = await renderAt(it, size);
        const dataUrl = await toDataUrl(img, "image/jpeg", 0.92);
        const res = await fetch("/api/editor/save", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            photoId: it.photo.id,
            sourcePhotoId: it.photo.id,
            dataUrl,
            filename: it.photo.filename,
            label: "edited",
            watermark,
            ...(hidden ? { hidden: true } : {}),
            ...saveDestination(dest, created),
          }),
        });
        const json = (await res.json().catch(() => ({}))) as { id?: string; collectionId?: string; photo?: { setId?: string }; error?: string };
        if (!res.ok || !json.id) {
          failed++;
          // A wrong destination fails every photo the same way: stop at once.
          if (res.status === 404 || res.status === 403 || res.status === 401) {
            fatal = json.error || "Could not publish to that gallery";
            break;
          }
        } else {
          newIds.push(json.id);
          if (!created && json.collectionId && json.photo?.setId) created = { collectionId: json.collectionId, setId: json.photo.setId };
        }
      } catch {
        failed++;
      }
      setProgress({ label, done: i + 1, total, started });
    }
    const stopped = stopRef.current;
    const galleryId = created?.collectionId ?? (dest.kind === "existing" ? dest.collectionId : "");
    const galleryName = dest.kind === "new" ? dest.newName.trim() : names[dest.collectionId] ?? "the gallery";
    if (created && dest.kind === "new") setNames((m) => ({ ...m, [created!.collectionId]: galleryName }));

    let text = "";
    if (!newIds.length) {
      text = "";
      setError(fatal || "Nothing was published. Check your connection and try again.");
    } else if (hidden && !stopped && created) {
      // Release now (with the email) or at the scheduled time.
      const publishAt = scheduled && iso ? iso : new Date().toISOString();
      const res = await fetch("/api/editor/deliveries", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          collectionId: created.collectionId,
          setId: created.setId,
          photoIds: newIds,
          publishAt,
          ...(notify ? { notifyEmail: notify } : {}),
          ...(message.trim() ? { message: message.trim() } : {}),
        }),
      });
      const json = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        setError(`${plural(newIds.length, "photo")} saved but kept hidden: ${json.error || "the delivery could not be scheduled"}. Publish them from the gallery when ready.`);
      } else {
        text = scheduled
          ? `${plural(newIds.length, "photo")} scheduled for ${formatWhen(publishAt)} in ${galleryName}${notify ? `. ${notify} gets an email when they go live.` : "."}`
          : `${plural(newIds.length, "photo")} published to ${galleryName}${notify ? ` and ${notify} was emailed.` : "."}`;
      }
    } else if (hidden && stopped) {
      text = `Stopped. ${plural(newIds.length, "photo")} were saved to ${galleryName} but stay hidden from the client until you publish them.`;
    } else {
      text = `${plural(newIds.length, "photo")} published to ${galleryName}.${stopped ? " Stopped before the rest." : ""}`;
    }
    if (failed && newIds.length) text += ` ${failed} could not be published.`;
    setProgress(null);
    if (text && galleryId) setResult({ text, collectionId: galleryId, name: galleryName });
    if (galleryId && !watchIds.includes(galleryId)) setWatchIds((w) => w.concat(galleryId));
    else if (galleryId) void loadDeliveries(watchIds);
  }

  const scheduledList = deliveries.filter((d) => d.status === "scheduled");
  const pastList = deliveries.filter((d) => d.status !== "scheduled").slice(0, 5);

  return (
    <div className="mt-5 grid gap-6 md:grid-cols-2">
      <div className="space-y-5">
        <div>
          <p className="label">Gallery</p>
          <div className="grid grid-cols-2 gap-1" role="radiogroup" aria-label="Gallery">
            {(["existing", "new"] as const).map((k) => (
              <button
                key={k}
                type="button"
                role="radio"
                aria-checked={dest.kind === k}
                disabled={busy || (k === "existing" && !destinations.length)}
                onClick={() => setDest({ ...dest, kind: k })}
                className={`h-11 border text-sm ${dest.kind === k ? "border-ink bg-ink text-white" : "border-neutral-300 bg-white hover:border-ink"}`}
              >
                {k === "existing" ? "Existing gallery" : "New gallery"}
              </button>
            ))}
          </div>
          {dest.kind === "new" ? (
            <input className="input mt-2 h-11" aria-label="New gallery name" placeholder="Gallery name" value={dest.newName} disabled={busy} onChange={(e) => setDest({ ...dest, newName: e.target.value })} maxLength={120} />
          ) : (
            <select aria-label="Gallery" className="input mt-2 h-11" value={dest.collectionId} disabled={busy} onChange={(e) => setDest({ ...dest, collectionId: e.target.value, setMode: "default", setId: "" })}>
              {destinations.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name}
                </option>
              ))}
            </select>
          )}
        </div>

        {dest.kind === "existing" && chosen ? (
          <div>
            <label className="label" htmlFor="pub-set">
              Set
            </label>
            <select
              id="pub-set"
              className="input h-11"
              disabled={busy}
              value={dest.setMode === "existing" ? dest.setId : dest.setMode === "new" ? "__new" : ""}
              onChange={(e) => {
                const v = e.target.value;
                if (v === "__new") setDest({ ...dest, setMode: "new", setId: "" });
                else if (v) setDest({ ...dest, setMode: "existing", setId: v });
                else setDest({ ...dest, setMode: "default", setId: "" });
              }}
            >
              <option value="">{chosen.sets[0] ? `${chosen.sets[0].name} (first set)` : "First set"}</option>
              {chosen.sets.slice(1).map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
              <option value="__new">New set…</option>
            </select>
            {dest.setMode === "new" ? (
              <input className="input mt-2 h-11" aria-label="New set name" placeholder="Set name, e.g. Finals" value={dest.newSetName} disabled={busy} maxLength={80} onChange={(e) => setDest({ ...dest, newSetName: e.target.value })} />
            ) : null}
          </div>
        ) : dest.kind === "new" ? (
          <p className="text-xs text-neutral-500">The new gallery starts with one set, Highlights. It is saved as a draft for you to share.</p>
        ) : null}

        <div>
          <label className="label" htmlFor="pub-size">
            Size
          </label>
          <select id="pub-size" className="input h-11" value={sizeId} disabled={busy} onChange={(e) => setSizeId(e.target.value)}>
            {PUBLISH_SIZES.map((s) => (
              <option key={s.id} value={s.id}>
                {s.px ? `${s.label} long edge` : "Original size"}
              </option>
            ))}
          </select>
        </div>

        <label className="flex min-h-[44px] items-center gap-3 text-sm">
          <PxToggle checked={watermark} onChange={setWatermark} disabled={busy} label="Watermark" />
          <span>Watermark these photos</span>
        </label>
      </div>

      <div className="space-y-5">
        <div>
          <p className="label">When</p>
          <div className="grid grid-cols-2 gap-1" role="radiogroup" aria-label="When">
            {(["now", "later"] as const).map((k) => (
              <button
                key={k}
                type="button"
                role="radio"
                aria-checked={when === k}
                disabled={busy}
                onClick={() => setWhen(k)}
                className={`h-11 border text-sm ${when === k ? "border-ink bg-ink text-white" : "border-neutral-300 bg-white hover:border-ink"}`}
              >
                {k === "now" ? "Deliver now" : "Schedule"}
              </button>
            ))}
          </div>
          {when === "later" ? (
            <div className="mt-2">
              <div className="flex gap-2">
                <input type="date" aria-label="Delivery date" className="input h-11" value={date} disabled={busy} onChange={(e) => setDate(e.target.value)} />
                <input type="time" aria-label="Delivery time" className="input h-11 w-32" value={time} disabled={busy} onChange={(e) => setTime(e.target.value)} />
              </div>
              <p className={`mt-1 text-xs ${schedErr ? "text-brand-600" : "text-neutral-500"}`}>
                {schedErr || `Goes live ${iso ? formatWhen(iso) : ""}, your time${tz ? ` (${tz.replace(/_/g, " ")})` : ""}. The photos stay hidden until then.`}
              </p>
            </div>
          ) : null}
        </div>

        <div>
          <label className="label" htmlFor="pub-email">
            Email the client when it goes live (optional)
          </label>
          <input id="pub-email" type="email" inputMode="email" autoComplete="off" className="input h-11" placeholder="client@example.com" value={email} disabled={busy} onChange={(e) => setEmail(e.target.value)} />
          {emailErr ? <p className="mt-1 text-xs text-brand-600">{emailErr}</p> : null}
          {email.trim() ? (
            <textarea aria-label="Short message to the client" className="input mt-2" rows={3} maxLength={500} placeholder="A short note for your client (optional)" value={message} disabled={busy} onChange={(e) => setMessage(e.target.value)} />
          ) : null}
        </div>

        <div className="border-t border-neutral-200 pt-4">
          <button type="button" className="btn-primary h-11 w-full" disabled={busy || !uploadable.length || !!problem} onClick={publish}>
            {!uploadable.length ? "Nothing to publish" : when === "later" ? `Schedule ${plural(uploadable.length, "photo")}` : `Publish ${plural(uploadable.length, "photo")}`}
          </button>
          {problem ? <p className="mt-1 text-xs text-neutral-500">{problem}</p> : null}
          {localCount ? <p className="mt-1 text-xs text-neutral-500">{plural(localCount, "photo")} opened from this device can be exported, not published.</p> : null}
          <p className="mt-2 text-xs text-neutral-500">Each photo is rendered with its edits on this device and saved as a new photo. Your originals are never changed.</p>
          {error ? (
            <p className="mt-3 text-sm text-brand-600" role="alert">
              {error}
            </p>
          ) : null}
          {result ? (
            <div className="mt-3 border border-ok-200 bg-ok-50 p-3 text-sm text-ok-800" role="status">
              <p>{result.text}</p>
              <Link href={`/collections/${result.collectionId}`} className="mt-1 inline-flex min-h-[44px] items-center font-bold text-ink underline underline-offset-4">
                Open {result.name}
              </Link>
            </div>
          ) : null}
        </div>
      </div>

      {scheduledList.length || pastList.length ? (
        <section className="md:col-span-2">
          <p className="sheet-label mb-1">Scheduled deliveries</p>
          {note ? <p className="mb-2 text-sm text-neutral-700">{note}</p> : null}
          {scheduledList.length ? null : <p className="text-sm text-neutral-600">Nothing is waiting to go out.</p>}
          <ul>
            {scheduledList.concat(pastList).map((d) => (
              <li key={d.id} className="sheet-row">
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-bold">
                    {plural(d.photoIds.length, "photo")} · {names[d.collectionId] ?? "Gallery"}
                  </p>
                  <p className="frame-meta truncate">
                    {d.status === "scheduled" ? formatWhen(d.publishAt) : d.status === "published" ? `Published ${formatWhen(d.publishedAt ?? d.publishAt)}` : "Cancelled"}
                    {d.notifyEmail ? ` · email ${d.notifyEmail}` : ""}
                  </p>
                </div>
                {d.status === "scheduled" ? (
                  <button type="button" className="btn-secondary h-11 shrink-0" onClick={() => cancelDelivery(d.id)}>
                    Cancel
                  </button>
                ) : (
                  <span className="frame-meta shrink-0">{d.status}</span>
                )}
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  );
}
