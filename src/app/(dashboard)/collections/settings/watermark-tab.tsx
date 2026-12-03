"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { PxToggle } from "@/components/px-toggle";
import { ensureDefaultPreset } from "./default-preset";

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="py-4 grid sm:grid-cols-[180px_1fr] gap-3 items-start">
      <p className="text-sm font-medium text-neutral-900 pt-1.5">{label}</p>
      <div>{children}</div>
    </div>
  );
}

type Initial = {
  enabled: boolean;
  mode: "text" | "image";
  text: string;
  imageUrl: string;
  position: string;
  opacity: number;
  scale: number;
};

// GLE-211: Settings > Watermark. Uses the existing account watermark design
// fields; the on/off switch is the default preset's watermark setting (new
// collections), and "All photos" also switches it on for existing collections.
export function WatermarkTab({
  initial,
  defaultPresetId,
  collectionIds,
  positions,
}: {
  initial: Initial;
  defaultPresetId: string;
  collectionIds: string[];
  positions: { id: string; label: string }[];
}) {
  const router = useRouter();
  const [v, setV] = useState(initial);
  const [applyTo, setApplyTo] = useState<"all" | "new">("new");
  const [preview, setPreview] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    const t = setTimeout(() => {
      const q = new URLSearchParams({
        mode: v.mode,
        text: v.text,
        position: v.position,
        opacity: String(v.opacity),
        scale: String(v.scale),
        t: String(Date.now()),
      });
      setPreview(`/api/account/watermark?${q.toString()}`);
    }, 250);
    return () => clearTimeout(t);
  }, [v.mode, v.text, v.position, v.opacity, v.scale, v.imageUrl]);

  async function uploadImage(file: File) {
    const fd = new FormData();
    fd.append("file", file);
    const res = await fetch("/api/account/watermark", { method: "POST", body: fd });
    const data = await res.json().catch(() => ({}));
    if (res.ok) setV({ ...v, mode: "image", imageUrl: data.url ?? v.imageUrl });
    setMsg({ ok: res.ok, text: res.ok ? "Watermark image uploaded" : data.error || "Upload failed" });
  }

  async function save() {
    setBusy(true);
    setMsg(null);
    const res = await fetch("/api/account", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        watermarkMode: v.mode,
        watermarkText: v.text,
        watermarkPosition: v.position,
        watermarkOpacity: v.opacity,
        watermarkScale: v.scale,
      }),
    });
    let ok = res.ok;
    if (ok) {
      const presetId = await ensureDefaultPreset(defaultPresetId);
      if (presetId) {
        const r = await fetch(`/api/presets/${presetId}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ settings: { watermark: v.enabled } }),
        });
        ok = r.ok;
      } else ok = false;
    }
    if (ok && applyTo === "all") {
      for (const id of collectionIds) {
        await fetch(`/api/collections/${id}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ watermark: v.enabled }),
        });
      }
    }
    setBusy(false);
    setMsg({ ok, text: ok ? "Watermark settings saved" : "Could not save" });
    if (ok) router.refresh();
  }

  return (
    <div className="grid lg:grid-cols-[1fr_360px] gap-8 max-w-5xl">
      <div className="divide-y divide-neutral-100">
        <div className="pb-4 flex items-center justify-between">
          <div>
            <p className="text-sm font-medium text-neutral-900">Watermark</p>
            <p className="text-xs text-neutral-500 mt-0.5">Show a watermark on gallery previews. Original files are never changed.</p>
          </div>
          <PxToggle checked={v.enabled} onChange={(on) => setV({ ...v, enabled: on })} label="Watermark" />
        </div>
        <Row label="Type">
          <div className="flex gap-5 text-sm">
            {(["text", "image"] as const).map((m) => (
              <label key={m} className="flex items-center gap-2">
                <input type="radio" checked={v.mode === m} onChange={() => setV({ ...v, mode: m })} />
                {m === "text" ? "Text" : "Image"}
              </label>
            ))}
          </div>
        </Row>
        {v.mode === "text" ? (
          <Row label="Watermark Text">
            <input className="input" value={v.text} onChange={(e) => setV({ ...v, text: e.target.value })} />
          </Row>
        ) : (
          <Row label="Watermark Image">
            <div className="flex items-center gap-3">
              {v.imageUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={v.imageUrl} alt="Watermark" className="max-h-10 max-w-[140px] object-contain border border-neutral-200 rounded p-1" />
              ) : null}
              <label className="btn-secondary cursor-pointer">
                {v.imageUrl ? "Change Image" : "Upload Image"}
                <input type="file" accept="image/png,image/jpeg,image/webp,image/svg+xml" className="hidden" onChange={(e) => e.target.files?.[0] && uploadImage(e.target.files[0])} />
              </label>
            </div>
          </Row>
        )}
        <Row label="Position">
          <div className="flex flex-wrap gap-x-5 gap-y-2 text-sm">
            {positions.map((p) => (
              <label key={p.id} className="flex items-center gap-2">
                <input type="radio" checked={v.position === p.id} onChange={() => setV({ ...v, position: p.id })} />
                {p.label}
              </label>
            ))}
          </div>
        </Row>
        <Row label="Opacity">
          <div className="flex items-center gap-3">
            <input type="range" min={5} max={100} value={v.opacity} onChange={(e) => setV({ ...v, opacity: Number(e.target.value) })} className="w-full" />
            <span className="text-xs text-neutral-500 w-10 text-right">{v.opacity}%</span>
          </div>
        </Row>
        <Row label="Size">
          <div className="flex items-center gap-3">
            <input type="range" min={5} max={90} value={v.scale} onChange={(e) => setV({ ...v, scale: Number(e.target.value) })} className="w-full" />
            <span className="text-xs text-neutral-500 w-10 text-right">{v.scale}%</span>
          </div>
        </Row>
        <Row label="Apply to">
          <div className="flex gap-5 text-sm">
            <label className="flex items-center gap-2">
              <input type="radio" checked={applyTo === "all"} onChange={() => setApplyTo("all")} />
              All photos
            </label>
            <label className="flex items-center gap-2">
              <input type="radio" checked={applyTo === "new"} onChange={() => setApplyTo("new")} />
              New photos only
            </label>
          </div>
        </Row>
        <div className="pt-5 flex items-center gap-3">
          <button className="btn-primary" onClick={save} disabled={busy}>
            {busy ? "Saving…" : "Save"}
          </button>
          {msg && <span className={`text-sm ${msg.ok ? "text-emerald-600" : "text-red-600"}`}>{msg.text}</span>}
        </div>
      </div>
      <div>
        <p className="text-xs font-semibold uppercase tracking-wider text-neutral-500 mb-2">Preview</p>
        {preview ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={preview} alt="Watermark preview" className="w-full rounded border border-neutral-200" />
        ) : (
          <div className="aspect-[3/2] rounded border border-neutral-200 bg-neutral-50" />
        )}
      </div>
    </div>
  );
}
