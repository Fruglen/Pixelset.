"use client";

// Pixora Photo Editor: the Edit view.
//
// Image in the middle (preview rendered by the Web Worker at the canvas size,
// fast while a slider moves and a full pass on release), panels on the right
// on a desktop and in a bottom sheet on a phone, filmstrip at the bottom.
// Every change goes through apply() -> setRecipe() in the store; the
// workspace saves it in the background. Undo/redo history is kept per photo
// for the session.

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { copyGroups, isNeutral, neutralRecipe, type Recipe } from "@/lib/editor/recipe";
import type { RGBAImage } from "@/lib/editor/types";
import { loadOriginal, renderPreview } from "./render-client";
import {
  currentItem,
  getStore,
  setCurrent,
  setRecipe,
  toast,
  updateStates,
  useEditorStore,
  type EditorItem,
  type EditorState,
} from "./editor-store";
import {
  clampPan,
  emptyHistory,
  filmstripItems,
  fitInto,
  histograms,
  previewEdge,
  pushHistory,
  redoHistory,
  sameRecipe,
  stepId,
  undoHistory,
  type History,
} from "./edit-logic";
import { DEFAULT_TOOL, EditCtx, TABS, type EditCtxValue, type Histograms, type TabId, type ToolState } from "./panels/edit-context";
import AdjustPanel from "./panels/adjust-panel";
import CropPanel from "./panels/crop-panel";
import MaskPanel from "./panels/mask-panel";
import RetouchPanel from "./panels/retouch-panel";
import StylesPanel from "./panels/styles-panel";
import PresetsPanel from "./panels/presets-panel";
import SyncPanel, { copySettings, pasteSettings } from "./panels/sync-panel";
import Overlays from "./panels/overlays";

// Undo history per photo, kept while the editor is open.
const histories = new Map<string, History>();
// Small copies of photos for heal sources, sky and straighten, by photo + retouch picture.
const smallCache = new Map<string, Promise<RGBAImage>>();

const isTyping = (t: EventTarget | null) => {
  const el = t as HTMLElement | null;
  if (!el) return false;
  if (el.isContentEditable) return true;
  const tag = el.tagName;
  if (tag === "TEXTAREA" || tag === "SELECT") return true;
  if (tag === "INPUT") {
    const type = (el as HTMLInputElement).type;
    return type !== "checkbox" && type !== "button" && type !== "radio";
  }
  return false;
};

export default function EditView() {
  const items = useEditorStore((s) => s.items);
  const currentId = useEditorStore((s) => s.currentId);
  const item = useEditorStore((s) => currentItem(s));
  const strip = useMemo(() => filmstripItems(items), [items]);

  // Start on the first photo in Edit when nothing is chosen.
  useEffect(() => {
    if (!item && strip.length) setCurrent(strip[0].photo.id);
  }, [item, strip]);

  if (!item) {
    return (
      <div className="mx-auto max-w-md px-5 py-16 text-center">
        <p className="sheet-label mb-3">Edit</p>
        <h2 className="font-display text-[24px] leading-tight">No photo to edit</h2>
        <p className="mt-3 text-sm text-neutral-600">Pick photos in Cull and send them to Edit, or open a photo from your device.</p>
      </div>
    );
  }
  return <EditSession key={item.photo.id} item={item} strip={strip} currentId={currentId} />;
}

function EditSession({ item, strip, currentId }: { item: EditorItem; strip: EditorItem[]; currentId: string | null }) {
  const photoId = item.photo.id;
  const neutral = useMemo(() => neutralRecipe(), []);
  const recipe = item.state.recipe ?? neutral;

  const [tool, setToolState] = useState<ToolState>(() => ({ ...DEFAULT_TOOL, tab: lastTab }));
  const setTool = useCallback((patch: Partial<ToolState>) => {
    if (patch.tab) lastTab = patch.tab;
    setToolState((t) => ({ ...t, ...patch }));
  }, []);
  const [dragging, setDraggingState] = useState(false);
  const [, setHv] = useState(0);
  const [small, setSmall] = useState<RGBAImage | null>(null);
  const [hist, setHist] = useState<Histograms | null>(null);
  const [rendered, setRendered] = useState<{ w: number; h: number } | null>(null);
  const [renderError, setRenderError] = useState("");
  const [before, setBefore] = useState(false);
  const [split, setSplit] = useState(false);
  const [splitAt, setSplitAt] = useState(0.5);
  const [zoom100, setZoom100] = useState(false);
  const [pan, setPan] = useState<[number, number]>([0, 0]);
  const [stage, setStage] = useState({ w: 0, h: 0 });
  const [sheetOpen, setSheetOpen] = useState(true);
  const [dpr, setDpr] = useState(1);

  const stageRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const beforeRef = useRef<HTMLCanvasElement | null>(null);
  const seq = useRef(0);
  const beforeKey = useRef("");

  // ------------------------------------------------------------ recipe changes

  const applyTo = useCallback((id: string, next: Recipe, extra?: Partial<EditorState>, key: string | null = null) => {
    const it = getStore().items.find((i) => i.photo.id === id);
    if (!it) return;
    const prev = it.state.recipe ?? neutralRecipe();
    const changed = !sameRecipe(prev, next);
    if (changed) {
      histories.set(id, pushHistory(histories.get(id) ?? emptyHistory(), prev, key ? `${id}:${key}` : null));
      setRecipe(id, isNeutral(next) ? null : next);
    }
    if (extra) updateStates([id], extra);
    if (changed) setHv((n) => n + 1);
  }, []);

  const apply = useCallback((next: Recipe, key: string | null = null) => applyTo(photoId, next, undefined, key), [applyTo, photoId]);

  const undo = useCallback(() => {
    const cur = getStore().items.find((i) => i.photo.id === photoId)?.state.recipe ?? neutralRecipe();
    const r = undoHistory(histories.get(photoId) ?? emptyHistory(), cur);
    if (!r) return;
    histories.set(photoId, r.history);
    setRecipe(photoId, isNeutral(r.recipe) ? null : r.recipe);
    setHv((n) => n + 1);
  }, [photoId]);

  const redo = useCallback(() => {
    const cur = getStore().items.find((i) => i.photo.id === photoId)?.state.recipe ?? neutralRecipe();
    const r = redoHistory(histories.get(photoId) ?? emptyHistory(), cur);
    if (!r) return;
    histories.set(photoId, r.history);
    setRecipe(photoId, isNeutral(r.recipe) ? null : r.recipe);
    setHv((n) => n + 1);
  }, [photoId]);

  const hist0 = histories.get(photoId);
  const canUndo = !!hist0?.past.length;
  const canRedo = !!hist0?.future.length;

  // ------------------------------------------------------------ small copy

  const retouchUrl = recipe.retouchUrl;
  const getSmall = useCallback(() => {
    const key = `${photoId}|${retouchUrl}`;
    const cached = smallCache.get(key);
    if (cached) return cached;
    const r = neutralRecipe();
    r.retouchUrl = retouchUrl;
    const p: Promise<RGBAImage> = loadOriginal(item.photo, 1024, r);
    p.catch(() => smallCache.delete(key));
    smallCache.set(key, p);
    return p;
    // item.photo is the same object for this session
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [photoId, retouchUrl]);

  useEffect(() => {
    let live = true;
    getSmall()
      .then((img) => live && setSmall(img))
      .catch(() => null);
    return () => {
      live = false;
    };
  }, [getSmall]);

  // ------------------------------------------------------------ stage size

  useEffect(() => {
    setDpr(window.devicePixelRatio || 1);
    const el = stageRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setStage({ w: el.clientWidth, h: el.clientHeight }));
    ro.observe(el);
    setStage({ w: el.clientWidth, h: el.clientHeight });
    return () => ro.disconnect();
  }, []);

  // ------------------------------------------------------------ render

  const ignoreCrop = tool.tab === "crop";
  const nativeLong = item.photo.width && item.photo.height ? Math.max(item.photo.width, item.photo.height) : null;
  const edge = stage.w && stage.h ? previewEdge(stage.w, stage.h, dpr, zoom100, nativeLong) : 0;
  const needBefore = before || split;

  useEffect(() => {
    if (!edge) return;
    const my = ++seq.current;
    let cancelled = false;
    (async () => {
      try {
        const img = await renderPreview(item.photo, recipe, { maxEdge: edge, fast: dragging, ignoreCrop });
        if (cancelled || my !== seq.current) return;
        const cv = canvasRef.current;
        if (cv) {
          cv.width = img.width;
          cv.height = img.height;
          cv.getContext("2d")?.putImageData(new ImageData(img.data, img.width, img.height), 0, 0);
        }
        setRendered((r) => (r && r.w === img.width && r.h === img.height ? r : { w: img.width, h: img.height }));
        setRenderError("");
        if (!dragging) setHist(histograms(img));
        if (needBefore) {
          const b = copyGroups(recipe, neutralRecipe(), ["crop"]);
          b.lens.distortion = recipe.lens.distortion;
          const key = `${photoId}|${JSON.stringify(b.geo)}|${b.lens.distortion}|${edge}|${ignoreCrop}`;
          if (key !== beforeKey.current) {
            const bimg = await renderPreview(item.photo, b, { maxEdge: edge, fast: true, ignoreCrop });
            if (cancelled || my !== seq.current) return;
            const bc = beforeRef.current;
            if (bc) {
              bc.width = bimg.width;
              bc.height = bimg.height;
              bc.getContext("2d")?.putImageData(new ImageData(bimg.data, bimg.width, bimg.height), 0, 0);
              beforeKey.current = key;
            }
          }
        }
      } catch (e) {
        if (cancelled || my !== seq.current) return;
        // A newer request replaced this one, or the photo could not be read.
        const msg = e instanceof Error ? e.message : "";
        if (!/abort|superseded|cancel|stale|newer/i.test(msg)) setRenderError("This photo could not be shown. Check your connection and try again.");
      }
    })();
    return () => {
      cancelled = true;
    };
    // item.photo is stable for the session
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [recipe, edge, dragging, ignoreCrop, needBefore, photoId]);

  // ------------------------------------------------------------ keyboard

  const recipeRef = useRef(recipe);
  recipeRef.current = recipe;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const mod = e.metaKey || e.ctrlKey;
      const typing = isTyping(e.target);
      const k = e.key.toLowerCase();
      if (mod && k === "z" && !typing) {
        e.preventDefault();
        if (e.shiftKey) redo();
        else undo();
        return;
      }
      if (mod && k === "y" && !typing) {
        e.preventDefault();
        redo();
        return;
      }
      if (mod && e.shiftKey && k === "c" && !typing) {
        e.preventDefault();
        copySettings(item, recipeRef.current);
        toast("Settings copied. Paste with Ctrl+Shift+V.");
        return;
      }
      if (mod && e.shiftKey && k === "v" && !typing) {
        e.preventDefault();
        const r = pasteSettings((id, next, extra) => applyTo(id, next, extra));
        toast(r ? `Pasted on ${r.count} photo${r.count === 1 ? "" : "s"}${r.locked ? `, ${r.locked} locked skipped` : ""}.` : "Copy settings first (Ctrl+Shift+C).");
        return;
      }
      if (typing || mod || e.altKey) return;
      if (e.key === "\\") {
        e.preventDefault();
        setBefore(true);
        return;
      }
      if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
        const t = e.target as HTMLElement | null;
        if (t && t.tagName === "INPUT") return; // a focused slider uses the arrows
        e.preventDefault();
        const next = stepId(
          strip.map((i) => i.photo.id),
          currentId,
          e.key === "ArrowLeft" ? -1 : 1,
        );
        if (next && next !== currentId) setCurrent(next);
      }
    };
    const onUp = (e: KeyboardEvent) => {
      if (e.key === "\\") setBefore(false);
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener("keyup", onUp);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("keyup", onUp);
    };
  }, [undo, redo, applyTo, item, strip, currentId]);

  // ------------------------------------------------------------ layout maths

  const pad = 16;
  const shown = rendered
    ? zoom100
      ? { width: Math.round(rendered.w / dpr), height: Math.round(rendered.h / dpr) }
      : fitInto(rendered.w, rendered.h, Math.max(1, stage.w - pad * 2), Math.max(1, stage.h - pad * 2))
    : { width: 0, height: 0 };
  const [px, py] = zoom100 ? clampPan(pan[0], pan[1], shown.width, shown.height, stage.w, stage.h) : [0, 0];
  const overlayTab = tool.tab === "crop" || tool.tab === "masks" || tool.tab === "retouch";

  const panDrag = useRef<{ x: number; y: number; px: number; py: number } | null>(null);
  const stageDown = (e: React.PointerEvent) => {
    if (!zoom100 || (overlayTab && !e.shiftKey && e.target !== stageRef.current)) return;
    panDrag.current = { x: e.clientX, y: e.clientY, px, py };
    (e.currentTarget as Element).setPointerCapture(e.pointerId);
  };
  const stageMove = (e: React.PointerEvent) => {
    const d = panDrag.current;
    if (!d) return;
    setPan([d.px + e.clientX - d.x, d.py + e.clientY - d.y]);
  };
  const stageUp = () => {
    panDrag.current = null;
  };

  const splitDrag = useRef(false);

  const ctx: EditCtxValue = {
    item,
    recipe,
    apply,
    applyTo: (id, next, extra) => applyTo(id, next, extra),
    setDragging: setDraggingState,
    tool,
    setTool,
    getSmall,
    small,
    hist,
    notice: toast,
  };

  const idx = strip.findIndex((i) => i.photo.id === photoId);
  const frameNo = String((idx >= 0 ? idx : getStore().items.findIndex((i) => i.photo.id === photoId)) + 1).padStart(3, "0");
  const edited = !!item.state.recipe;

  return (
    <EditCtx.Provider value={ctx}>
      <div className="absolute inset-0 flex flex-col bg-white md:flex-row">
        {/* ------------------------------------------------ picture column */}
        <div className="flex min-h-0 min-w-0 flex-1 flex-col">
          {/* toolbar */}
          <div className="flex h-12 shrink-0 items-center gap-0.5 border-b border-neutral-200 px-1 md:gap-1 md:px-3">
            <span className="frame-no hidden md:inline">{frameNo}</span>
            <span className="hidden min-w-0 max-w-[16rem] truncate text-[13px] text-neutral-600 lg:inline" title={item.photo.filename}>
              {item.photo.filename}
            </span>
            <div className="flex flex-1 items-center justify-start gap-0.5 md:justify-center md:gap-1">
              <ToolButton onClick={undo} disabled={!canUndo} label="Undo (Ctrl+Z)">
                <IconUndo />
              </ToolButton>
              <ToolButton onClick={redo} disabled={!canRedo} label="Redo (Shift+Ctrl+Z)">
                <IconUndo flip />
              </ToolButton>
              <span className="mx-1 h-5 w-px bg-neutral-200" aria-hidden />
              <button
                type="button"
                className={`h-11 select-none px-2 text-[13px] ${before ? "font-bold text-ink" : "text-neutral-600 hover:text-ink"}`}
                onPointerDown={() => setBefore(true)}
                onPointerUp={() => setBefore(false)}
                onPointerLeave={() => setBefore(false)}
                onPointerCancel={() => setBefore(false)}
                onContextMenu={(e) => e.preventDefault()}
                title="Hold to see the original (or hold \)"
                aria-pressed={before}
              >
                Before
              </button>
              <button type="button" className={`h-11 px-2 text-[13px] ${split ? "font-bold text-ink" : "text-neutral-600 hover:text-ink"}`} onClick={() => setSplit(!split)} aria-pressed={split} title="Before and after side by side">
                Split
              </button>
              <button
                type="button"
                className="h-11 px-2 font-mono text-[12px] text-neutral-600 hover:text-ink"
                onClick={() => {
                  setZoom100(!zoom100);
                  setPan([0, 0]);
                }}
                title={zoom100 ? "Fit to screen" : "Zoom to 100%"}
              >
                {zoom100 ? "Fit" : "100%"}
              </button>
              <span className="mx-1 h-5 w-px bg-neutral-200" aria-hidden />
              <button type="button" className="h-11 px-2 text-[13px] text-neutral-600 hover:text-ink disabled:opacity-40" disabled={!edited} onClick={() => apply(neutralRecipe())} title="Reset all edits on this photo (undo brings them back)">
                Reset
              </button>
            </div>
            <a href="/editor?pro=1" className="hidden h-11 items-center px-2 text-[13px] text-neutral-600 hover:text-ink md:inline-flex" title="Layers and advanced retouching">
              Layers
            </a>
          </div>

          {/* stage */}
          <div
            ref={stageRef}
            className={`relative min-h-[30vh] flex-1 overflow-hidden bg-neutral-100 ${zoom100 && !overlayTab ? "cursor-grab" : ""}`}
            onPointerDown={stageDown}
            onPointerMove={stageMove}
            onPointerUp={stageUp}
            onPointerCancel={stageUp}
          >
            <div
              className="absolute left-1/2 top-1/2"
              style={{ width: shown.width, height: shown.height, transform: `translate(calc(-50% + ${px}px), calc(-50% + ${py}px))` }}
            >
              <canvas ref={canvasRef} className="absolute inset-0 h-full w-full" style={{ visibility: before ? "hidden" : "visible" }} aria-label={`Edited preview of ${item.photo.filename}`} role="img" />
              <canvas
                ref={beforeRef}
                className="pointer-events-none absolute inset-0 h-full w-full"
                style={{ visibility: needBefore ? "visible" : "hidden", clipPath: before ? undefined : `inset(0 ${(1 - splitAt) * 100}% 0 0)` }}
                aria-hidden
              />
              {split && !before && (
                <div
                  className="absolute inset-y-0 z-10 flex w-11 -translate-x-1/2 cursor-ew-resize touch-none justify-center"
                  style={{ left: `${splitAt * 100}%` }}
                  onPointerDown={(e) => {
                    e.stopPropagation();
                    splitDrag.current = true;
                    (e.currentTarget as Element).setPointerCapture(e.pointerId);
                  }}
                  onPointerMove={(e) => {
                    if (!splitDrag.current) return;
                    const r = (e.currentTarget.parentElement as HTMLElement).getBoundingClientRect();
                    setSplitAt(Math.min(0.98, Math.max(0.02, (e.clientX - r.left) / r.width)));
                  }}
                  onPointerUp={() => (splitDrag.current = false)}
                  role="separator"
                  aria-label="Drag to compare before and after"
                >
                  <span className="h-full w-px bg-white shadow" />
                  <span className="absolute left-1/2 top-2 -translate-x-[calc(100%+6px)] bg-ink/80 px-1.5 py-0.5 font-mono text-[10px] uppercase text-white">Before</span>
                  <span className="absolute left-1/2 top-2 translate-x-[6px] bg-ink/80 px-1.5 py-0.5 font-mono text-[10px] uppercase text-white">After</span>
                </div>
              )}
              {!before && !split && <Overlays width={shown.width} height={shown.height} />}
            </div>
            {!rendered && !renderError && <p className="frame-meta absolute inset-0 flex items-center justify-center">Loading photo…</p>}
            {renderError && <p className="absolute inset-x-4 top-4 bg-white px-3 py-2 text-sm text-ink shadow-lift">{renderError}</p>}
            {before && <span className="pointer-events-none absolute left-3 top-3 bg-ink/80 px-2 py-1 font-mono text-[11px] uppercase text-white">Before</span>}
            {dragging && <span className="pointer-events-none absolute right-3 top-3 font-mono text-[10px] uppercase text-neutral-500">Preview</span>}
          </div>

          {/* filmstrip */}
          <Filmstrip strip={strip} currentId={currentId} />
        </div>

        {/* ------------------------------------------------ panels */}
        <aside className="flex min-h-0 shrink-0 flex-col border-t-[1.5px] border-ink bg-white md:w-[340px] md:border-l md:border-t-0 md:border-neutral-200 lg:w-[360px]">
          <nav className="flex shrink-0 overflow-x-auto border-b border-neutral-200 md:grid md:grid-cols-4" role="tablist" aria-label="Edit tools">
            {TABS.map((t) => (
              <button
                key={t.id}
                type="button"
                role="tab"
                aria-selected={tool.tab === t.id}
                onClick={() => {
                  if (tool.tab === t.id) setSheetOpen(!sheetOpen);
                  else {
                    setTool({ tab: t.id });
                    setSheetOpen(true);
                  }
                }}
                className={`h-11 shrink-0 whitespace-nowrap px-3.5 text-[13px] md:px-1 ${tool.tab === t.id ? "tab-active" : "tab-inactive"}`}
              >
                {t.label}
              </button>
            ))}
          </nav>
          <div className={`${sheetOpen ? "max-h-[36vh]" : "max-h-0"} overflow-y-auto overscroll-contain px-4 md:max-h-none md:flex-1`}>
            <Panel tab={tool.tab} />
          </div>
        </aside>
      </div>
    </EditCtx.Provider>
  );
}

// Remember the open tab when switching photos.
let lastTab: TabId = "adjust";

function Panel({ tab }: { tab: TabId }) {
  switch (tab) {
    case "adjust":
      return <AdjustPanel />;
    case "crop":
      return <CropPanel />;
    case "masks":
      return <MaskPanel />;
    case "retouch":
      return <RetouchPanel />;
    case "styles":
      return <StylesPanel />;
    case "presets":
      return <PresetsPanel />;
    case "sync":
      return <SyncPanel />;
  }
}

function Filmstrip({ strip, currentId }: { strip: EditorItem[]; currentId: string | null }) {
  const selected = useEditorStore((s) => s.selected);
  const ref = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    const el = ref.current?.querySelector<HTMLElement>(`[data-id="${CSS.escape(currentId ?? "")}"]`);
    el?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [currentId]);
  if (strip.length <= 1) return null;
  const sel = new Set(selected);
  return (
    <div ref={ref} className="flex h-[66px] shrink-0 gap-2 overflow-x-auto border-t border-neutral-200 bg-white px-2 py-1.5 md:h-[92px]" aria-label="Photos in Edit">
      {strip.map((it, i) => {
        const cur = it.photo.id === currentId;
        const isSel = sel.has(it.photo.id) && selected.length > 1;
        return (
          <button
            key={it.photo.id}
            type="button"
            data-id={it.photo.id}
            onClick={(e) => setCurrent(it.photo.id, { toggle: e.metaKey || e.ctrlKey, extend: e.shiftKey })}
            className="flex shrink-0 flex-col items-center gap-0.5"
            title={`${it.photo.filename}${it.state.recipe ? " · edited" : ""}`}
            aria-current={cur ? "true" : undefined}
          >
            <span className={`relative block h-[42px] w-[42px] bg-neutral-100 md:h-[64px] md:w-[64px] ${isSel ? "pick-ring" : cur ? "outline outline-2 outline-offset-2 outline-ink" : ""}`}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={it.photo.thumb || it.photo.src} alt="" loading="lazy" className="h-full w-full object-cover" draggable={false} />
              {it.state.recipe && <span className="absolute bottom-0.5 right-0.5 bg-white px-1 font-mono text-[9px] font-semibold uppercase leading-tight text-ink">Ed</span>}
              {it.state.analysis && (it.state.analysis as Record<string, unknown>).locked === true && (
                <span className="absolute left-0.5 top-0.5 bg-ink px-1 font-mono text-[9px] uppercase leading-tight text-white" aria-label="locked">
                  Lk
                </span>
              )}
            </span>
            <span className={`frame-no ${isSel ? "is-picked" : ""}`}>{String(i + 1).padStart(3, "0")}</span>
          </button>
        );
      })}
    </div>
  );
}

function ToolButton({ onClick, disabled, label, children }: { onClick: () => void; disabled?: boolean; label: string; children: React.ReactNode }) {
  return (
    <button type="button" onClick={onClick} disabled={disabled} className="inline-flex h-11 w-11 items-center justify-center text-ink hover:bg-neutral-100 disabled:opacity-30" aria-label={label} title={label}>
      {children}
    </button>
  );
}

function IconUndo({ flip }: { flip?: boolean }) {
  return (
    <svg width="20" height="20" viewBox="0 0 20 20" fill="none" aria-hidden style={flip ? { transform: "scaleX(-1)" } : undefined}>
      <path d="M7 5 3.5 8.5 7 12" stroke="currentColor" strokeWidth="1.7" strokeLinecap="square" />
      <path d="M4 8.5h7.5a4.5 4.5 0 0 1 0 9H8" stroke="currentColor" strokeWidth="1.7" />
    </svg>
  );
}
