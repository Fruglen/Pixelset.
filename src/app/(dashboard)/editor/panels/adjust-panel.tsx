"use client";

// E20 manual panels: Light, Colour, Presence, Tone curve, HSL, Colour
// grading, Detail, Effects, Lens, plus the Auto button.

import { useState } from "react";
import { BUILTIN_STYLES, adaptToStyle, type EditorStyleData } from "@/lib/editor/style";
import { thumbStats } from "../render-client";
import { COLOR, DETAIL, EFFECTS, LENS, LIGHT, PRESENCE, autoToneFrom, getPath, groupChanged, resetGroup, setPath, type SliderGroup } from "../edit-logic";
import { useEdit } from "./edit-context";
import { Section, Slider, Toggle } from "./ui";
import CurvePanel from "./curve-panel";
import HslPanel from "./hsl-panel";
import GradePanel from "./grade-panel";
import { neutralRecipe } from "@/lib/editor/recipe";

function SliderGroupBody({ group }: { group: SliderGroup }) {
  const { recipe, apply, setDragging } = useEdit();
  return (
    <div>
      {group.sliders.map((d) => (
        <Slider key={d.path} def={d} value={Number(getPath(recipe, d.path) ?? d.def)} onChange={(v) => apply(setPath(recipe, d.path, v), d.path)} onDragging={setDragging} />
      ))}
    </div>
  );
}

function GroupSection({ group, open, extra }: { group: SliderGroup; open?: boolean; extra?: React.ReactNode }) {
  const { recipe, apply } = useEdit();
  return (
    <Section title={group.title} defaultOpen={open} changed={groupChanged(recipe, group)} onReset={() => apply(resetGroup(recipe, group))}>
      {extra}
      <SliderGroupBody group={group} />
    </Section>
  );
}

export default function AdjustPanel() {
  const { recipe, apply, item, notice } = useEdit();
  const [busy, setBusy] = useState(false);

  async function auto() {
    setBusy(true);
    try {
      const style = BUILTIN_STYLES.find((s: EditorStyleData) => /natural/i.test(s.name) || /natural/i.test(s.id)) ?? BUILTIN_STYLES[0];
      if (!style) throw new Error("no style");
      const { thumb } = await thumbStats(item.photo);
      const adapted = adaptToStyle(thumb, style, 100);
      apply(autoToneFrom(recipe, adapted));
    } catch {
      notice("Auto could not read this photo. Try again in a moment.");
    } finally {
      setBusy(false);
    }
  }

  const curvesChanged = JSON.stringify(recipe.curves) !== JSON.stringify(neutralRecipe().curves);
  const hslChanged = JSON.stringify(recipe.hsl) !== JSON.stringify(neutralRecipe().hsl);
  const gradeChanged = JSON.stringify(recipe.grade) !== JSON.stringify(neutralRecipe().grade);

  return (
    <div>
      <div className="flex items-center gap-2 border-b border-neutral-200 py-2">
        <button type="button" className="btn-secondary !py-1.5" onClick={auto} disabled={busy}>
          {busy ? "Working…" : "Auto"}
        </button>
        <p className="text-[12px] leading-snug text-neutral-600">Sets exposure and white balance for this photo. Undo with Ctrl+Z.</p>
      </div>
      <GroupSection group={LIGHT} open />
      <GroupSection
        group={COLOR}
        open
        extra={<Toggle checked={recipe.bw} onChange={(v) => apply({ ...recipe, bw: v }, null)} label="Black and white" />}
      />
      <GroupSection group={PRESENCE} />
      <Section title="Tone curve" changed={curvesChanged} onReset={() => apply({ ...recipe, curves: neutralRecipe().curves })}>
        <CurvePanel />
      </Section>
      <Section title="HSL" changed={hslChanged} onReset={() => apply({ ...recipe, hsl: neutralRecipe().hsl })}>
        <HslPanel />
      </Section>
      <Section title="Colour grading" changed={gradeChanged} onReset={() => apply({ ...recipe, grade: neutralRecipe().grade })}>
        <GradePanel />
      </Section>
      <GroupSection group={DETAIL} />
      <GroupSection group={EFFECTS} />
      <GroupSection group={LENS} />
    </div>
  );
}
