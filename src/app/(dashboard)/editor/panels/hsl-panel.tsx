"use client";

// HSL: eight colour bands, one tab each for hue, saturation and luminance.

import { useState } from "react";
import { HSL_BANDS, HSL_BAND_HUE } from "@/lib/editor/recipe";
import { HSL_BAND_LABEL, HSL_PROPS, hueCss, type SliderDef } from "../edit-logic";
import { useEdit } from "./edit-context";
import { Slider } from "./ui";

type Prop = (typeof HSL_PROPS)[number]["id"];

export default function HslPanel() {
  const { recipe, apply, setDragging } = useEdit();
  const [prop, setProp] = useState<Prop>("s");
  return (
    <div>
      <div className="mb-2 flex gap-1" role="tablist" aria-label="HSL property">
        {HSL_PROPS.map((p) => (
          <button
            key={p.id}
            type="button"
            role="tab"
            aria-selected={prop === p.id}
            onClick={() => setProp(p.id)}
            className={`min-h-[44px] flex-1 text-[13px] md:min-h-[32px] ${prop === p.id ? "tab-active" : "tab-inactive"}`}
          >
            {p.label}
          </button>
        ))}
      </div>
      {recipe.bw && prop !== "l" && <p className="mb-2 text-[12px] text-neutral-600">Black and white is on: luminance mixes the grey tones.</p>}
      {HSL_BANDS.map((band) => {
        const hue = HSL_BAND_HUE[band];
        const def: SliderDef = { path: `hsl.${band}.${prop}`, label: HSL_BAND_LABEL[band], min: -100, max: 100, step: 1, def: 0, signed: true };
        const track =
          prop === "h"
            ? `linear-gradient(90deg, ${hueCss(hue - 30, 70, 50)}, ${hueCss(hue, 70, 50)}, ${hueCss(hue + 30, 70, 50)})`
            : prop === "s"
              ? `linear-gradient(90deg, ${hueCss(hue, 0, 60)}, ${hueCss(hue, 85, 50)})`
              : `linear-gradient(90deg, ${hueCss(hue, 60, 20)}, ${hueCss(hue, 60, 50)}, ${hueCss(hue, 60, 85)})`;
        return (
          <Slider
            key={`${band}-${prop}`}
            def={def}
            value={recipe.hsl[band][prop]}
            trackCss={track}
            onChange={(v) => apply({ ...recipe, hsl: { ...recipe.hsl, [band]: { ...recipe.hsl[band], [prop]: v } } }, def.path)}
            onDragging={setDragging}
          />
        );
      })}
    </div>
  );
}
