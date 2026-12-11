"use client";

// E21 Crop and straighten: aspect presets, quarter turns, flips, the
// straighten slider, auto straighten and a suggested crop. The crop box is
// dragged on the picture (overlays.tsx); while this tab is open the canvas
// shows the whole frame.

import { useState } from "react";
import { frameInfo, renderRecipe } from "@/lib/editor/pipeline";
import { autoStraighten } from "@/lib/editor/straighten";
import { suggestCrop } from "@/lib/editor/autocrop";
import { cloneRecipe, neutralRecipe } from "@/lib/editor/recipe";
import {
  ASPECTS,
  aspectRatio,
  centeredCrop,
  facesFromAnalysis,
  facesToFrame,
  fitCropToAspect,
  flip,
  rotateQuarter,
  type AspectId,
  type SliderDef,
} from "../edit-logic";
import { useEdit } from "./edit-context";
import { Chip, Slider, Toggle } from "./ui";

const STRAIGHTEN: SliderDef = { path: "geo.straighten", label: "Straighten", min: -45, max: 45, step: 0.1, def: 0, decimals: 1, signed: true, unit: "°" };

export default function CropPanel() {
  const { recipe, apply, setDragging, tool, setTool, getSmall, small, item, notice } = useEdit();
  const [busy, setBusy] = useState<"" | "straighten" | "suggest">("");

  const frame = small ? frameInfo(small.width, small.height, recipe, true) : null;

  function chooseAspect(id: AspectId) {
    setTool({ aspect: id });
    if (!frame) return;
    const ratio = aspectRatio(id, frame.frameW, frame.frameH);
    if (!ratio) return;
    const cur = recipe.geo.crop;
    const next = cur ? fitCropToAspect(cur, frame.frameW, frame.frameH, ratio) : centeredCrop(frame.frameW, frame.frameH, ratio);
    const r = cloneRecipe(recipe);
    r.geo.crop = id === "original" && !cur ? null : next;
    apply(r);
  }

  async function straighten() {
    setBusy("straighten");
    try {
      const img = await getSmall();
      const { angle, confidence } = autoStraighten(img);
      if (!Number.isFinite(angle) || confidence <= 0) {
        notice("No clear horizon or upright lines found in this photo.");
        return;
      }
      const r = cloneRecipe(recipe);
      const mirrored = recipe.geo.flipH !== recipe.geo.flipV;
      r.geo.straighten = Math.max(-45, Math.min(45, Math.round((mirrored ? -angle : angle) * 10) / 10));
      apply(r);
    } catch {
      notice("Could not read this photo to straighten it.");
    } finally {
      setBusy("");
    }
  }

  async function suggest() {
    setBusy("suggest");
    try {
      const img = await getSmall();
      // The rotated, straightened frame, without tone work: geometry only.
      const geoOnly = neutralRecipe();
      geoOnly.geo = { ...recipe.geo, crop: null };
      geoOnly.lens.distortion = recipe.lens.distortion;
      const frameImg = renderRecipe(img, geoOnly, { ignoreCrop: true, fast: true });
      const ratio = aspectRatio(tool.aspect, frameImg.width, frameImg.height);
      const faces = facesToFrame(facesFromAnalysis(item.state.analysis), img.width, img.height, recipe);
      const box = suggestCrop(frameImg, { aspect: ratio, faces });
      const r = cloneRecipe(recipe);
      r.geo.crop = box.w >= 0.999 && box.h >= 0.999 ? null : box;
      apply(r);
      notice(faces.length ? `Crop suggested around ${faces.length} face${faces.length === 1 ? "" : "s"}.` : "Crop suggested. Drag the box to adjust it.");
    } catch {
      notice("Could not suggest a crop for this photo.");
    } finally {
      setBusy("");
    }
  }

  function resetGeo() {
    const r = cloneRecipe(recipe);
    r.geo = neutralRecipe().geo;
    apply(r);
  }

  return (
    <div className="space-y-3 py-2">
      <div>
        <span className="label">Aspect</span>
        <div className="flex flex-wrap gap-1.5">
          {ASPECTS.map((a) => (
            <Chip key={a.id} active={tool.aspect === a.id} onClick={() => chooseAspect(a.id)}>
              {a.label}
            </Chip>
          ))}
        </div>
      </div>
      <div>
        <span className="label">Rotate and flip</span>
        <div className="grid grid-cols-4 gap-1.5">
          <Chip onClick={() => apply(rotateQuarter(recipe, -1))} title="Rotate left">
            ⟲ Left
          </Chip>
          <Chip onClick={() => apply(rotateQuarter(recipe, 1))} title="Rotate right">
            ⟳ Right
          </Chip>
          <Chip onClick={() => apply(flip(recipe, "h"))} title="Flip horizontal">
            ⇋ Flip H
          </Chip>
          <Chip onClick={() => apply(flip(recipe, "v"))} title="Flip vertical">
            ⇵ Flip V
          </Chip>
        </div>
      </div>
      <div>
        <Slider
          def={STRAIGHTEN}
          value={recipe.geo.straighten}
          onChange={(v) => {
            const r = cloneRecipe(recipe);
            r.geo.straighten = v;
            apply(r, STRAIGHTEN.path);
          }}
          onDragging={(on) => {
            setDragging(on);
            setTool({ showGrid: true });
          }}
        />
        <Toggle checked={tool.showGrid} onChange={(v) => setTool({ showGrid: v })} label="Show grid" />
      </div>
      <div className="grid grid-cols-2 gap-2">
        <button type="button" className="btn-secondary" onClick={straighten} disabled={!!busy}>
          {busy === "straighten" ? "Looking…" : "Auto straighten"}
        </button>
        <button type="button" className="btn-secondary" onClick={suggest} disabled={!!busy}>
          {busy === "suggest" ? "Looking…" : "Suggest crop"}
        </button>
      </div>
      <p className="text-[12px] text-neutral-600">Drag the box or its corners on the photo. Suggest crop uses the aspect above{facesFromAnalysis(item.state.analysis).length ? " and keeps faces in frame" : ""}.</p>
      <div className="flex gap-2 border-t border-neutral-200 pt-3">
        <button type="button" className="btn-secondary flex-1" onClick={resetGeo}>
          Reset crop
        </button>
        <button type="button" className="btn-primary flex-1" onClick={() => setTool({ tab: "adjust" })}>
          Done
        </button>
      </div>
    </div>
  );
}
