"use client";

// Colour grading: shadows, midtones, highlights and global wheels. Drag the
// puck in a wheel to set hue (angle) and saturation (distance); the slider
// under it sets luminance. Blending and balance shape how the three tonal
// ranges meet. Double click a wheel to clear it.

import { useRef, useState } from "react";
import type { GradeWheel } from "@/lib/editor/recipe";
import { GRADE_WHEELS, hueCss, pointFromWheel, wheelFromPoint, type GradeWheelId, type SliderDef } from "../edit-logic";
import { useEdit } from "./edit-context";
import { Slider } from "./ui";

const LUM: SliderDef = { path: "lum", label: "Luminance", min: -100, max: 100, step: 1, def: 0, signed: true };
const BLEND: SliderDef = { path: "grade.blending", label: "Blending", min: 0, max: 100, step: 1, def: 50 };
const BALANCE: SliderDef = { path: "grade.balance", label: "Balance", min: -100, max: 100, step: 1, def: 0, signed: true };

const WHEEL_BG =
  "radial-gradient(circle at center, hsl(0 0% 100%) 0%, hsl(0 0% 100% / 0) 70%), conic-gradient(from 0deg, hsl(0 80% 55%), hsl(60 80% 55%), hsl(120 70% 45%), hsl(180 70% 45%), hsl(240 75% 60%), hsl(300 75% 55%), hsl(360 80% 55%))";

function Wheel({ value, onChange, onDragging, label, size }: { value: GradeWheel; onChange: (h: number, s: number, key: string | null) => void; onDragging: (on: boolean) => void; label: string; size: number }) {
  const ref = useRef<HTMLDivElement | null>(null);
  const dragging = useRef(false);
  const radius = size / 2;
  const [px, py] = pointFromWheel(value.h, value.s, radius - 8);
  const pick = (e: React.PointerEvent) => {
    const r = ref.current!.getBoundingClientRect();
    const dx = e.clientX - (r.left + r.width / 2), dy = e.clientY - (r.top + r.height / 2);
    const { h, s } = wheelFromPoint(dx, dy, r.width / 2 - 8);
    onChange(h, s, `wheel-${label}`);
  };
  return (
    <div
      ref={ref}
      role="slider"
      aria-label={`${label} colour wheel`}
      aria-valuetext={`hue ${value.h}, saturation ${value.s}`}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={value.s}
      tabIndex={0}
      className="relative mx-auto touch-none select-none rounded-full border border-neutral-200"
      style={{ width: size, height: size, background: WHEEL_BG }}
      onPointerDown={(e) => {
        e.preventDefault();
        dragging.current = true;
        (e.currentTarget as Element).setPointerCapture(e.pointerId);
        onDragging(true);
        pick(e);
      }}
      onPointerMove={(e) => dragging.current && pick(e)}
      onPointerUp={() => {
        dragging.current = false;
        onDragging(false);
      }}
      onPointerCancel={() => {
        dragging.current = false;
        onDragging(false);
      }}
      onDoubleClick={() => onChange(0, 0, null)}
      onKeyDown={(e) => {
        const step = e.shiftKey ? 10 : 2;
        if (e.key === "ArrowUp") onChange(value.h, Math.min(100, value.s + step), `wheel-${label}`);
        else if (e.key === "ArrowDown") onChange(value.h, Math.max(0, value.s - step), `wheel-${label}`);
        else if (e.key === "ArrowRight") onChange((value.h + step) % 360, value.s, `wheel-${label}`);
        else if (e.key === "ArrowLeft") onChange((value.h + 360 - step) % 360, value.s, `wheel-${label}`);
        else return;
        e.preventDefault();
        e.stopPropagation();
      }}
    >
      <span className="pointer-events-none absolute left-1/2 top-1/2 h-1 w-1 -translate-x-1/2 -translate-y-1/2 rounded-full bg-neutral-500" />
      <span
        className="pointer-events-none absolute h-4 w-4 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white shadow"
        style={{ left: radius + px, top: radius + py, background: value.s ? hueCss(value.h, 80, 50) : "white" }}
      />
    </div>
  );
}

export default function GradePanel() {
  const { recipe, apply, setDragging } = useEdit();
  const [which, setWhich] = useState<GradeWheelId>("midtones");
  const w = recipe.grade[which];
  const set = (patch: Partial<GradeWheel>, key: string | null) => apply({ ...recipe, grade: { ...recipe.grade, [which]: { ...w, ...patch } } }, key);
  return (
    <div>
      <div className="mb-3 grid grid-cols-4 gap-1" role="tablist" aria-label="Tonal range">
        {GRADE_WHEELS.map((g) => {
          const v = recipe.grade[g.id];
          return (
            <button
              key={g.id}
              type="button"
              role="tab"
              aria-selected={which === g.id}
              onClick={() => setWhich(g.id)}
              className={`flex min-h-[44px] flex-col items-center justify-center gap-1 text-[12px] md:min-h-[40px] ${which === g.id ? "tab-active" : "tab-inactive"}`}
            >
              <span className="h-2.5 w-2.5 rounded-full border border-neutral-300" style={{ background: v.s ? hueCss(v.h, Math.max(25, v.s), 50) : "transparent" }} />
              {g.label}
            </button>
          );
        })}
      </div>
      <Wheel value={w} label={which} size={176} onChange={(h, s, key) => set({ h, s }, key)} onDragging={setDragging} />
      <p className="mt-1 text-center font-mono text-[11px] text-neutral-500">
        Hue {w.h}° · Sat {w.s}
      </p>
      <Slider def={{ ...LUM, path: `grade.${which}.l` }} value={w.l} onChange={(v) => set({ l: v }, `grade.${which}.l`)} onDragging={setDragging} />
      {which !== "global" && (
        <>
          <Slider def={BLEND} value={recipe.grade.blending} onChange={(v) => apply({ ...recipe, grade: { ...recipe.grade, blending: v } }, BLEND.path)} onDragging={setDragging} />
          <Slider def={BALANCE} value={recipe.grade.balance} onChange={(v) => apply({ ...recipe, grade: { ...recipe.grade, balance: v } }, BALANCE.path)} onDragging={setDragging} />
        </>
      )}
    </div>
  );
}
