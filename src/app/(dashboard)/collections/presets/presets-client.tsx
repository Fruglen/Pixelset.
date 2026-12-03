"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { PALETTES, FONT_PAIRINGS, COVER_STYLES } from "@/lib/design";
import { CURATED_PRESETS } from "@/lib/curated-presets";
import { EmptyState } from "@/components/empty-state";
import { ImagesIcon } from "@/components/icons";

export default function PresetsClient({
  presets,
  embedded = false,
}: {
  presets: { id: string; name: string; settings: string }[];
  /** GLE-211: rendered inside Client Gallery > Settings > Presets. */
  embedded?: boolean;
}) {
  const router = useRouter();
  const [installing, setInstalling] = useState<string | null>(null);

  async function addPreset() {
    const name = prompt("Preset name:");
    if (!name || !name.trim()) return;
    await fetch("/api/presets", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: name.trim(), settings: {} }),
    });
    router.refresh();
  }

  async function rename(id: string, current: string) {
    const name = prompt("Preset name:", current);
    if (!name || name === current) return;
    await fetch(`/api/presets/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name }),
    });
    router.refresh();
  }

  async function remove(id: string) {
    if (!confirm("Delete this preset?")) return;
    await fetch(`/api/presets/${id}`, { method: "DELETE" });
    router.refresh();
  }

  async function setAutoPassword(id: string, on: boolean) {
    await fetch(`/api/presets/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ autoPassword: on }),
    });
    router.refresh();
  }

  async function installCurated(curatedId: string) {
    const curated = CURATED_PRESETS.find((c) => c.id === curatedId);
    if (!curated) return;
    setInstalling(curatedId);
    await fetch("/api/presets", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: curated.name, settings: curated.settings }),
    });
    setInstalling(null);
    router.refresh();
  }

  const installedCuratedIds = new Set(
    CURATED_PRESETS.filter((c) => presets.some((p) => p.name === c.name)).map((c) => c.id)
  );

  return (
    <div className="max-w-2xl">
      {embedded ? (
        <div className="flex items-start justify-between gap-6 mb-8">
          <div>
            <h2 className="text-lg font-semibold text-neutral-900">Collection Presets</h2>
            <p className="text-sm text-neutral-500 mt-1">
              Presets apply your default settings when creating a new collection. Save one from any collection via
              Settings → “Save as Preset”.
            </p>
          </div>
          <button className="btn-primary shrink-0" onClick={addPreset}>
            + Add Preset
          </button>
        </div>
      ) : (
      <div className="flex items-center justify-between mb-6">
        <div>
          <Link href="/collections" className="text-xs text-neutral-500 hover:underline">
            ← Collections
          </Link>
          <h1 className="font-display text-2xl mt-1">Collection Presets</h1>
          <p className="text-sm text-neutral-500">
            Save a collection’s Design, Privacy, Download and Expiry settings as a preset, then apply it
            when creating a new collection. Create one from any collection via Settings → “Save as
            Preset”.
          </p>
        </div>
      </div>
      )}

      {/* GLE-167: Curated Presets */}
      <div className="mb-10">
        <h2 className="font-medium text-lg mb-2">Curated Presets</h2>
        <p className="text-sm text-neutral-500 mb-4">
          Professional starting points for different photography niches. Install any preset to add it to your library.
        </p>
        <div className="grid grid-cols-2 gap-3">
          {CURATED_PRESETS.map((c) => {
            const palette = PALETTES.find((x) => x.id === c.settings.palette);
            const installed = installedCuratedIds.has(c.id);
            return (
              <div key={c.id} className="card p-4 flex flex-col">
                <div className="flex items-center gap-3 mb-2">
                  {palette && (
                    <span
                      className="h-8 w-8 rounded-full border border-neutral-200 shrink-0"
                      style={{ background: palette.accent }}
                    />
                  )}
                  <div className="flex-1 min-w-0">
                    <p className="font-medium text-sm truncate">{c.name}</p>
                    <p className="text-xs text-neutral-400">{c.niche}</p>
                  </div>
                </div>
                <p className="text-xs text-neutral-500 flex-1 mb-3">{c.description}</p>
                <button
                  className={installed ? "btn-secondary !py-1 opacity-50 cursor-default" : "btn-primary !py-1"}
                  onClick={() => !installed && installCurated(c.id)}
                  disabled={installing === c.id || installed}
                >
                  {installed ? "Installed" : installing === c.id ? "Installing…" : "Install"}
                </button>
              </div>
            );
          })}
        </div>
      </div>

      <h2 className="font-medium text-lg mb-2">Your Presets</h2>
      {presets.length === 0 ? (
        <EmptyState icon={ImagesIcon} line="No custom presets yet. Open a collection's settings and press Save as Preset." ctaLabel="Open collections" ctaHref="/collections" />
      ) : (
        <div className="space-y-3">
          {presets.map((p) => {
            let s: Record<string, unknown> = {};
            try {
              s = JSON.parse(p.settings);
            } catch {}
            const palette = PALETTES.find((x) => x.id === s.palette);
            const font = FONT_PAIRINGS.find((x) => x.id === s.fontPairing);
            const cover = COVER_STYLES.find((x) => x.id === s.coverStyle);
            return (
              <div key={p.id} className="card p-4 flex items-center justify-between">
                <div className="flex items-center gap-3">
                  {palette && (
                    <span
                      className="h-8 w-8 rounded-full border border-neutral-200"
                      style={{ background: palette.accent }}
                    />
                  )}
                  <div>
                    <p className="font-medium text-sm">{p.name}</p>
                    <p className="text-xs text-neutral-500">
                      {[
                        cover ? `Cover: ${cover.name}` : null,
                        font ? `Type: ${font.name}` : null,
                        palette ? `Palette: ${palette.name}` : null,
                        s.downloadEnabled === false ? "Downloads off" : null,
                        s.pinEnabled ? "PIN required" : null,
                        s.emailRegistration ? "Email gate" : null,
                        s.watermark ? "Watermarked" : null,
                        s.autoPassword ? "Auto password" : null,
                      ]
                        .filter(Boolean)
                        .join(" · ")}
                    </p>
                    <label className="flex items-center gap-2 text-xs text-neutral-500 mt-1.5">
                      <input
                        type="checkbox"
                        checked={s.autoPassword === true}
                        onChange={(e) => setAutoPassword(p.id, e.target.checked)}
                      />
                      Auto-generate a fresh gallery password for each collection this preset is applied to
                    </label>
                  </div>
                </div>
                <div className="flex gap-2">
                  <button className="btn-secondary !py-1" onClick={() => rename(p.id, p.name)}>
                    Rename
                  </button>
                  <button className="btn-danger !py-1" onClick={() => remove(p.id)}>
                    Delete
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
