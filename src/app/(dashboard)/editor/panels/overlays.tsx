"use client";

// Things drawn over the picture and the pointer work on it: the crop box,
// mask handles, brush painting, the mask overlay, heal spots and the AI
// retouch painting. Positions on screen are turned into 0..1 of the ORIGINAL
// photo with makeInverseMap (via edit-logic), so masks and spots stay on the
// same part of the photo whatever the crop.

import { useEffect, useMemo, useRef, useState } from "react";
import { frameInfo, makeForwardMap } from "@/lib/editor/pipeline";
import { downscale } from "@/lib/editor/analysis";
import { skyMask } from "@/lib/editor/sky";
import { findHealSource } from "@/lib/editor/heal";
import { cloneRecipe, type HealSpotR, type Mask, type Recipe } from "@/lib/editor/recipe";
import type { FloatMap, RGBAImage } from "@/lib/editor/types";
import { loadAiMask } from "../render-client";
import {
  MAX_HEAL_SPOTS,
  aspectRatio,
  dragCrop,
  maskOverlay,
  originalToView,
  pointerToUnit,
  simplifyStroke,
  spotAt,
  spotsAlongStroke,
  updateMask,
  viewToOriginal,
  type Box,
  type CropHandle,
} from "../edit-logic";
import { useEdit } from "./edit-context";

interface Props {
  /** Shown picture size on screen, CSS px. */
  width: number;
  height: number;
}

/** Screen px per original px (the small copy's px), for brush and spot sizes. */
function useScale(small: RGBAImage | null, recipe: Recipe, ignoreCrop: boolean, width: number) {
  return useMemo(() => {
    if (!small) return 1;
    const { outW } = frameInfo(small.width, small.height, recipe, ignoreCrop);
    const fwd = makeForwardMap(small.width, small.height, recipe, ignoreCrop);
    const [ax, ay] = fwd(small.width / 2, small.height / 2);
    const [bx, by] = fwd(small.width / 2 + 1, small.height / 2);
    return Math.hypot(bx - ax, by - ay) * (width / outW);
  }, [small, recipe, ignoreCrop, width]);
}

export default function Overlays({ width, height }: Props) {
  const { tool } = useEdit();
  if (!width || !height) return null;
  if (tool.tab === "crop") return <CropOverlay width={width} height={height} />;
  if (tool.tab === "masks") return <MaskOverlay width={width} height={height} />;
  if (tool.tab === "retouch") return <RetouchOverlay width={width} height={height} />;
  return null;
}

// ---------------------------------------------------------------- crop

const HANDLES: CropHandle[] = ["nw", "n", "ne", "e", "se", "s", "sw", "w"];
const handlePos = (h: CropHandle, b: Box): [number, number] => [
  h.includes("w") ? b.x : h.includes("e") ? b.x + b.w : b.x + b.w / 2,
  h.includes("n") ? b.y : h.includes("s") ? b.y + b.h : b.y + b.h / 2,
];
const CURSOR: Record<CropHandle, string> = { nw: "nwse-resize", se: "nwse-resize", ne: "nesw-resize", sw: "nesw-resize", n: "ns-resize", s: "ns-resize", e: "ew-resize", w: "ew-resize", move: "move" };

function CropOverlay({ width, height }: Props) {
  const { recipe, apply, setDragging, tool, small } = useEdit();
  const drag = useRef<{ handle: CropHandle; x: number; y: number; start: Box } | null>(null);
  const [active, setActive] = useState(false);
  const box: Box = recipe.geo.crop ?? { x: 0, y: 0, w: 1, h: 1 };
  const frame = small ? frameInfo(small.width, small.height, recipe, true) : { frameW: width, frameH: height };

  const down = (handle: CropHandle) => (e: React.PointerEvent) => {
    e.preventDefault();
    e.stopPropagation();
    (e.currentTarget as Element).setPointerCapture(e.pointerId);
    drag.current = { handle, x: e.clientX, y: e.clientY, start: { ...box } };
    setActive(true);
    setDragging(true);
  };
  const move = (e: React.PointerEvent) => {
    const d = drag.current;
    if (!d) return;
    const ratio = aspectRatio(tool.aspect, frame.frameW, frame.frameH);
    const next = dragCrop(d.start, d.handle, (e.clientX - d.x) / width, (e.clientY - d.y) / height, frame.frameW, frame.frameH, ratio);
    const r = cloneRecipe(recipe);
    r.geo.crop = next.x <= 0.0005 && next.y <= 0.0005 && next.w >= 0.999 && next.h >= 0.999 ? null : next;
    apply(r, "crop-box");
  };
  const up = () => {
    if (!drag.current) return;
    drag.current = null;
    setActive(false);
    setDragging(false);
  };

  const L = box.x * width, T = box.y * height, W = box.w * width, H = box.h * height;
  const lines = active || tool.showGrid ? (active ? [1 / 3, 2 / 3] : [1 / 3, 2 / 3]) : [];
  const fine = tool.showGrid && recipe.geo.straighten !== 0;
  return (
    <div className="absolute inset-0 touch-none select-none" onPointerMove={move} onPointerUp={up} onPointerCancel={up}>
      {/* shade outside the crop */}
      <div className="pointer-events-none absolute bg-black/50" style={{ left: 0, top: 0, width, height: T }} />
      <div className="pointer-events-none absolute bg-black/50" style={{ left: 0, top: T + H, width, height: Math.max(0, height - T - H) }} />
      <div className="pointer-events-none absolute bg-black/50" style={{ left: 0, top: T, width: L, height: H }} />
      <div className="pointer-events-none absolute bg-black/50" style={{ left: L + W, top: T, width: Math.max(0, width - L - W), height: H }} />
      <div className="absolute cursor-move border border-white" style={{ left: L, top: T, width: W, height: H, boxShadow: "0 0 0 1px rgba(0,0,0,0.35)" }} onPointerDown={down("move")} aria-label="Crop box: drag to move" role="presentation">
        {lines.map((f) => (
          <div key={`v${f}`} className="pointer-events-none absolute inset-y-0 w-px bg-white/70" style={{ left: `${f * 100}%` }} />
        ))}
        {lines.map((f) => (
          <div key={`h${f}`} className="pointer-events-none absolute inset-x-0 h-px bg-white/70" style={{ top: `${f * 100}%` }} />
        ))}
        {fine &&
          [1, 2, 4, 5, 7, 8].map((k) => (
            <div key={`fv${k}`} className="pointer-events-none absolute inset-y-0 w-px bg-white/30" style={{ left: `${(k / 9) * 100}%` }} />
          ))}
        {fine &&
          [1, 2, 4, 5, 7, 8].map((k) => (
            <div key={`fh${k}`} className="pointer-events-none absolute inset-x-0 h-px bg-white/30" style={{ top: `${(k / 9) * 100}%` }} />
          ))}
      </div>
      {HANDLES.map((h) => {
        const [hx, hy] = handlePos(h, box);
        const corner = h.length === 2;
        return (
          <div
            key={h}
            onPointerDown={down(h)}
            className="absolute flex h-11 w-11 -translate-x-1/2 -translate-y-1/2 items-center justify-center"
            style={{ left: hx * width, top: hy * height, cursor: CURSOR[h] }}
            aria-label={`Crop handle ${h}`}
            role="presentation"
          >
            <span className={`block bg-white shadow ${corner ? "h-3.5 w-3.5" : h === "n" || h === "s" ? "h-1.5 w-6" : "h-6 w-1.5"}`} />
          </div>
        );
      })}
    </div>
  );
}

// ---------------------------------------------------------------- masks

/** Small copies kept for the overlay: photo at <=512 px and its sky map. */
const skyCache = new WeakMap<RGBAImage, FloatMap>();
const smallCache = new WeakMap<RGBAImage, RGBAImage>();
function overlaySource(small: RGBAImage): RGBAImage {
  let s = smallCache.get(small);
  if (!s) {
    s = Math.max(small.width, small.height) > 512 ? downscale(small, 512) : small;
    smallCache.set(small, s);
  }
  return s;
}

function useMaskImage(mask: Mask | null, width: number, height: number, ignoreCrop: boolean) {
  const { small, recipe, tool } = useEdit();
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [aiMap, setAiMap] = useState<{ url: string; map: FloatMap | null } | null>(null);
  const aiUrl = mask?.aiUrl ?? "";

  useEffect(() => {
    if (!aiUrl || aiMap?.url === aiUrl) return;
    let live = true;
    loadAiMask(aiUrl)
      .then((map: FloatMap) => live && setAiMap({ url: aiUrl, map }))
      .catch(() => live && setAiMap({ url: aiUrl, map: null }));
    return () => {
      live = false;
    };
  }, [aiUrl, aiMap]);

  const geoKey = JSON.stringify([recipe.geo, recipe.lens.distortion]);
  const maskKey = mask ? JSON.stringify([mask.kind, mask.invert, mask.linear, mask.radial, mask.strokes, mask.aiUrl]) : "";
  useEffect(() => {
    const cv = canvasRef.current;
    if (!cv) return;
    const ctx = cv.getContext("2d");
    if (!ctx) return;
    if (!mask || !small || !tool.showMaskOverlay) {
      ctx.clearRect(0, 0, cv.width, cv.height);
      return;
    }
    const timer = window.setTimeout(() => {
      const src = overlaySource(small);
      const k = Math.min(1, 420 / Math.max(width, height));
      const ow = Math.max(1, Math.round(width * k)), oh = Math.max(1, Math.round(height * k));
      const ai = aiMap && aiMap.url === mask.aiUrl ? aiMap.map : null;
      const sky = () => {
        let m = skyCache.get(src);
        if (!m) {
          m = skyMask(src);
          skyCache.set(src, m);
        }
        return m;
      };
      const img = maskOverlay(mask, src, recipe, ow, oh, { sky, ai }, ignoreCrop);
      cv.width = ow;
      cv.height = oh;
      ctx.putImageData(new ImageData(img.data, ow, oh), 0, 0);
    }, 60);
    return () => window.clearTimeout(timer);
    // recipe is read through geoKey / maskKey
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [maskKey, geoKey, small, tool.showMaskOverlay, width, height, aiMap, ignoreCrop]);
  return canvasRef;
}

function MaskOverlay({ width, height }: Props) {
  const { recipe, apply, setDragging, tool, small } = useEdit();
  const mask = recipe.masks.find((m) => m.id === tool.maskId) ?? null;
  const canvasRef = useMaskImage(mask, width, height, false);
  const scale = useScale(small, recipe, false, width);
  const ref = useRef<HTMLDivElement | null>(null);
  const [stroke, setStroke] = useState<[number, number][] | null>(null); // screen px
  const [hover, setHover] = useState<[number, number] | null>(null);
  const strokePts = useRef<[number, number][]>([]);
  const handleDrag = useRef<{ which: "p1" | "p2" | "c" | "rx" | "ry" } | null>(null);
  const paints = !!mask && (mask.kind === "brush" || tool.refine);
  const sw = small?.width ?? 1, sh = small?.height ?? 1;

  const toOrig = (e: React.PointerEvent): [number, number] => {
    const [u, v] = pointerToUnit(e.clientX, e.clientY, ref.current!.getBoundingClientRect());
    return viewToOriginal(u, v, sw, sh, recipe, false);
  };
  const toScreen = (x: number, y: number): [number, number] => {
    const [u, v] = originalToView(x, y, sw, sh, recipe, false);
    return [u * width, v * height];
  };

  function down(e: React.PointerEvent) {
    if (!mask || !small || !paints) return;
    e.preventDefault();
    (e.currentTarget as Element).setPointerCapture(e.pointerId);
    const r = ref.current!.getBoundingClientRect();
    strokePts.current = [toOrig(e)];
    setStroke([[e.clientX - r.left, e.clientY - r.top]]);
  }
  function move(e: React.PointerEvent) {
    const r = ref.current!.getBoundingClientRect();
    setHover([e.clientX - r.left, e.clientY - r.top]);
    if (handleDrag.current && mask && small) {
      const [x, y] = toOrig(e);
      const h = handleDrag.current.which;
      if (h === "p1" || h === "p2") {
        apply(updateMask(recipe, mask.id, (m) => ({ ...m, linear: { ...m.linear!, ...(h === "p1" ? { x1: x, y1: y } : { x2: x, y2: y }) } })), `mask-${mask.id}-${h}`);
      } else if (h === "c") {
        apply(updateMask(recipe, mask.id, (m) => ({ ...m, radial: { ...m.radial!, cx: x, cy: y } })), `mask-${mask.id}-c`);
      } else if (mask.radial) {
        const rad = mask.radial;
        const a = (rad.angle * Math.PI) / 180;
        const dx = (x - rad.cx) * sw, dy = (y - rad.cy) * sh;
        if (h === "rx") {
          const d = Math.abs(dx * Math.cos(a) + dy * Math.sin(a));
          apply(updateMask(recipe, mask.id, (m) => ({ ...m, radial: { ...m.radial!, rx: Math.max(0.01, Math.min(2, d / sw)) } })), `mask-${mask.id}-rx`);
        } else {
          const d = Math.abs(-dx * Math.sin(a) + dy * Math.cos(a));
          apply(updateMask(recipe, mask.id, (m) => ({ ...m, radial: { ...m.radial!, ry: Math.max(0.01, Math.min(2, d / sh)) } })), `mask-${mask.id}-ry`);
        }
      }
      return;
    }
    if (!stroke) return;
    strokePts.current.push(toOrig(e));
    setStroke((s) => (s ? [...s, [e.clientX - r.left, e.clientY - r.top]] : s));
  }
  function up() {
    if (handleDrag.current) {
      handleDrag.current = null;
      setDragging(false);
      return;
    }
    if (!stroke || !mask) return;
    const pts = simplifyStroke(strokePts.current, tool.brush.size / 6);
    setStroke(null);
    strokePts.current = [];
    const b = tool.brush;
    apply(updateMask(recipe, mask.id, (m) => ({ ...m, strokes: [...(m.strokes ?? []), { points: pts, size: b.size, feather: b.feather, flow: b.flow, erase: b.erase }].slice(-200) })));
  }
  const grab = (which: "p1" | "p2" | "c" | "rx" | "ry") => (e: React.PointerEvent) => {
    e.preventDefault();
    e.stopPropagation();
    ref.current?.setPointerCapture(e.pointerId);
    handleDrag.current = { which };
    setDragging(true);
  };

  let handles: React.ReactNode = null;
  if (mask && small && mask.kind === "linear" && mask.linear) {
    const [ax, ay] = toScreen(mask.linear.x1, mask.linear.y1);
    const [bx, by] = toScreen(mask.linear.x2, mask.linear.y2);
    // Lines across the picture at each end, perpendicular to the gradient.
    const dx = bx - ax, dy = by - ay, len = Math.hypot(dx, dy) || 1;
    const nx = (-dy / len) * 2000, ny = (dx / len) * 2000;
    handles = (
      <>
        <svg className="pointer-events-none absolute inset-0 overflow-visible" width={width} height={height}>
          <line x1={ax - nx} y1={ay - ny} x2={ax + nx} y2={ay + ny} stroke="white" strokeWidth={1.5} />
          <line x1={bx - nx} y1={by - ny} x2={bx + nx} y2={by + ny} stroke="white" strokeWidth={1.5} strokeDasharray="6 5" />
          <line x1={ax} y1={ay} x2={bx} y2={by} stroke="white" strokeWidth={1} strokeDasharray="2 4" />
        </svg>
        <Handle x={ax} y={ay} filled onDown={grab("p1")} label="Full effect" />
        <Handle x={bx} y={by} onDown={grab("p2")} label="No effect" />
      </>
    );
  } else if (mask && small && mask.kind === "radial" && mask.radial) {
    const rad = mask.radial;
    const a = (rad.angle * Math.PI) / 180;
    const pt = (t: number): [number, number] => {
      const u = rad.rx * sw * Math.cos(t), v = rad.ry * sh * Math.sin(t);
      const x = rad.cx * sw + u * Math.cos(a) - v * Math.sin(a);
      const y = rad.cy * sh + u * Math.sin(a) + v * Math.cos(a);
      return toScreen(x / sw, y / sh);
    };
    const poly: string[] = [];
    for (let i = 0; i < 64; i++) {
      const [x, y] = pt((i / 64) * Math.PI * 2);
      poly.push(`${x.toFixed(1)},${y.toFixed(1)}`);
    }
    const [cx, cy] = toScreen(rad.cx, rad.cy);
    const [rxX, rxY] = pt(0);
    const [ryX, ryY] = pt(Math.PI / 2);
    handles = (
      <>
        <svg className="pointer-events-none absolute inset-0 overflow-visible" width={width} height={height}>
          <polygon points={poly.join(" ")} fill="none" stroke="white" strokeWidth={1.5} />
          <polygon points={poly.join(" ")} fill="none" stroke="black" strokeOpacity={0.35} strokeWidth={1} strokeDasharray="4 4" />
        </svg>
        <Handle x={cx} y={cy} filled onDown={grab("c")} label="Move" />
        <Handle x={rxX} y={rxY} onDown={grab("rx")} label="Width" />
        <Handle x={ryX} y={ryY} onDown={grab("ry")} label="Height" />
      </>
    );
  }

  const brushR = tool.brush.size * sw * scale;
  return (
    <div
      ref={ref}
      className={`absolute inset-0 touch-none select-none ${paints ? "cursor-crosshair" : ""}`}
      onPointerDown={down}
      onPointerMove={move}
      onPointerUp={up}
      onPointerCancel={up}
      onPointerLeave={() => setHover(null)}
    >
      <canvas ref={canvasRef} className="pointer-events-none absolute inset-0 h-full w-full" aria-hidden />
      {stroke && (
        <svg className="pointer-events-none absolute inset-0" width={width} height={height}>
          <polyline
            points={stroke.map((p) => p.join(",")).join(" ")}
            fill="none"
            stroke={tool.brush.erase ? "white" : "hsl(3 76% 48%)"}
            strokeOpacity={0.55}
            strokeWidth={Math.max(2, brushR * 2)}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      )}
      {paints && hover && (
        <div className="pointer-events-none absolute rounded-full border border-white" style={{ left: hover[0] - brushR, top: hover[1] - brushR, width: brushR * 2, height: brushR * 2, boxShadow: "0 0 0 1px rgba(0,0,0,0.4)" }} />
      )}
      {handles}
      {!mask && recipe.masks.length > 0 && <Hint>Choose a mask in the panel to edit it.</Hint>}
    </div>
  );
}

function Handle({ x, y, filled, onDown, label }: { x: number; y: number; filled?: boolean; onDown: (e: React.PointerEvent) => void; label: string }) {
  return (
    <div
      className="absolute flex h-11 w-11 -translate-x-1/2 -translate-y-1/2 cursor-grab items-center justify-center"
      style={{ left: x, top: y }}
      onPointerDown={onDown}
      title={label}
      aria-label={label}
      role="presentation"
    >
      <span className={`block h-4 w-4 rounded-full border-2 border-white shadow ${filled ? "bg-ink" : "bg-transparent"}`} />
    </div>
  );
}

function Hint({ children }: { children: React.ReactNode }) {
  return <p className="pointer-events-none absolute inset-x-0 bottom-2 mx-auto w-fit rounded bg-ink/80 px-3 py-1.5 text-[12px] text-white">{children}</p>;
}

// ---------------------------------------------------------------- retouch

function RetouchOverlay({ width, height }: Props) {
  const { recipe, apply, tool, setTool, small, getSmall, notice } = useEdit();
  const scale = useScale(small, recipe, false, width);
  const ref = useRef<HTMLDivElement | null>(null);
  const [stroke, setStroke] = useState<[number, number][] | null>(null);
  const [hover, setHover] = useState<[number, number] | null>(null);
  const pts = useRef<[number, number][]>([]);
  const downAt = useRef<{ x: number; y: number } | null>(null);
  const sw = small?.width ?? 1, sh = small?.height ?? 1;
  const aspect = sw / sh;
  const ai = tool.retouchMode === "erase" || tool.retouchMode === "generate";

  const toOrig = (e: React.PointerEvent): [number, number] => {
    const [u, v] = pointerToUnit(e.clientX, e.clientY, ref.current!.getBoundingClientRect());
    return viewToOriginal(u, v, sw, sh, recipe, false);
  };
  const toScreen = (x: number, y: number): [number, number] => {
    const [u, v] = originalToView(x, y, sw, sh, recipe, false);
    return [u * width, v * height];
  };

  function down(e: React.PointerEvent) {
    if (!small) return;
    e.preventDefault();
    (e.currentTarget as Element).setPointerCapture(e.pointerId);
    const [x, y] = toOrig(e);
    if (tool.retouchMode === "heal") {
      const hit = spotAt(recipe.heal, x, y, aspect);
      if (hit >= 0) {
        apply({ ...cloneRecipe(recipe), heal: recipe.heal.filter((_, i) => i !== hit) });
        return;
      }
    }
    const r = ref.current!.getBoundingClientRect();
    pts.current = [[x, y]];
    downAt.current = { x: e.clientX, y: e.clientY };
    setStroke([[e.clientX - r.left, e.clientY - r.top]]);
  }
  function move(e: React.PointerEvent) {
    const r = ref.current!.getBoundingClientRect();
    setHover([e.clientX - r.left, e.clientY - r.top]);
    if (!stroke) return;
    pts.current.push(toOrig(e));
    setStroke((s) => (s ? [...s, [e.clientX - r.left, e.clientY - r.top]] : s));
  }
  async function up(e: React.PointerEvent) {
    if (!stroke) return;
    const points = simplifyStroke(pts.current, tool.healSize / 4);
    const tap = downAt.current ? Math.hypot(e.clientX - downAt.current.x, e.clientY - downAt.current.y) < 6 : true;
    setStroke(null);
    pts.current = [];
    downAt.current = null;
    const size = tool.healSize;
    if (ai) {
      setTool({ aiStrokes: [...tool.aiStrokes, { points, size, feather: 20, flow: 100, erase: false }].slice(-200) });
      return;
    }
    const room = MAX_HEAL_SPOTS - recipe.heal.length;
    if (room <= 0) {
      notice(`A photo can have up to ${MAX_HEAL_SPOTS} heal spots. Clear some first.`);
      return;
    }
    const spots: HealSpotR[] = tap ? [{ x: points[0][0], y: points[0][1], r: size }] : spotsAlongStroke(points, size, aspect, room);
    try {
      const img = await getSmall();
      for (const sp of spots) {
        const src = findHealSource(img, sp);
        sp.sx = src.sx;
        sp.sy = src.sy;
      }
    } catch {
      // The pipeline picks a source itself when none is stored.
    }
    apply({ ...cloneRecipe(recipe), heal: [...recipe.heal, ...spots].slice(0, MAX_HEAL_SPOTS) });
    if (!tap && spots.length >= room) notice("Reached the heal spot limit for this photo.");
  }

  const brushR = tool.healSize * sw * scale;
  return (
    <div
      ref={ref}
      className="absolute inset-0 cursor-crosshair touch-none select-none"
      onPointerDown={down}
      onPointerMove={move}
      onPointerUp={up}
      onPointerCancel={() => {
        setStroke(null);
        pts.current = [];
      }}
      onPointerLeave={() => setHover(null)}
    >
      {small && (
        <svg className="pointer-events-none absolute inset-0 overflow-visible" width={width} height={height}>
          {!ai &&
            recipe.heal.map((sp, i) => {
              const [x, y] = toScreen(sp.x, sp.y);
              const rr = Math.max(3, sp.r * sw * scale);
              return (
                <g key={i}>
                  <circle cx={x} cy={y} r={rr} fill="none" stroke="white" strokeWidth={1.5} />
                  <circle cx={x} cy={y} r={rr} fill="none" stroke="black" strokeOpacity={0.4} strokeWidth={1} strokeDasharray="3 3" />
                </g>
              );
            })}
          {ai &&
            tool.aiStrokes.map((st, i) => (
              <polyline
                key={i}
                points={st.points.map(([x, y]) => toScreen(x, y).map((n) => n.toFixed(1)).join(",")).join(" ")}
                fill="none"
                stroke="hsl(3 76% 48%)"
                strokeOpacity={0.5}
                strokeWidth={Math.max(2, st.size * sw * scale * 2)}
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            ))}
          {stroke && (
            <polyline
              points={stroke.map((p) => p.join(",")).join(" ")}
              fill="none"
              stroke={ai || tool.retouchMode === "remove" ? "hsl(3 76% 48%)" : "white"}
              strokeOpacity={0.5}
              strokeWidth={Math.max(2, brushR * 2)}
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          )}
        </svg>
      )}
      {hover && <div className="pointer-events-none absolute rounded-full border border-white" style={{ left: hover[0] - brushR, top: hover[1] - brushR, width: brushR * 2, height: brushR * 2, boxShadow: "0 0 0 1px rgba(0,0,0,0.4)" }} />}
    </div>
  );
}
