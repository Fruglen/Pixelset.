"use client";

// Pixora Photo Editor: Cull mode. A contact sheet of the project with a
// Focus (loupe) view, flags, stars and colour labels from the keyboard or
// big buttons, filters, on-device smart culling (sharpness, exposure,
// near-duplicates), optional AI face and eye checks, and Send to Edit.
// The pure logic lives in cull-logic.ts.

import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import {
  getStore,
  setMode,
  setStore,
  toast,
  updateStates,
  useEditorStore,
  type ColorLabel,
  type EditorItem,
  type Flag,
} from "./editor-store";
import {
  DEFAULT_FILTER,
  TIER_LABEL,
  aiOf,
  buildTiles,
  chunk,
  clickSelection,
  computeCull,
  countItems,
  filterItems,
  frameNo,
  hasIssue,
  isDefaultFilter,
  keyAction,
  mergeAiResults,
  moveIndex,
  needsStats,
  planSuggestions,
  rangeIds,
  reasonsFor,
  runPool,
  sendToEditTargets,
  withAi,
  withStats,
  type AiFilter,
  type AiInfo,
  type CullAction,
  type CullFilter,
  type CullInfo,
  type CullSettings,
  type FlagFilter,
  type LabelFilter,
  type Tile,
} from "./cull-logic";
import { thumbStats } from "./render-client";
import { PxToggle } from "@/components/px-toggle";

// ---------------------------------------------------------------- constants

const LABELS: { id: Exclude<ColorLabel, "">; name: string; key: string; dot: string }[] = [
  { id: "red", name: "Red", key: "6", dot: "bg-brand-500" },
  { id: "yellow", name: "Yellow", key: "7", dot: "bg-amber-400" },
  { id: "green", name: "Green", key: "8", dot: "bg-ok-500" },
  { id: "blue", name: "Blue", key: "9", dot: "bg-blue-500" },
  { id: "purple", name: "Purple", key: "", dot: "bg-purple-500" },
];
const DOT: Record<string, string> = { red: "bg-brand-500", yellow: "bg-amber-400", green: "bg-ok-500", blue: "bg-blue-500", purple: "bg-purple-500" };

const AI_FILTERS: { id: AiFilter; label: string }[] = [
  { id: "all", label: "Any" },
  { id: "top", label: "Top picks" },
  { id: "candidate", label: "Candidates" },
  { id: "reject", label: "Suggested rejects" },
  { id: "issues", label: "Any issue" },
  { id: "blur", label: "Blurry" },
  { id: "eyes", label: "Closed eyes" },
  { id: "exposure", label: "Exposure" },
  { id: "inEdit", label: "In Edit" },
  { id: "unanalysed", label: "Not analysed" },
];

const FLAG_FILTERS: { id: FlagFilter; label: string }[] = [
  { id: "all", label: "All" },
  { id: "picks", label: "Picks" },
  { id: "rejects", label: "Rejects" },
  { id: "unflagged", label: "Unflagged" },
];

const TILE_SIZES = [
  { id: "s", label: "Small", px: 112 },
  { id: "m", label: "Medium", px: 176 },
  { id: "l", label: "Large", px: 264 },
];

const SETTINGS_KEY = "pixora-cull-settings";
const ANALYZE_AT_ONCE = 3;
const AI_CHUNK = 40;

// ---------------------------------------------------------------- background jobs
// Analysis and AI checks keep running when the photographer switches to Edit
// and back, so their progress lives outside the component.

interface Job {
  kind: "analyze" | "ai";
  done: number;
  total: number;
  failed: number;
  stop: boolean;
}
let jobs: { analyze: Job | null; ai: Job | null } = { analyze: null, ai: null };
const jobListeners = new Set<() => void>();
function setJob(kind: "analyze" | "ai", job: Job | null) {
  jobs = { ...jobs, [kind]: job ? { ...job } : null };
  jobListeners.forEach((l) => l());
}
function stopRequested(kind: "analyze" | "ai"): boolean {
  const j: Job | null = jobs[kind];
  return !!j && j.stop;
}
function useJobs() {
  return useSyncExternalStore(
    (l) => {
      jobListeners.add(l);
      return () => {
        jobListeners.delete(l);
      };
    },
    () => jobs,
    () => jobs,
  );
}

async function analyzePhotos(redo: boolean) {
  if (jobs.analyze) return;
  const list = needsStats(getStore().items, redo);
  if (!list.length) {
    toast("Every photo is already analysed");
    return;
  }
  const job: Job = { kind: "analyze", done: 0, total: list.length, failed: 0, stop: false };
  const project = getStore().projectId;
  setJob("analyze", job);
  const res = await runPool(
    list,
    ANALYZE_AT_ONCE,
    async (it) => {
      const { stats } = await thumbStats(it.photo);
      updateStates([it.photo.id], (st) => ({ analysis: withStats(st, stats) }));
    },
    {
      shouldStop: () => stopRequested("analyze") || getStore().projectId !== project,
      onProgress: (done) => {
        job.done = done;
        setJob("analyze", job);
      },
    },
  );
  setJob("analyze", null);
  if (res.stopped) toast(`Analysis stopped after ${res.done - res.failed} photos`);
  else if (res.failed) toast(`Analysed ${res.done - res.failed} photos. ${res.failed} could not be read.`);
  else toast(`Analysed ${res.done} photos on this device`);
}

/** Returns false when the AI key is not connected. */
async function checkFaces(all: boolean): Promise<boolean> {
  if (jobs.ai) return true;
  const list = getStore().items.filter((it) => !it.photo.local && (all || !aiOf(it.state)));
  if (!list.length) {
    toast("Every photo has had a face check");
    return true;
  }
  const job: Job = { kind: "ai", done: 0, total: list.length, failed: 0, stop: false };
  const project = getStore().projectId;
  setJob("ai", job);
  let connected = true;
  let error = "";
  const parts = chunk(list, AI_CHUNK);
  for (let i = 0; i < parts.length; i++) {
    if (stopRequested("ai") || getStore().projectId !== project) break;
    const ids = parts[i].map((it) => it.photo.id);
    try {
      const res = await fetch("/api/editor/ai-faces", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ photoIds: ids }),
      });
      const json = (await res.json().catch(() => ({}))) as { connected?: boolean; results?: Record<string, unknown>; failed?: string[]; error?: string };
      if (json.connected === false) {
        connected = false;
        break;
      }
      const results = json.results ?? {};
      const patches = mergeAiResults(getStore().items, results);
      const got = Object.keys(patches);
      if (got.length) updateStates(got, (st) => ({ analysis: withAi(st, results[st.photoId] as AiInfo) }));
      job.failed += ids.length - got.length;
      if (!res.ok && !got.length) {
        error = json.error || "The face check did not answer";
        break;
      }
    } catch {
      error = "Could not reach the face check";
      job.failed += ids.length;
      break;
    }
    job.done += ids.length;
    setJob("ai", job);
  }
  const stopped = stopRequested("ai");
  setJob("ai", null);
  if (!connected) return false;
  if (error) toast(`${error}. Checked ${job.done - job.failed} photos.`);
  else if (stopped) toast(`Face check stopped after ${job.done - job.failed} photos`);
  else toast(job.failed ? `Checked ${job.done - job.failed} photos. ${job.failed} could not be checked.` : `Checked faces in ${job.done} photos`);
  return true;
}

// ---------------------------------------------------------------- helpers

/** Smart cull, recomputed only when analysis results or settings change (not on every flag). */
function useCullMap(items: EditorItem[], settings: CullSettings): Record<string, CullInfo> {
  const cache = useRef<{ refs: unknown[]; ids: string[]; s: string; map: Record<string, CullInfo> } | null>(null);
  const s = `${settings.sensitivity}|${settings.topPicks}`;
  const prev = cache.current;
  let same = !!prev && prev.s === s && prev.refs.length === items.length;
  if (same && prev) {
    for (let i = 0; i < items.length; i++) {
      if (prev.refs[i] !== items[i].state.analysis || prev.ids[i] !== items[i].photo.id) {
        same = false;
        break;
      }
    }
  }
  if (same && prev) return prev.map;
  const map = computeCull(items, settings);
  cache.current = { refs: items.map((it) => it.state.analysis), ids: items.map((it) => it.photo.id), s, map };
  return map;
}

function loupeSrc(thumb: string): string {
  return thumb.startsWith("/api/preview/") ? thumb.replace(/([?&])w=\d+/, "$1w=2048") : thumb;
}

function isTypingTarget(t: EventTarget | null): boolean {
  const el = t as HTMLElement | null;
  if (!el || !el.tagName) return false;
  const tag = el.tagName;
  return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || el.isContentEditable;
}

function Stars({ n, className = "" }: { n: number; className?: string }) {
  if (!n) return null;
  return (
    <span className={`font-mono text-[11px] leading-none tracking-tight text-ink ${className}`} aria-label={`${n} star${n === 1 ? "" : "s"}`}>
      {"★".repeat(n)}
    </span>
  );
}

function plural(n: number, one: string, many = `${one}s`) {
  return `${n} ${n === 1 ? one : many}`;
}

// ---------------------------------------------------------------- view

export default function CullView({ aiConnected }: { aiConnected: boolean }) {
  const items = useEditorStore((s) => s.items);
  const selected = useEditorStore((s) => s.selected);
  const currentId = useEditorStore((s) => s.currentId);
  const running = useJobs();

  const [view, setView] = useState<"grid" | "focus">("grid");
  const [filter, setFilter] = useState<CullFilter>(DEFAULT_FILTER);
  const [panel, setPanel] = useState<"none" | "filters" | "smart">("none");
  const [settings, setSettings] = useState<CullSettings>({ sensitivity: 50, topPicks: 0 });
  const [stack, setStack] = useState(true);
  const [expanded, setExpanded] = useState<number[]>([]);
  const [tileSize, setTileSize] = useState(176);
  const [cols, setCols] = useState(4);
  const [touch, setTouch] = useState(false);
  const [selectMode, setSelectMode] = useState(false);
  const [autoAdvance, setAutoAdvance] = useState(true);
  const [showFaces, setShowFaces] = useState(true);
  const [aiOff, setAiOff] = useState(!aiConnected);
  const [conflicts, setConflicts] = useState<number | null>(null);

  const gridRef = useRef<HTMLDivElement | null>(null);
  const tileEls = useRef<Record<string, HTMLElement | null>>({});
  const anchorRef = useRef<string | null>(null);
  const lastIndexRef = useRef(0);

  // Settings and device.
  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(SETTINGS_KEY);
      if (raw) {
        const v = JSON.parse(raw) as { sensitivity?: number; topPicks?: number; stack?: boolean; tile?: number; advance?: boolean };
        setSettings({ sensitivity: Number.isFinite(v.sensitivity) ? Number(v.sensitivity) : 50, topPicks: Number.isFinite(v.topPicks) ? Number(v.topPicks) : 0 });
        if (typeof v.stack === "boolean") setStack(v.stack);
        if (typeof v.advance === "boolean") setAutoAdvance(v.advance);
        if (v.tile && TILE_SIZES.some((t) => t.px === v.tile)) setTileSize(v.tile);
        else if (window.innerWidth < 640) setTileSize(112);
      } else if (window.innerWidth < 640) setTileSize(112);
    } catch {
      // defaults
    }
    setTouch(window.matchMedia("(pointer: coarse)").matches);
  }, []);
  useEffect(() => {
    try {
      window.localStorage.setItem(SETTINGS_KEY, JSON.stringify({ ...settings, stack, tile: tileSize, advance: autoAdvance }));
    } catch {
      // ignore
    }
  }, [settings, stack, tileSize, autoAdvance]);

  // Columns follow the grid width.
  useEffect(() => {
    const el = gridRef.current;
    if (!el) return;
    const measure = () => {
      const w = el.clientWidth - 24;
      setCols(Math.max(2, Math.floor((w + 12) / (tileSize + 12))));
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [tileSize, view]);

  const cullMap = useCullMap(items, settings);
  const visible = useMemo(() => filterItems(items, filter, cullMap), [items, filter, cullMap]);
  const tiles = useMemo(() => buildTiles(visible, items, cullMap, { stack, expanded }), [visible, items, cullMap, stack, expanded]);
  // The grid steps through tiles (a closed stack is one tile); Focus steps through every visible photo.
  const tileOrder = useMemo(() => tiles.map((t) => t.item.photo.id), [tiles]);
  const visibleOrder = useMemo(() => visible.map((it) => it.photo.id), [visible]);
  const order = view === "focus" ? visibleOrder : tileOrder;
  const counts = useMemo(() => countItems(items, cullMap), [items, cullMap]);
  const issueCounts = useMemo(() => {
    const c = { blur: 0, eyes: 0, exposure: 0 };
    for (let i = 0; i < items.length; i++) {
      const info = cullMap[items[i].photo.id];
      if (hasIssue(info, "blur")) c.blur++;
      if (hasIssue(info, "eyes")) c.eyes++;
      if (hasIssue(info, "exposure")) c.exposure++;
    }
    return c;
  }, [items, cullMap]);
  const frameOf = useMemo(() => {
    const m: Record<string, number> = {};
    for (let i = 0; i < items.length; i++) m[items[i].photo.id] = i + 1;
    return m;
  }, [items]);

  const current = items.find((it) => it.photo.id === currentId) ?? null;
  const currentIdx = currentId ? order.indexOf(currentId) : -1;
  if (currentIdx >= 0) lastIndexRef.current = currentIdx;

  // ------------------------------------------------------------ actions

  const targets = useCallback((): string[] => {
    const s = getStore();
    if (s.selected.length) return s.selected;
    return s.currentId ? [s.currentId] : [];
  }, []);

  const goTo = useCallback(
    (id: string, opts: { extend?: boolean } = {}) => {
      if (opts.extend) {
        setStore((s) => ({ currentId: id, selected: rangeIds(order, anchorRef.current ?? s.currentId, id) }));
      } else {
        anchorRef.current = id;
        setStore({ currentId: id, selected: [id] });
      }
      requestAnimationFrame(() => tileEls.current[id]?.scrollIntoView({ block: "nearest", inline: "nearest" }));
    },
    [order],
  );

  const move = useCallback(
    (dx: number, dy: number, extend = false) => {
      if (!order.length) return;
      const idx = currentId ? order.indexOf(currentId) : -1;
      let next: number;
      if (idx >= 0) next = moveIndex(idx, order.length, dx, dy, view === "grid" ? cols : 1);
      else {
        // The current photo just left the filter: step from where it was.
        const at = Math.min(lastIndexRef.current, order.length - 1);
        next = dx + dy > 0 ? at : Math.max(0, at - 1);
      }
      goTo(order[next], { extend });
    },
    [order, currentId, view, cols, goTo],
  );

  const applyFlag = useCallback(
    (flag: Flag) => {
      const ids = targets();
      if (!ids.length) return;
      updateStates(ids, { flag });
      if (ids.length > 1) toast(`${flag === "PICK" ? "Picked" : flag === "REJECT" ? "Rejected" : "Unflagged"} ${plural(ids.length, "photo")}`);
      else if (view === "focus" && autoAdvance) move(1, 0);
    },
    [targets, view, autoAdvance, move],
  );

  const applyRating = useCallback(
    (rating: number) => {
      const ids = targets();
      if (!ids.length) return;
      updateStates(ids, { rating });
      if (ids.length > 1) toast(rating ? `${plural(rating, "star")} on ${plural(ids.length, "photo")}` : `Cleared stars on ${plural(ids.length, "photo")}`);
    },
    [targets],
  );

  const applyLabel = useCallback(
    (label: ColorLabel) => {
      const ids = targets();
      if (!ids.length) return;
      updateStates(ids, { label });
      if (ids.length > 1) toast(label ? `${label[0].toUpperCase() + label.slice(1)} label on ${plural(ids.length, "photo")}` : `Cleared labels on ${plural(ids.length, "photo")}`);
    },
    [targets],
  );

  const openFocus = useCallback(
    (id?: string) => {
      const target = id ?? getStore().currentId ?? order[0];
      if (!target) return;
      anchorRef.current = target;
      setStore({ currentId: target, selected: [target] });
      setView("focus");
    },
    [order],
  );

  const backToGrid = useCallback(() => {
    setView("grid");
    const id = getStore().currentId;
    if (!id) return;
    // A photo inside a closed stack opens its stack, so it can be seen in the grid.
    const info = cullMap[id];
    if (stack && info && info.groupSize > 1 && !tileOrder.includes(id)) setExpanded((x) => (x.includes(info.group) ? x : x.concat(info.group)));
    setTimeout(() => tileEls.current[id]?.scrollIntoView({ block: "center" }), 30);
  }, [cullMap, stack, tileOrder]);

  const run = useCallback(
    (a: CullAction) => {
      switch (a.type) {
        case "grid":
          backToGrid();
          break;
        case "focus":
          openFocus();
          break;
        case "back":
          backToGrid();
          break;
        case "move":
          move(a.dx, a.dy, a.extend);
          break;
        case "flag":
          applyFlag(a.flag);
          break;
        case "rating":
          applyRating(a.rating);
          break;
        case "label":
          applyLabel(a.label);
          break;
        case "selectAll":
          setStore((s) => ({ selected: order.length ? order.slice() : s.selected, currentId: s.currentId && order.includes(s.currentId) ? s.currentId : order[0] ?? s.currentId }));
          break;
      }
    },
    [backToGrid, openFocus, move, applyFlag, applyRating, applyLabel, order],
  );

  // Keyboard.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || isTypingTarget(e.target)) return;
      const onButton = (e.target as HTMLElement | null)?.tagName === "BUTTON";
      if (onButton && (e.key === "Enter" || e.key === " ")) return;
      const a = keyAction(e, view);
      if (!a) return;
      e.preventDefault();
      run(a);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [view, run]);

  // Keep a current photo.
  useEffect(() => {
    if (!currentId && order.length) setStore({ currentId: order[0], selected: [order[0]] });
  }, [currentId, order]);

  function onTileClick(e: React.MouseEvent, id: string) {
    if (touch && !selectMode && !e.shiftKey) {
      openFocus(id);
      return;
    }
    const s = getStore();
    const toggle = e.metaKey || e.ctrlKey || selectMode;
    const sel = clickSelection(order, s.selected, anchorRef.current ?? s.currentId, id, { shift: e.shiftKey, toggle });
    if (!e.shiftKey) anchorRef.current = id;
    setStore({ selected: sel, currentId: id });
  }

  function toggleStack(group: number) {
    setExpanded((x) => (x.includes(group) ? x.filter((g) => g !== group) : x.concat(group)));
  }

  function sendToEdit() {
    const s = getStore();
    const source = s.selected.length > 1 ? "selection" : "picks";
    const ids = sendToEditTargets(s.items, s.selected, source);
    if (!ids.length) {
      toast("Pick some photos first (press P), or select the photos you want to edit");
      return;
    }
    updateStates(ids, { inEdit: true });
    setStore({ selected: ids, currentId: ids.includes(s.currentId ?? "") ? s.currentId : ids[0] });
    try {
      window.localStorage.setItem("pixora-editor-mode", "edit");
    } catch {
      // ignore
    }
    setMode("edit");
    toast(`${plural(ids.length, "photo")} sent to Edit`);
  }

  function applySuggestions(overwrite: boolean) {
    const plan = planSuggestions(getStore().items, cullMap, overwrite);
    if (!overwrite && plan.conflicts.length && conflicts === null) {
      setConflicts(plan.conflicts.length);
      return;
    }
    setConflicts(null);
    const picks = plan.changes.filter((c) => c.flag === "PICK").map((c) => c.id);
    const rejects = plan.changes.filter((c) => c.flag === "REJECT").map((c) => c.id);
    if (picks.length) updateStates(picks, { flag: "PICK" });
    if (rejects.length) updateStates(rejects, { flag: "REJECT" });
    if (!picks.length && !rejects.length) toast("Nothing to change: your flags already match the suggestions");
    else toast(`Flagged ${plural(picks.length, "pick")} and ${plural(rejects.length, "reject")}`);
  }

  async function startAiCheck(all: boolean) {
    const ok = await checkFaces(all);
    if (!ok) setAiOff(true);
  }

  const selCount = selected.length;
  const sendLabel = selCount > 1 ? `Send ${selCount} selected to Edit` : counts.picks ? `Send ${plural(counts.picks, "pick")} to Edit` : "Send to Edit";
  const activeFilters = (filter.flag !== "all" ? 1 : 0) + (filter.minStars ? 1 : 0) + (filter.label !== "any" ? 1 : 0) + (filter.ai !== "all" ? 1 : 0);

  if (!items.length) {
    return (
      <div className="mx-auto max-w-md px-5 py-16 text-center">
        <p className="sheet-label mb-3">Empty project</p>
        <p className="text-sm text-neutral-600">This gallery has no photos the editor can open yet.</p>
      </div>
    );
  }

  return (
    <div className="flex h-full flex-col">
      {/* Toolbar */}
      <div className="flex shrink-0 items-center gap-2 overflow-x-auto border-b border-neutral-200 px-2 py-1.5 md:px-4">
        <div className="flex shrink-0 border border-ink" role="group" aria-label="View">
          <button
            type="button"
            onClick={backToGrid}
            className={`h-10 px-3 text-sm font-bold ${view === "grid" ? "bg-ink text-white" : "bg-white text-ink hover:bg-neutral-100"}`}
            aria-pressed={view === "grid"}
            title="Grid (G)"
          >
            Grid
          </button>
          <button
            type="button"
            onClick={() => openFocus()}
            className={`h-10 px-3 text-sm font-bold ${view === "focus" ? "bg-ink text-white" : "bg-white text-ink hover:bg-neutral-100"}`}
            aria-pressed={view === "focus"}
            title="Focus (D)"
          >
            Focus
          </button>
        </div>
        <button
          type="button"
          onClick={() => setPanel(panel === "filters" ? "none" : "filters")}
          className={`btn-secondary h-10 shrink-0 ${panel === "filters" ? "bg-neutral-100" : ""}`}
          aria-expanded={panel === "filters"}
        >
          Filters{activeFilters ? <span className="font-mono text-xs">· {activeFilters}</span> : null}
        </button>
        <button
          type="button"
          onClick={() => setPanel(panel === "smart" ? "none" : "smart")}
          className={`btn-secondary h-10 shrink-0 ${panel === "smart" ? "bg-neutral-100" : ""}`}
          aria-expanded={panel === "smart"}
        >
          Smart cull
          {running.analyze ? (
            <span className="font-mono text-xs">
              {running.analyze.done}/{running.analyze.total}
            </span>
          ) : null}
        </button>
        {touch && view === "grid" ? (
          <button type="button" onClick={() => setSelectMode((v) => !v)} className={`btn-secondary h-10 shrink-0 ${selectMode ? "bg-neutral-100" : ""}`} aria-pressed={selectMode}>
            {selectMode ? "Done" : "Select"}
          </button>
        ) : null}
        <span className="frame-meta ml-auto shrink-0 whitespace-nowrap pl-2">
          {visible.length === items.length ? plural(items.length, "frame") : `${visible.length} of ${items.length}`}
          {selCount > 1 ? ` · ${selCount} selected` : ""}
        </span>
        {view === "grid" ? (
          <div className="hidden shrink-0 items-center gap-1 md:flex" role="group" aria-label="Thumbnail size">
            {TILE_SIZES.map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setTileSize(t.px)}
                className={`h-10 w-10 font-mono text-xs ${tileSize === t.px ? "border border-ink text-ink" : "text-neutral-500 hover:text-ink"}`}
                aria-pressed={tileSize === t.px}
                title={`${t.label} thumbnails`}
              >
                {t.id.toUpperCase()}
              </button>
            ))}
          </div>
        ) : null}
      </div>

      {/* Panels */}
      {panel === "filters" ? <FilterPanel filter={filter} setFilter={setFilter} counts={counts} /> : null}
      {panel === "smart" ? (
        <SmartPanel
          counts={counts}
          settings={settings}
          setSettings={setSettings}
          stack={stack}
          setStack={setStack}
          analyzing={running.analyze}
          aiJob={running.ai}
          aiOff={aiOff}
          conflicts={conflicts}
          onApply={applySuggestions}
          onCancelConflicts={() => setConflicts(null)}
          onShow={(ai) => {
            setFilter({ ...DEFAULT_FILTER, ai });
            setView("grid");
          }}
          onAiCheck={startAiCheck}
          items={items}
          issues={issueCounts}
        />
      ) : null}

      {/* Body */}
      <div className="relative min-h-0 flex-1">
        {view === "grid" ? (
          <div ref={gridRef} className="h-full overflow-y-auto px-3 py-3 md:px-4">
            {tiles.length === 0 ? (
              <div className="mx-auto max-w-sm py-16 text-center">
                <p className="font-bold">No photos match these filters</p>
                <p className="mt-1 text-sm text-neutral-600">Change or clear the filters to see more of the shoot.</p>
                <button type="button" className="btn-secondary mt-4" onClick={() => setFilter(DEFAULT_FILTER)}>
                  Clear filters
                </button>
              </div>
            ) : (
              <ul className="grid gap-x-3 gap-y-4" style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` }} role="listbox" aria-label="Photos" aria-multiselectable="true">
                {tiles.map((t) => (
                  <GridTile
                    key={t.item.photo.id}
                    tile={t}
                    info={cullMap[t.item.photo.id]}
                    selected={selected.includes(t.item.photo.id)}
                    current={t.item.photo.id === currentId}
                    onClick={onTileClick}
                    onOpen={openFocus}
                    onToggleStack={toggleStack}
                    refFn={(el) => {
                      tileEls.current[t.item.photo.id] = el;
                    }}
                  />
                ))}
              </ul>
            )}
          </div>
        ) : current ? (
          <FocusView
            item={current}
            frame={frameOf[current.photo.id] ?? 0}
            info={cullMap[current.photo.id]}
            hasPrev={currentIdx > 0 || (currentIdx < 0 && order.length > 0)}
            hasNext={currentIdx < order.length - 1}
            position={currentIdx >= 0 ? `${currentIdx + 1} / ${order.length}` : "Not in this filter"}
            onPrev={() => move(-1, 0)}
            onNext={() => move(1, 0)}
            showFaces={showFaces}
            setShowFaces={setShowFaces}
            autoAdvance={autoAdvance}
            setAutoAdvance={setAutoAdvance}
          />
        ) : (
          <div className="py-16 text-center text-sm text-neutral-600">No photos match these filters</div>
        )}
      </div>

      {/* Action bar */}
      <ActionBar
        item={current}
        count={view === "focus" ? 1 : Math.max(1, selCount)}
        onFlag={applyFlag}
        onRating={applyRating}
        onLabel={applyLabel}
        onSend={sendToEdit}
        sendLabel={sendLabel}
      />
    </div>
  );
}

// ---------------------------------------------------------------- grid tile

function GridTile({
  tile,
  info,
  selected,
  current,
  onClick,
  onOpen,
  onToggleStack,
  refFn,
}: {
  tile: Tile;
  info: CullInfo | undefined;
  selected: boolean;
  current: boolean;
  onClick: (e: React.MouseEvent, id: string) => void;
  onOpen: (id: string) => void;
  onToggleStack: (group: number) => void;
  refFn: (el: HTMLElement | null) => void;
}) {
  const { item, frame, stack } = tile;
  const s = item.state;
  const pick = s.flag === "PICK";
  const reject = s.flag === "REJECT";
  const issues: string[] = [];
  if (info?.blurry) issues.push("Blur");
  if (info?.faceSoft) issues.push("Soft face");
  if (info?.eyesClosed) issues.push("Eyes");
  if (info && (info.exposure.length || !info.recoverable)) issues.push("Exposure");
  return (
    <li ref={refFn} role="presentation" className={`min-w-0 ${pick ? "is-picked" : ""}`} style={{ contentVisibility: "auto", containIntrinsicSize: "auto 220px" }}>
      <div
        role="option"
        aria-selected={selected}
        tabIndex={-1}
        onClick={(e) => onClick(e, item.photo.id)}
        onDoubleClick={() => onOpen(item.photo.id)}
        className={`relative aspect-square cursor-pointer select-none bg-neutral-100 ${pick ? "pick-ring" : ""}`}
        title={item.photo.filename}
      >
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={item.photo.thumb}
          alt={item.photo.filename}
          loading="lazy"
          decoding="async"
          draggable={false}
          className={`pointer-events-none h-full w-full object-contain ${reject ? "opacity-35" : ""}`}
        />
        {/* Selection keeps its ink frame above the picture. */}
        {current || selected ? <span className={`pointer-events-none absolute inset-0 ring-inset ring-ink ${current ? "ring-[3px]" : "ring-2"}`} aria-hidden="true" /> : null}
        {info && info.tier !== "candidate" ? (
          <span className={`frame-tag pointer-events-none absolute right-1 top-1 ${info.tier === "top" ? "!bg-ink !text-white" : "!text-neutral-600"}`}>
            {info.tier === "top" ? "TOP" : "REJECT"}
          </span>
        ) : null}
        {s.inEdit ? <span className="frame-tag pointer-events-none absolute left-1 top-1">EDIT</span> : null}
        {issues.length ? (
          <span className="pointer-events-none absolute bottom-1 left-1 flex flex-wrap gap-1">
            {issues.map((x) => (
              <span key={x} className="frame-tag uppercase">
                {x}
              </span>
            ))}
          </span>
        ) : null}
        {stack ? (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onToggleStack(stack.group);
            }}
            className="absolute bottom-0 right-0 flex h-11 min-w-11 items-end justify-end p-1"
            aria-label={stack.expanded ? "Collapse similar shots" : `Show ${stack.size} similar shots`}
            title={stack.expanded ? "Collapse similar shots" : `${stack.size} similar shots`}
          >
            <span className={`frame-tag ${stack.expanded ? "" : "!bg-ink !text-white"}`}>
              {stack.expanded ? (stack.best ? "BEST" : "▾") : `▤ ${stack.size}`}
            </span>
          </button>
        ) : null}
      </div>
      <div className="mt-1.5 flex min-h-[16px] items-center gap-1.5">
        <span className={`frame-no ${pick ? "is-picked" : ""}`}>
          {frameNo(frame)}
          {pick ? " ♥" : reject ? " ✕" : ""}
        </span>
        <span className="ml-auto flex items-center gap-1.5">
          <Stars n={s.rating} />
          {s.label ? <span className={`inline-block h-2.5 w-2.5 rounded-full ${DOT[s.label]}`} aria-label={`${s.label} label`} /> : null}
        </span>
      </div>
    </li>
  );
}

// ---------------------------------------------------------------- focus view

function FocusView({
  item,
  frame,
  info,
  hasPrev,
  hasNext,
  position,
  onPrev,
  onNext,
  showFaces,
  setShowFaces,
  autoAdvance,
  setAutoAdvance,
}: {
  item: EditorItem;
  frame: number;
  info: CullInfo | undefined;
  hasPrev: boolean;
  hasNext: boolean;
  position: string;
  onPrev: () => void;
  onNext: () => void;
  showFaces: boolean;
  setShowFaces: (v: boolean) => void;
  autoAdvance: boolean;
  setAutoAdvance: (v: boolean) => void;
}) {
  const boxRef = useRef<HTMLDivElement | null>(null);
  const [box, setBox] = useState({ w: 0, h: 0 });
  const [natural, setNatural] = useState<{ w: number; h: number } | null>(null);
  const [hiLoaded, setHiLoaded] = useState(false);
  const swipe = useRef<{ x: number; y: number } | null>(null);
  const ai = aiOf(item.state);
  const s = item.state;
  const pick = s.flag === "PICK";

  useEffect(() => {
    setNatural(null);
    setHiLoaded(false);
  }, [item.photo.id]);

  useEffect(() => {
    const el = boxRef.current;
    if (!el) return;
    const measure = () => setBox({ w: el.clientWidth, h: el.clientHeight });
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Where the picture sits inside the box (object-contain), for the face boxes.
  let rect: { left: number; top: number; width: number; height: number } | null = null;
  if (natural && box.w && box.h) {
    const scale = Math.min(box.w / natural.w, box.h / natural.h);
    const width = natural.w * scale, height = natural.h * scale;
    rect = { left: (box.w - width) / 2, top: (box.h - height) / 2, width, height };
  }
  const reasons = reasonsFor(info);

  return (
    <div className="flex h-full flex-col md:flex-row">
      <div className="relative min-h-0 flex-1 bg-neutral-50">
        <div
          ref={boxRef}
          className="absolute inset-3 md:inset-6"
          onPointerDown={(e) => {
            swipe.current = { x: e.clientX, y: e.clientY };
          }}
          onPointerUp={(e) => {
            const st = swipe.current;
            swipe.current = null;
            if (!st) return;
            const dx = e.clientX - st.x, dy = e.clientY - st.y;
            if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy) * 1.5) {
              if (dx < 0) onNext();
              else onPrev();
            }
          }}
        >
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            key={`t-${item.photo.id}`}
            src={item.photo.thumb}
            alt=""
            aria-hidden="true"
            draggable={false}
            onLoad={(e) => {
              const im = e.currentTarget;
              if (!natural) setNatural({ w: im.naturalWidth, h: im.naturalHeight });
            }}
            className={`absolute inset-0 h-full w-full object-contain ${s.flag === "REJECT" ? "opacity-40" : ""}`}
          />
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            key={`h-${item.photo.id}`}
            src={loupeSrc(item.photo.thumb)}
            alt={item.photo.filename}
            draggable={false}
            onLoad={(e) => {
              const im = e.currentTarget;
              setNatural({ w: im.naturalWidth, h: im.naturalHeight });
              setHiLoaded(true);
            }}
            className={`absolute inset-0 h-full w-full object-contain transition-opacity duration-150 ${hiLoaded ? "" : "opacity-0"} ${s.flag === "REJECT" ? "!opacity-40" : ""}`}
          />
          {rect && pick ? (
            <span className="pick-ring pointer-events-none absolute" style={{ left: rect.left, top: rect.top, width: rect.width, height: rect.height }} aria-hidden="true" />
          ) : null}
          {rect && ai && showFaces
            ? ai.faces.map((f, i) => (
                <span
                  key={i}
                  className={`pointer-events-none absolute border-2 ring-1 ring-ink/50 ${f.eyesClosed ? "border-amber-400" : "border-white"}`}
                  style={{
                    left: rect!.left + f.x * rect!.width,
                    top: rect!.top + f.y * rect!.height,
                    width: f.w * rect!.width,
                    height: f.h * rect!.height,
                  }}
                  aria-hidden="true"
                >
                  {f.eyesClosed ? <span className="frame-tag absolute -top-5 left-0 whitespace-nowrap">EYES CLOSED</span> : null}
                </span>
              ))
            : null}
        </div>
        <button
          type="button"
          onClick={onPrev}
          disabled={!hasPrev}
          className="absolute left-1 top-1/2 flex h-11 w-11 -translate-y-1/2 items-center justify-center bg-white/90 text-ink disabled:opacity-0"
          aria-label="Previous photo"
          title="Previous (Left arrow)"
        >
          <svg width="18" height="18" viewBox="0 0 20 20" fill="none" aria-hidden="true">
            <path d="M12.5 4.5 7 10l5.5 5.5" stroke="currentColor" strokeWidth="1.8" />
          </svg>
        </button>
        <button
          type="button"
          onClick={onNext}
          disabled={!hasNext}
          className="absolute right-1 top-1/2 flex h-11 w-11 -translate-y-1/2 items-center justify-center bg-white/90 text-ink disabled:opacity-0"
          aria-label="Next photo"
          title="Next (Right arrow)"
        >
          <svg width="18" height="18" viewBox="0 0 20 20" fill="none" aria-hidden="true">
            <path d="M7.5 4.5 13 10l-5.5 5.5" stroke="currentColor" strokeWidth="1.8" />
          </svg>
        </button>
      </div>

      <aside className="max-h-44 shrink-0 overflow-y-auto border-t border-neutral-200 px-4 py-3 md:max-h-none md:w-80 md:border-l md:border-t-0 md:py-5">
        <div className="flex items-baseline gap-2">
          <span className={`frame-no text-[13px] ${pick ? "is-picked" : ""}`}>
            {frameNo(frame)}
            {pick ? " ♥" : s.flag === "REJECT" ? " ✕" : ""}
          </span>
          <span className="min-w-0 flex-1 truncate text-sm font-bold" title={item.photo.filename}>
            {item.photo.filename}
          </span>
          <span className="frame-meta shrink-0">{position}</span>
        </div>
        <div className="mt-2 flex flex-wrap items-center gap-2">
          {info ? (
            <span className={`frame-tag border ${info.tier === "top" ? "!bg-ink !text-white border-ink" : "border-neutral-300"}`}>{TIER_LABEL[info.tier].toUpperCase()}</span>
          ) : (
            <span className="frame-meta">Not analysed</span>
          )}
          {info ? <span className="frame-meta">Score {info.finalScore}</span> : null}
          {info && info.groupSize > 1 ? <span className="frame-meta">{info.groupBest ? `Best of ${info.groupSize}` : `1 of ${info.groupSize} similar`}</span> : null}
          <Stars n={s.rating} />
          {s.label ? <span className={`inline-block h-2.5 w-2.5 rounded-full ${DOT[s.label]}`} aria-label={`${s.label} label`} /> : null}
          {s.inEdit ? <span className="frame-tag border border-neutral-300">IN EDIT</span> : null}
        </div>
        {reasons.length ? (
          <ul className="mt-3 space-y-1 text-sm text-neutral-700">
            {reasons.map((r) => (
              <li key={r} className="flex gap-2">
                <span className="text-neutral-400" aria-hidden="true">
                  ·
                </span>
                {r}
              </li>
            ))}
          </ul>
        ) : null}
        {ai ? (
          <div className="mt-4 border-t border-neutral-200 pt-3 text-sm">
            <p className="sheet-label mb-1">Face check</p>
            <p className="text-neutral-700">
              {ai.faces.length ? `${plural(ai.faces.length, "face")}${ai.eyesClosed ? ", eyes closed" : ""}${ai.focusOnFace ? ", face in focus" : ", face not in focus"}` : "No faces found"}
            </p>
            {ai.subject || ai.scene ? <p className="mt-1 text-neutral-600">{[ai.subject, ai.scene].filter(Boolean).join(" · ")}</p> : null}
            {ai.reason ? <p className="mt-1 text-neutral-600">{ai.reason}</p> : null}
            {ai.faces.length ? (
              <label className="mt-2 flex min-h-[44px] items-center gap-3">
                <PxToggle checked={showFaces} onChange={setShowFaces} label="Show face boxes" />
                <span>Show face boxes</span>
              </label>
            ) : null}
          </div>
        ) : null}
        <label className="mt-2 flex min-h-[44px] items-center gap-3 text-sm">
          <PxToggle checked={autoAdvance} onChange={setAutoAdvance} label="Next photo after a flag" />
          <span>Next photo after a flag</span>
        </label>
      </aside>
    </div>
  );
}

// ---------------------------------------------------------------- action bar

function ActionBar({
  item,
  count,
  onFlag,
  onRating,
  onLabel,
  onSend,
  sendLabel,
}: {
  item: EditorItem | null;
  count: number;
  onFlag: (f: Flag) => void;
  onRating: (n: number) => void;
  onLabel: (l: ColorLabel) => void;
  onSend: () => void;
  sendLabel: string;
}) {
  const s = item?.state;
  const many = count > 1;
  const btn = "flex h-11 min-w-11 shrink-0 items-center justify-center gap-1.5 px-2 text-sm font-bold";
  return (
    <div className="shrink-0 border-t-[1.5px] border-ink bg-white px-2 py-1.5 md:px-4" style={{ paddingBottom: "max(0.375rem, env(safe-area-inset-bottom))" }}>
      <div className="flex flex-wrap items-center gap-x-1 gap-y-1 md:flex-nowrap md:gap-2">
        <div className="flex items-center gap-1" role="group" aria-label={many ? `Flag ${count} photos` : "Flag"}>
          <button type="button" onClick={() => onFlag("REJECT")} className={`${btn} border border-neutral-300 hover:border-ink ${!many && s?.flag === "REJECT" ? "border-ink bg-neutral-100" : ""}`} title="Reject (X)">
            ✕ <span>Reject</span>
          </button>
          <button type="button" onClick={() => onFlag("NONE")} className={`${btn} border border-neutral-300 hover:border-ink`} title="Unflag (U)">
            Unflag
          </button>
          <button type="button" onClick={() => onFlag("PICK")} className={`${btn} ${!many && s?.flag === "PICK" ? "bg-brand-500 text-white" : "border-[1.5px] border-brand-500 text-brand-600 hover:bg-brand-50"}`} title="Pick (P)">
            ♥ <span>Pick</span>
          </button>
        </div>
        <div className="mx-1 hidden h-6 w-px bg-neutral-200 md:block" aria-hidden="true" />
        <div className="flex items-center" role="group" aria-label="Stars">
          {[1, 2, 3, 4, 5].map((n) => {
            const on = !many && (s?.rating ?? 0) >= n;
            return (
              <button
                key={n}
                type="button"
                onClick={() => onRating(!many && s?.rating === n ? 0 : n)}
                className={`flex h-11 w-9 items-center justify-center text-lg leading-none ${on ? "text-ink" : "text-neutral-300 hover:text-neutral-500"}`}
                aria-label={`${n} star${n === 1 ? "" : "s"}`}
                title={`${n} star${n === 1 ? "" : "s"} (${n})`}
              >
                ★
              </button>
            );
          })}
        </div>
        <div className="flex items-center" role="group" aria-label="Colour label">
          {LABELS.map((l) => (
            <button
              key={l.id}
              type="button"
              onClick={() => onLabel(!many && s?.label === l.id ? "" : l.id)}
              className="flex h-11 w-9 items-center justify-center"
              aria-label={`${l.name} label`}
              title={`${l.name} label${l.key ? ` (${l.key})` : ""}`}
            >
              <span className={`block h-4 w-4 rounded-full ${l.dot} ${!many && s?.label === l.id ? "ring-2 ring-ink ring-offset-2" : ""}`} />
            </button>
          ))}
          <button type="button" onClick={() => onLabel("")} className="flex h-11 items-center px-2 text-xs text-neutral-600 hover:text-ink" title="Clear label (Backspace)">
            Clear
          </button>
        </div>
        <button type="button" onClick={onSend} className="btn-primary ml-auto h-11 shrink-0 max-md:w-full">
          {sendLabel}
        </button>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- filter panel

function FilterPanel({ filter, setFilter, counts }: { filter: CullFilter; setFilter: (f: CullFilter) => void; counts: ReturnType<typeof countItems> }) {
  const flagCount: Record<FlagFilter, number> = { all: counts.total, picks: counts.picks, rejects: counts.rejects, unflagged: counts.unflagged };
  return (
    <div className="max-h-[50vh] shrink-0 overflow-y-auto border-b border-neutral-200 bg-neutral-50 px-3 py-3 md:px-4">
      <div className="flex flex-wrap items-end gap-x-6 gap-y-3">
        <div>
          <p className="label">Flag</p>
          <div className="flex flex-wrap gap-1" role="group" aria-label="Flag filter">
            {FLAG_FILTERS.map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => setFilter({ ...filter, flag: f.id })}
                className={`h-11 border px-3 text-sm ${filter.flag === f.id ? "border-ink bg-ink text-white" : "border-neutral-300 bg-white hover:border-ink"}`}
                aria-pressed={filter.flag === f.id}
              >
                {f.label} <span className="font-mono text-xs opacity-80">{flagCount[f.id]}</span>
              </button>
            ))}
          </div>
        </div>
        <div>
          <label className="label" htmlFor="cull-stars">
            Stars
          </label>
          <select id="cull-stars" className="input h-11 w-36" value={filter.minStars} onChange={(e) => setFilter({ ...filter, minStars: Number(e.target.value) })}>
            <option value={0}>Any</option>
            {[1, 2, 3, 4, 5].map((n) => (
              <option key={n} value={n}>
                {"★".repeat(n)} {n < 5 ? "or more" : ""}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className="label" htmlFor="cull-label">
            Colour label
          </label>
          <select id="cull-label" className="input h-11 w-36" value={filter.label} onChange={(e) => setFilter({ ...filter, label: e.target.value as LabelFilter })}>
            <option value="any">Any</option>
            <option value="none">No label</option>
            {LABELS.map((l) => (
              <option key={l.id} value={l.id}>
                {l.name}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className="label" htmlFor="cull-ai">
            Smart cull
          </label>
          <select id="cull-ai" className="input h-11 w-48" value={filter.ai} onChange={(e) => setFilter({ ...filter, ai: e.target.value as AiFilter })}>
            {AI_FILTERS.map((f) => (
              <option key={f.id} value={f.id}>
                {f.label}
              </option>
            ))}
          </select>
        </div>
        {!isDefaultFilter(filter) ? (
          <button type="button" className="h-11 px-2 text-sm font-medium underline underline-offset-4" onClick={() => setFilter(DEFAULT_FILTER)}>
            Clear filters
          </button>
        ) : null}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- smart cull panel

function SmartPanel({
  counts,
  settings,
  setSettings,
  stack,
  setStack,
  analyzing,
  aiJob,
  aiOff,
  conflicts,
  onApply,
  onCancelConflicts,
  onShow,
  onAiCheck,
  items,
  issues,
}: {
  counts: ReturnType<typeof countItems>;
  settings: CullSettings;
  setSettings: (s: CullSettings) => void;
  stack: boolean;
  setStack: (v: boolean) => void;
  analyzing: Job | null;
  aiJob: Job | null;
  aiOff: boolean;
  conflicts: number | null;
  onApply: (overwrite: boolean) => void;
  onCancelConflicts: () => void;
  onShow: (f: AiFilter) => void;
  onAiCheck: (all: boolean) => void;
  items: EditorItem[];
  issues: { blur: number; eyes: number; exposure: number };
}) {
  const left = counts.total - counts.analysed;
  const aiDone = items.filter((it) => aiOf(it.state)).length;
  const aiLeft = items.filter((it) => !it.photo.local).length - aiDone;
  return (
    <div className="max-h-[60vh] shrink-0 overflow-y-auto border-b border-neutral-200 bg-neutral-50 px-3 py-4 md:px-4">
      <div className="grid gap-5 md:grid-cols-3">
        {/* 1. Analyse */}
        <section>
          <p className="sheet-label mb-2">1 · Analyse on this device</p>
          <p className="text-sm text-neutral-600">
            Checks sharpness, exposure and near-duplicates right here. Nothing is uploaded.
          </p>
          <p className="frame-meta mt-2">
            {counts.analysed} of {counts.total} analysed
          </p>
          {analyzing ? (
            <div className="mt-2">
              <div className="h-1.5 w-full bg-neutral-200" role="progressbar" aria-valuemin={0} aria-valuemax={analyzing.total} aria-valuenow={analyzing.done}>
                <div className="h-full bg-ink transition-all" style={{ width: `${(100 * analyzing.done) / Math.max(1, analyzing.total)}%` }} />
              </div>
              <div className="mt-2 flex items-center gap-3">
                <span className="frame-meta">
                  Analysing {analyzing.done} of {analyzing.total}
                </span>
                <button type="button" className="btn-secondary ml-auto h-11" onClick={() => setJob("analyze", { ...analyzing, stop: true })}>
                  Cancel
                </button>
              </div>
            </div>
          ) : (
            <div className="mt-3 flex flex-wrap gap-2">
              {left > 0 ? (
                <button type="button" className="btn-primary h-11" onClick={() => analyzePhotos(false)}>
                  Analyze {plural(left, "photo")}
                </button>
              ) : (
                <button type="button" className="btn-secondary h-11" onClick={() => analyzePhotos(true)}>
                  Analyze again
                </button>
              )}
            </div>
          )}
        </section>

        {/* 2. Tune */}
        <section>
          <p className="sheet-label mb-2">2 · Tune the suggestions</p>
          <label className="label" htmlFor="cull-sens">
            Sensitivity <span className="normal-case tracking-normal">· {settings.sensitivity}</span>
          </label>
          <input
            id="cull-sens"
            type="range"
            min={0}
            max={100}
            step={1}
            value={settings.sensitivity}
            onChange={(e) => setSettings({ ...settings, sensitivity: Number(e.target.value) })}
            className="h-11 w-full accent-ink"
          />
          <div className="-mt-1 flex justify-between text-xs text-neutral-500">
            <span>Gentle</span>
            <span>Strict</span>
          </div>
          <div className="mt-3 flex items-end gap-3">
            <div className="w-28">
              <label className="label" htmlFor="cull-top">
                Top picks
              </label>
              <input
                id="cull-top"
                type="number"
                min={0}
                max={9999}
                inputMode="numeric"
                className="input h-11"
                value={settings.topPicks}
                onChange={(e) => setSettings({ ...settings, topPicks: Math.max(0, Math.min(9999, Math.floor(Number(e.target.value) || 0))) })}
              />
            </div>
            <p className="pb-2 text-xs text-neutral-500">0 = the best of each group of similar shots</p>
          </div>
          <label className="mt-3 flex min-h-[44px] items-center gap-3 text-sm">
            <PxToggle checked={stack} onChange={setStack} label="Stack similar shots" />
            <span>Stack similar shots in the grid</span>
          </label>
        </section>

        {/* 3. Results */}
        <section>
          <p className="sheet-label mb-2">3 · Results</p>
          {counts.analysed ? (
            <>
              <div className="grid grid-cols-3 border border-neutral-200 bg-white">
                {(
                  [
                    { f: "top" as AiFilter, label: "Top picks", n: counts.top },
                    { f: "candidate" as AiFilter, label: "Candidates", n: counts.candidate },
                    { f: "reject" as AiFilter, label: "Rejects", n: counts.reject },
                  ]
                ).map((r, i) => (
                  <button key={r.f} type="button" onClick={() => onShow(r.f)} className={`min-h-[56px] px-2 py-2 text-left hover:bg-neutral-50 ${i ? "border-l border-neutral-200" : ""}`}>
                    <span className="block font-display text-[22px] leading-none">{r.n}</span>
                    <span className="frame-meta">{r.label}</span>
                  </button>
                ))}
              </div>
              {issues.blur + issues.eyes + issues.exposure > 0 ? (
                <div className="mt-2 flex flex-wrap gap-x-4 text-sm">
                  {(
                    [
                      { f: "blur" as AiFilter, label: "Blurry", n: issues.blur },
                      { f: "eyes" as AiFilter, label: "Closed eyes", n: issues.eyes },
                      { f: "exposure" as AiFilter, label: "Exposure problems", n: issues.exposure },
                    ]
                  )
                    .filter((r) => r.n > 0)
                    .map((r) => (
                      <button key={r.f} type="button" className="min-h-[44px] underline underline-offset-4" onClick={() => onShow(r.f)}>
                        {r.label} <span className="font-mono text-xs">{r.n}</span>
                      </button>
                    ))}
                </div>
              ) : null}
              {conflicts !== null ? (
                <div className="mt-3 border border-ink bg-white p-3 text-sm">
                  <p>
                    {plural(conflicts, "photo")} already {conflicts === 1 ? "has" : "have"} your own flag that the suggestions disagree with.
                  </p>
                  <div className="mt-2 flex flex-wrap gap-2">
                    <button type="button" className="btn-primary h-11" onClick={() => onApply(false)}>
                      Keep my flags
                    </button>
                    <button type="button" className="btn-secondary h-11" onClick={() => onApply(true)}>
                      Overwrite them
                    </button>
                    <button type="button" className="h-11 px-2 text-sm underline underline-offset-4" onClick={onCancelConflicts}>
                      Cancel
                    </button>
                  </div>
                </div>
              ) : (
                <button type="button" className="btn-primary mt-3 h-11 w-full" onClick={() => onApply(false)}>
                  Apply suggestions as flags
                </button>
              )}
              <p className="mt-1 text-xs text-neutral-500">Top picks become picks and rejects become rejects. Photos you flagged yourself stay as they are unless you say so.</p>
            </>
          ) : (
            <p className="text-sm text-neutral-600">Analyze the photos to see top picks, candidates and rejects.</p>
          )}

          <div className="mt-4 border-t border-neutral-200 pt-3">
            <p className="sheet-label mb-1">Faces and eyes (AI)</p>
            {aiOff ? (
              <p className="text-sm text-neutral-500">Face checks turn on once the AI key is added. Everything else works without it.</p>
            ) : aiJob ? (
              <div>
                <div className="h-1.5 w-full bg-neutral-200" role="progressbar" aria-valuemin={0} aria-valuemax={aiJob.total} aria-valuenow={aiJob.done}>
                  <div className="h-full bg-ink transition-all" style={{ width: `${(100 * aiJob.done) / Math.max(1, aiJob.total)}%` }} />
                </div>
                <div className="mt-2 flex items-center gap-3">
                  <span className="frame-meta">
                    Checking {aiJob.done} of {aiJob.total}
                  </span>
                  <button type="button" className="btn-secondary ml-auto h-11" onClick={() => setJob("ai", { ...aiJob, stop: true })}>
                    Cancel
                  </button>
                </div>
              </div>
            ) : (
              <>
                <p className="text-sm text-neutral-600">Finds faces, closed eyes and soft focus on faces, and adds them to the suggestions.</p>
                <p className="frame-meta mt-1">{aiDone} checked</p>
                <button type="button" className="btn-secondary mt-2 h-11" onClick={() => onAiCheck(aiLeft <= 0)}>
                  {aiLeft > 0 ? `Check faces and eyes (${aiLeft})` : "Check faces again"}
                </button>
              </>
            )}
          </div>
        </section>
      </div>
    </div>
  );
}

