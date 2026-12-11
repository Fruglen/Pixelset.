"use client";

// E22 Masks: brush, linear, radial, sky (found on the device) and AI subject,
// background and person masks. Each mask has its own local sliders, an
// overlay, invert, opacity, hide and delete. Brush strokes (paint or erase)
// refine any mask.

import { useState } from "react";
import { cloneRecipe, type Mask, type MaskKind } from "@/lib/editor/recipe";
import { LOCAL_SLIDERS, MASK_LABEL, newMask, setLocal, updateMask, type SliderDef } from "../edit-logic";
import { useEdit } from "./edit-context";
import { Chip, Slider, Toggle, jsonFetch, Note } from "./ui";

const OPACITY: SliderDef = { path: "opacity", label: "Opacity", min: 0, max: 100, step: 1, def: 100 };
const SIZE: SliderDef = { path: "size", label: "Brush size", min: 0.5, max: 25, step: 0.5, def: 4, decimals: 1, unit: "%" };
const FEATHER: SliderDef = { path: "feather", label: "Feather", min: 0, max: 100, step: 1, def: 60 };
const FLOW: SliderDef = { path: "flow", label: "Flow", min: 1, max: 100, step: 1, def: 100 };
const RADIAL_FEATHER: SliderDef = { path: "radial.feather", label: "Feather", min: 0, max: 100, step: 1, def: 50 };

type AddKind = MaskKind | "person";
const ADD: { kind: AddKind; label: string; ai?: boolean }[] = [
  { kind: "brush", label: "Brush" },
  { kind: "linear", label: "Linear" },
  { kind: "radial", label: "Radial" },
  { kind: "sky", label: "Sky" },
  { kind: "subject", label: "Subject", ai: true },
  { kind: "background", label: "Background", ai: true },
  { kind: "person", label: "Person", ai: true },
];

export default function MaskPanel() {
  const { recipe, apply, setDragging, tool, setTool, item, notice } = useEdit();
  const [aiBusy, setAiBusy] = useState<AddKind | null>(null);
  const [aiMsg, setAiMsg] = useState<string>("");
  const mask = recipe.masks.find((m) => m.id === tool.maskId) ?? null;

  function add(m: Mask) {
    const r = cloneRecipe(recipe);
    if (r.masks.length >= 16) {
      notice("A photo can have up to 16 masks.");
      return;
    }
    r.masks.push(m);
    apply(r);
    setTool({ maskId: m.id, showMaskOverlay: true, refine: false });
  }

  async function addKind(kind: AddKind) {
    setAiMsg("");
    if (kind !== "subject" && kind !== "background" && kind !== "person") {
      add(newMask(kind, recipe.masks));
      return;
    }
    if (item.photo.local || item.photo.id.startsWith("local:")) {
      setAiMsg("AI masks work on photos in a gallery. Upload this photo to a project first, or use a brush or sky mask.");
      return;
    }
    setAiBusy(kind);
    const res = await jsonFetch<{ url: string }>("/api/editor/ai-mask", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ photoId: item.photo.id, kind }),
    });
    setAiBusy(null);
    if (!res.ok) {
      if (res.status === 503 || res.data?.connected === false) setAiMsg("AI is not connected yet, so AI masks are off. Brush, linear, radial and sky masks work without it.");
      else setAiMsg(res.error);
      return;
    }
    // Person masks are stored as a subject mask with its own picture.
    const m = newMask(kind === "person" ? "subject" : kind, recipe.masks, kind === "person" ? "Person" : undefined);
    m.aiUrl = res.data.url;
    add(m);
  }

  const patch = (p: Partial<Mask> | ((m: Mask) => Mask), key: string | null = null) => mask && apply(updateMask(recipe, mask.id, p), key);
  const paints = mask && (mask.kind === "brush" || tool.refine);

  return (
    <div className="space-y-3 py-2">
      <div>
        <span className="label">Add a mask</span>
        <div className="flex flex-wrap gap-1.5">
          {ADD.map((a) => (
            <Chip key={a.kind} onClick={() => addKind(a.kind)} disabled={!!aiBusy} title={a.ai ? "Made by AI" : undefined}>
              {aiBusy === a.kind ? "Finding…" : a.label}
              {a.ai && <span className="ml-1 font-mono text-[10px] opacity-70">AI</span>}
            </Chip>
          ))}
        </div>
        {aiMsg && <Note tone="warn">{aiMsg}</Note>}
      </div>

      {recipe.masks.length > 0 && (
        <ul className="border-t border-neutral-200">
          {recipe.masks.map((m, i) => (
            <li key={m.id} className={`flex items-center gap-2 border-b border-neutral-200 ${m.id === tool.maskId ? "bg-neutral-50" : ""}`}>
              <button type="button" className="flex min-h-[44px] flex-1 items-center gap-2 px-1 text-left text-[13px]" onClick={() => setTool({ maskId: m.id === tool.maskId ? null : m.id, refine: false })}>
                <span className="frame-no">{String(i + 1).padStart(2, "0")}</span>
                <span className={`${m.hidden ? "text-neutral-400 line-through" : "text-ink"} ${m.id === tool.maskId ? "font-bold" : ""}`}>{m.name}</span>
                <span className="font-mono text-[10px] uppercase text-neutral-500">{MASK_LABEL[m.kind]}</span>
              </button>
              <button
                type="button"
                className="h-11 w-11 font-mono text-[11px] text-neutral-500 hover:text-ink"
                onClick={() => apply(updateMask(recipe, m.id, { hidden: !m.hidden }))}
                aria-label={m.hidden ? `Show ${m.name}` : `Hide ${m.name}`}
                title={m.hidden ? "Show effect" : "Hide effect"}
              >
                {m.hidden ? "Off" : "On"}
              </button>
            </li>
          ))}
        </ul>
      )}

      {!recipe.masks.length && <p className="text-[12px] text-neutral-600">Masks change one part of the photo. Add one, then use its sliders.</p>}

      {mask && (
        <div className="space-y-1">
          <label className="label" htmlFor="mask-name">
            Name
          </label>
          <input id="mask-name" className="input" value={mask.name} maxLength={60} onChange={(e) => patch({ name: e.target.value }, "mask-name")} />
          <Toggle checked={tool.showMaskOverlay} onChange={(v) => setTool({ showMaskOverlay: v })} label="Show overlay" />
          <Toggle checked={mask.invert} onChange={(v) => patch({ invert: v })} label="Invert" />
          <Slider def={OPACITY} value={mask.opacity} onChange={(v) => patch({ opacity: v }, `mask-${mask.id}-opacity`)} onDragging={setDragging} />

          {mask.kind === "linear" && <Note>Drag the two handles on the photo: full effect at the filled handle, none at the open one.</Note>}
          {mask.kind === "radial" && mask.radial && (
            <>
              <Note>Drag the centre to move it and the side handles to change its size.</Note>
              <Slider def={RADIAL_FEATHER} value={mask.radial.feather} onChange={(v) => patch((m) => ({ ...m, radial: { ...m.radial!, feather: v } }), `mask-${mask.id}-feather`)} onDragging={setDragging} />
            </>
          )}
          {mask.kind === "sky" && <Note>The sky is found on this device. Paint with the brush to add or take away areas.</Note>}
          {mask.kind !== "brush" && <Toggle checked={tool.refine} onChange={(v) => setTool({ refine: v })} label="Refine with brush" />}

          {paints && (
            <div className="border-y border-neutral-200 py-2">
              <div className="mb-1 grid grid-cols-2 gap-1.5">
                <Chip active={!tool.brush.erase} onClick={() => setTool({ brush: { ...tool.brush, erase: false } })}>
                  Paint
                </Chip>
                <Chip active={tool.brush.erase} onClick={() => setTool({ brush: { ...tool.brush, erase: true } })}>
                  Erase
                </Chip>
              </div>
              <Slider def={SIZE} value={Math.round(tool.brush.size * 1000) / 10} onChange={(v) => setTool({ brush: { ...tool.brush, size: v / 100 } })} />
              <Slider def={FEATHER} value={tool.brush.feather} onChange={(v) => setTool({ brush: { ...tool.brush, feather: v } })} />
              <Slider def={FLOW} value={tool.brush.flow} onChange={(v) => setTool({ brush: { ...tool.brush, flow: v } })} />
              <div className="flex items-center justify-between">
                <span className="frame-meta">{mask.strokes?.length ?? 0} strokes</span>
                {!!mask.strokes?.length && (
                  <button type="button" className="min-h-[44px] font-mono text-[11px] uppercase text-neutral-500 hover:text-ink" onClick={() => patch({ strokes: [] })}>
                    Clear strokes
                  </button>
                )}
              </div>
            </div>
          )}

          <div className="pt-2">
            <span className="sheet-label">Adjust inside the mask</span>
            {LOCAL_SLIDERS.map((d) => (
              <Slider key={d.path} def={d} value={mask.adjust[d.path as keyof Mask["adjust"]]} onChange={(v) => apply(setLocal(recipe, mask.id, d.path as keyof Mask["adjust"], v), `mask-${mask.id}-${d.path}`)} onDragging={setDragging} />
            ))}
          </div>
          <button
            type="button"
            className="btn-secondary mt-2 w-full"
            onClick={() => {
              const r = cloneRecipe(recipe);
              r.masks = r.masks.filter((m) => m.id !== mask.id);
              apply(r);
              setTool({ maskId: null });
            }}
          >
            Delete mask
          </button>
        </div>
      )}
    </div>
  );
}
