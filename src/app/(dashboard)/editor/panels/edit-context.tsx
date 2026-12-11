"use client";

// Pixora Photo Editor, Edit view: the context every panel and overlay reads.
// edit-view.tsx owns the state; panels change the recipe only through apply()
// (which records undo history and calls setRecipe in the store).

import { createContext, useContext } from "react";
import type { Recipe, BrushStroke } from "@/lib/editor/recipe";
import type { RGBAImage } from "@/lib/editor/types";
import type { EditorItem, EditorState } from "../editor-store";
import type { AspectId } from "../edit-logic";

export type TabId = "adjust" | "crop" | "masks" | "retouch" | "styles" | "presets" | "sync";

export const TABS: { id: TabId; label: string }[] = [
  { id: "adjust", label: "Adjust" },
  { id: "crop", label: "Crop" },
  { id: "masks", label: "Masks" },
  { id: "retouch", label: "Retouch" },
  { id: "styles", label: "Styles" },
  { id: "presets", label: "Presets" },
  { id: "sync", label: "Sync" },
];

export type RetouchMode = "heal" | "remove" | "erase" | "generate";

export interface ToolState {
  tab: TabId;
  aspect: AspectId;
  maskId: string | null;
  /** Brush for masks: size is a fraction of the photo width. */
  brush: { size: number; feather: number; flow: number; erase: boolean };
  /** Paint with the brush on a non-brush mask (refine / subtract). */
  refine: boolean;
  showMaskOverlay: boolean;
  retouchMode: RetouchMode;
  /** Heal / remove / AI brush size, fraction of the photo width. */
  healSize: number;
  /** Area painted for AI erase / generate (0..1 of the original photo). */
  aiStrokes: BrushStroke[];
  showGrid: boolean;
}

export const DEFAULT_TOOL: ToolState = {
  tab: "adjust",
  aspect: "original",
  maskId: null,
  brush: { size: 0.04, feather: 60, flow: 100, erase: false },
  refine: false,
  showMaskOverlay: true,
  retouchMode: "heal",
  healSize: 0.02,
  aiStrokes: [],
  showGrid: true,
};

/** Luminance and channel histograms (64 bins each, normalised to their peak) of the shown picture. */
export interface Histograms {
  l: number[];
  r: number[];
  g: number[];
  b: number[];
}

export interface EditCtxValue {
  item: EditorItem;
  /** The current recipe (neutral when the photo has none). */
  recipe: Recipe;
  /** Change the recipe. `key` folds repeated changes (a slider drag) into one undo step. */
  apply: (next: Recipe, key?: string | null) => void;
  /** Change another photo's recipe (batch work), with its own undo step. Extra state (styleId) is saved with it. */
  applyTo: (photoId: string, next: Recipe, extra?: Partial<EditorState>) => void;
  /** Tell the canvas a drag is going on (fast preview) or ended (full preview). */
  setDragging: (on: boolean) => void;
  tool: ToolState;
  setTool: (patch: Partial<ToolState>) => void;
  /** A small copy of the photo the recipe starts from (long edge 1024), for heal sources, sky and straighten. */
  getSmall: () => Promise<RGBAImage>;
  /** Size of that small copy once loaded (its shape is the photo's shape). */
  small: RGBAImage | null;
  hist: Histograms | null;
  /** Plain message for the panel (errors, AI not connected). */
  notice: (msg: string) => void;
}

export const EditCtx = createContext<EditCtxValue | null>(null);

export function useEdit(): EditCtxValue {
  const v = useContext(EditCtx);
  if (!v) throw new Error("useEdit outside the Edit view");
  return v;
}
