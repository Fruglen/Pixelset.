"use client";

// Tone curve editor: RGB and the red, green and blue channel curves. Drag a
// point to move it, tap the curve to add one, double tap a point to remove
// it. The live histogram of the shown picture sits behind the curve.

import { useRef, useState } from "react";
import { curveLut } from "@/lib/editor/pipeline";
import type { CurvePoint } from "@/lib/editor/recipe";
import { CURVE_CHANNELS, addCurvePoint, moveCurvePoint, nearestCurvePoint, removeCurvePoint, type CurveChannel } from "../edit-logic";
import { useEdit } from "./edit-context";

const STROKE: Record<CurveChannel, string> = {
  rgb: "currentColor",
  r: "hsl(2 75% 48%)",
  g: "hsl(130 55% 35%)",
  b: "hsl(215 75% 48%)",
};

export default function CurvePanel() {
  const { recipe, apply, setDragging, hist } = useEdit();
  const [ch, setCh] = useState<CurveChannel>("rgb");
  const svgRef = useRef<SVGSVGElement | null>(null);
  const drag = useRef<{ index: number } | null>(null);
  const lastTap = useRef<{ index: number; at: number } | null>(null);
  const pts = recipe.curves[ch];

  const toCurve = (e: React.PointerEvent): [number, number] => {
    const r = svgRef.current!.getBoundingClientRect();
    return [((e.clientX - r.left) / r.width) * 255, 255 - ((e.clientY - r.top) / r.height) * 255];
  };
  const setPts = (next: CurvePoint[], key: string | null) => apply({ ...recipe, curves: { ...recipe.curves, [ch]: next } }, key);

  function down(e: React.PointerEvent<SVGSVGElement>) {
    e.preventDefault();
    const [x, y] = toCurve(e);
    const radius = 255 * (18 / Math.max(120, svgRef.current!.getBoundingClientRect().width));
    let index = nearestCurvePoint(pts, x, y, radius);
    const now = Date.now();
    if (index >= 0 && lastTap.current && lastTap.current.index === index && now - lastTap.current.at < 400) {
      lastTap.current = null;
      setPts(removeCurvePoint(pts, index), null);
      return;
    }
    if (index < 0) {
      const added = addCurvePoint(pts, x, y);
      if (added.index < 0) return;
      index = added.index;
      setPts(added.points, null);
    }
    lastTap.current = { index, at: now };
    drag.current = { index };
    (e.currentTarget as Element).setPointerCapture(e.pointerId);
    setDragging(true);
  }
  function move(e: React.PointerEvent<SVGSVGElement>) {
    if (!drag.current) return;
    const [x, y] = toCurve(e);
    setPts(moveCurvePoint(recipe.curves[ch], drag.current.index, x, y), `curve-${ch}`);
  }
  function up() {
    if (!drag.current) return;
    drag.current = null;
    setDragging(false);
  }

  const lut = curveLut(pts);
  let path = "";
  for (let x = 0; x < 256; x++) path += `${x ? "L" : "M"}${x},${(255 - lut[x] * 255).toFixed(1)}`;
  const h = hist ? (ch === "rgb" ? hist.l : hist[ch]) : null;
  let histPath = "";
  if (h && h.length) {
    const bw = 256 / h.length;
    histPath = `M0,256`;
    h.forEach((v, i) => {
      const y = 256 - Math.min(1, v) * 230;
      histPath += `L${(i * bw).toFixed(1)},${y.toFixed(1)}L${((i + 1) * bw).toFixed(1)},${y.toFixed(1)}`;
    });
    histPath += "L256,256Z";
  }

  return (
    <div>
      <div className="mb-2 flex gap-1" role="tablist" aria-label="Curve channel">
        {CURVE_CHANNELS.map((c) => (
          <button
            key={c.id}
            type="button"
            role="tab"
            aria-selected={ch === c.id}
            onClick={() => setCh(c.id)}
            className={`min-h-[44px] flex-1 text-[13px] md:min-h-[32px] ${ch === c.id ? "tab-active" : "tab-inactive"}`}
          >
            {c.label}
          </button>
        ))}
      </div>
      <svg
        ref={svgRef}
        viewBox="0 0 256 256"
        className="aspect-square w-full touch-none select-none border border-neutral-200 bg-neutral-50 text-ink"
        onPointerDown={down}
        onPointerMove={move}
        onPointerUp={up}
        onPointerCancel={up}
        role="img"
        aria-label={`${ch.toUpperCase()} tone curve. Tap to add a point, drag to move, double tap to remove.`}
      >
        {histPath && <path d={histPath} className="fill-neutral-200" />}
        {[64, 128, 192].map((g) => (
          <g key={g} className="stroke-neutral-200" strokeWidth={0.75}>
            <line x1={g} y1={0} x2={g} y2={256} />
            <line x1={0} y1={g} x2={256} y2={g} />
          </g>
        ))}
        <line x1={0} y1={256} x2={256} y2={0} className="stroke-neutral-300" strokeWidth={0.75} strokeDasharray="3 3" />
        <path d={path} fill="none" stroke={STROKE[ch]} strokeWidth={2} vectorEffect="non-scaling-stroke" />
        {pts.map((p, i) => (
          <circle key={i} cx={p[0]} cy={255 - p[1]} r={5} className="fill-white" stroke={STROKE[ch]} strokeWidth={2} vectorEffect="non-scaling-stroke" />
        ))}
      </svg>
      <p className="mt-1 text-[12px] text-neutral-600">Tap to add a point, drag to shape, double tap a point to remove it.</p>
    </div>
  );
}
