"use client";

// E23 Retouch.
// - Heal: tap (or drag) on the photo to add spots; the source is picked
//   automatically (findHealSource). Tap a circle to remove it.
// - Remove (on this device): paint over an object; the painted path is
//   covered with heal spots, each with its own picked source. It stays a
//   normal part of the recipe (recipe.heal), so it is non-destructive, can be
//   undone, cleared, and synced nowhere.
// - AI Erase / AI Generate: paint an area (and describe it for Generate).
//   The current base picture (original, or the previous AI result; heal
//   spots are not baked in) and the mask go to /api/editor/ai-retouch; the
//   stored result becomes recipe.retouchUrl and the pipeline starts from it.

import { useEffect, useState } from "react";
import { cloneRecipe } from "@/lib/editor/recipe";
import { loadOriginal, toDataUrl } from "../render-client";
import { MAX_HEAL_SPOTS, strokesToMaskImage, type SliderDef } from "../edit-logic";
import { useEdit, type RetouchMode } from "./edit-context";
import { Chip, Note, Slider, jsonFetch } from "./ui";

const SIZE: SliderDef = { path: "healSize", label: "Size", min: 0.3, max: 15, step: 0.1, def: 2, decimals: 1, unit: "%" };
const MODES: { id: RetouchMode; label: string; ai?: boolean }[] = [
  { id: "heal", label: "Heal" },
  { id: "remove", label: "Remove" },
  { id: "erase", label: "AI Erase", ai: true },
  { id: "generate", label: "AI Generate", ai: true },
];

interface Credits {
  used: number;
  limit: number;
  connected: boolean;
}

export default function RetouchPanel() {
  const { recipe, apply, tool, setTool, item } = useEdit();
  const [credits, setCredits] = useState<Credits | null>(null);
  const [prompt, setPrompt] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const local = !!item.photo.local || item.photo.id.startsWith("local:");
  const ai = tool.retouchMode === "erase" || tool.retouchMode === "generate";

  useEffect(() => {
    if (!ai || credits) return;
    let live = true;
    jsonFetch<Credits>("/api/editor/ai-credits").then((r) => {
      if (live && r.ok) setCredits(r.data);
    });
    return () => {
      live = false;
    };
  }, [ai, credits]);

  async function runAi() {
    setMsg("");
    if (!tool.aiStrokes.length) {
      setMsg("Paint over the area to change first.");
      return;
    }
    if (tool.retouchMode === "generate" && !prompt.trim()) {
      setMsg("Describe what to put in the painted area.");
      return;
    }
    setBusy(true);
    try {
      // The base the recipe starts from (original or previous AI result), not healed.
      const base = await loadOriginal(item.photo, 2560, recipe);
      const maskImg = strokesToMaskImage(tool.aiStrokes, base.width, base.height);
      const image = await toDataUrl(base, "image/jpeg", 0.92);
      const mask = await toDataUrl(maskImg, "image/png");
      const res = await jsonFetch<{ url: string; credits?: { used: number; limit: number } }>("/api/editor/ai-retouch", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ photoId: item.photo.id, mode: tool.retouchMode, prompt: prompt.trim() || undefined, mask, image }),
      });
      const c = res.ok ? res.data.credits : (res.data?.credits as { used: number; limit: number } | undefined);
      if (c) setCredits({ used: c.used, limit: c.limit, connected: true });
      if (!res.ok) {
        if (res.status === 503 || res.data?.connected === false) setMsg("AI is not connected yet, so AI Erase and Generate are off. Heal and Remove work on this device.");
        else if (res.status === 402) setMsg("You have used all your generative AI credits for this month. Heal and Remove still work.");
        else setMsg(res.error);
        return;
      }
      const r = cloneRecipe(recipe);
      r.retouchUrl = res.data.url;
      apply(r);
      setTool({ aiStrokes: [] });
      setMsg("Done. Undo with Ctrl+Z, or remove all AI retouching below.");
    } catch {
      setMsg("Could not prepare the photo for AI retouch.");
    } finally {
      setBusy(false);
    }
  }

  const spots = recipe.heal.length;
  const left = credits ? Math.max(0, credits.limit - credits.used) : null;

  return (
    <div className="space-y-3 py-2">
      <div className="grid grid-cols-2 gap-1.5">
        {MODES.map((m) => (
          <Chip key={m.id} active={tool.retouchMode === m.id} onClick={() => { setMsg(""); setTool({ retouchMode: m.id }); }}>
            {m.label}
          </Chip>
        ))}
      </div>

      <Slider def={SIZE} value={Math.round(tool.healSize * 1000) / 10} onChange={(v) => setTool({ healSize: v / 100 })} />

      {tool.retouchMode === "heal" && <Note>Tap a spot or blemish to heal it, or drag along a line. The source is picked for you. Tap a circle again to remove it.</Note>}
      {tool.retouchMode === "remove" && (
        <Note>Paint over a small object to remove it on this device. The painted path becomes heal spots, so you can undo or clear it any time.</Note>
      )}

      {!ai && (
        <div className="flex items-center justify-between border-t border-neutral-200 pt-2">
          <span className="frame-meta">
            {spots} / {MAX_HEAL_SPOTS} spots
          </span>
          {spots > 0 && (
            <span className="flex gap-3">
              <button type="button" className="min-h-[44px] font-mono text-[11px] uppercase text-neutral-500 hover:text-ink" onClick={() => apply({ ...cloneRecipe(recipe), heal: recipe.heal.slice(0, -1) })}>
                Remove last
              </button>
              <button type="button" className="min-h-[44px] font-mono text-[11px] uppercase text-neutral-500 hover:text-ink" onClick={() => apply({ ...cloneRecipe(recipe), heal: [] })}>
                Clear all
              </button>
            </span>
          )}
        </div>
      )}

      {ai && (
        <div className="space-y-2">
          {local ? (
            <Note tone="warn">AI retouch works on photos in a gallery. Upload this photo to a project first.</Note>
          ) : credits && !credits.connected ? (
            <Note tone="warn">AI is not connected yet, so AI Erase and Generate are off. Heal and Remove work on this device.</Note>
          ) : (
            <>
              <Note>
                {tool.retouchMode === "erase" ? "Paint over what to erase, then press Erase." : "Paint the area to change and describe what should be there."} Each run uses one generative credit.
              </Note>
              {tool.retouchMode === "generate" && (
                <div>
                  <label className="label" htmlFor="gen-prompt">
                    Describe it
                  </label>
                  <input id="gen-prompt" className="input" value={prompt} maxLength={500} onChange={(e) => setPrompt(e.target.value)} placeholder="e.g. a clear blue sky" />
                </div>
              )}
              <div className="flex items-center justify-between">
                <span className="frame-meta">{tool.aiStrokes.length} strokes painted</span>
                {tool.aiStrokes.length > 0 && (
                  <button type="button" className="min-h-[44px] font-mono text-[11px] uppercase text-neutral-500 hover:text-ink" onClick={() => setTool({ aiStrokes: [] })}>
                    Clear painting
                  </button>
                )}
              </div>
              <button type="button" className="btn-primary w-full" onClick={runAi} disabled={busy || left === 0}>
                {busy ? "Working… this can take a minute" : tool.retouchMode === "erase" ? "Erase with AI" : "Generate with AI"}
              </button>
              {credits && (
                <p className="frame-meta">
                  {left} of {credits.limit} credits left this month
                </p>
              )}
            </>
          )}
        </div>
      )}
      {msg && <Note tone={/not|could|used all|first|Describe/i.test(msg) ? "warn" : "plain"}>{msg}</Note>}

      {recipe.retouchUrl && (
        <div className="border-t border-neutral-200 pt-2">
          <p className="text-[12px] text-neutral-600">This photo starts from an AI retouched picture. The original file is untouched.</p>
          <button type="button" className="btn-secondary mt-2 w-full" onClick={() => apply({ ...cloneRecipe(recipe), retouchUrl: "" })}>
            Remove AI retouching
          </button>
        </div>
      )}
    </div>
  );
}
