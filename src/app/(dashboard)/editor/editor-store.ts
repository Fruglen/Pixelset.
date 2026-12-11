"use client";

// Pixora Photo Editor: the client store shared by every editor view.
// A tiny external store (no extra package) read with useEditorStore(selector).
// Views change it only through the actions below; workspace.tsx saves dirty
// state to /api/editor/state in the background.

import { useSyncExternalStore } from "react";
import type { Recipe } from "@/lib/editor/recipe";

export type Flag = "NONE" | "PICK" | "REJECT";
export type ColorLabel = "" | "red" | "yellow" | "green" | "blue" | "purple";
export type Mode = "cull" | "edit" | "deliver";

export interface EditorPhotoInfo {
  id: string; // Photo id, or "local:<n>" for a file opened from the device
  filename: string;
  /** Full size image URL the browser can fetch same-origin (bytes route or blob: URL). */
  src: string;
  /** Small thumbnail URL for grids. */
  thumb: string;
  width: number | null;
  height: number | null;
  capturedAt: string | null;
  setId: string | null;
  local?: boolean;
  /** The local File, for photos opened from the device. */
  file?: File;
}

export interface EditorState {
  photoId: string;
  flag: Flag;
  rating: number;
  label: ColorLabel;
  inEdit: boolean;
  recipe: Recipe | null;
  analysis: Record<string, unknown> | null;
  styleId: string | null;
  reference: boolean;
  editedAt: string | null;
}

export interface EditorItem {
  photo: EditorPhotoInfo;
  state: EditorState;
}

export interface Project {
  id: string;
  name: string;
  photoCount: number;
  sets: { id: string; name: string }[];
}

export interface StoreShape {
  projectId: string | null;
  mode: Mode;
  items: EditorItem[];
  /** Photo id shown in the loupe / edit view. */
  currentId: string | null;
  /** Multi-selection (photo ids). Always includes currentId when non-empty. */
  selected: string[];
  /** Photo ids whose state changed and is not saved yet. */
  dirty: string[];
  saving: boolean;
  toast: string | null;
  /** All projects (collections) of the user, for pickers. */
  projects: Project[];
}

export function blankState(photoId: string): EditorState {
  return { photoId, flag: "NONE", rating: 0, label: "", inEdit: false, recipe: null, analysis: null, styleId: null, reference: false, editedAt: null };
}

let state: StoreShape = { projectId: null, mode: "cull", items: [], currentId: null, selected: [], dirty: [], saving: false, toast: null, projects: [] };
const listeners = new Set<() => void>();

export function getStore(): StoreShape {
  return state;
}

export function setStore(patch: Partial<StoreShape> | ((s: StoreShape) => Partial<StoreShape>)) {
  const p = typeof patch === "function" ? patch(state) : patch;
  state = { ...state, ...p };
  listeners.forEach((l) => l());
}

export function subscribe(l: () => void) {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
}

export function useEditorStore<T>(selector: (s: StoreShape) => T): T {
  return useSyncExternalStore(subscribe, () => selector(state), () => selector(state));
}

// ---------------------------------------------------------------- actions

export function loadItems(projectId: string | null, items: EditorItem[]) {
  setStore({ projectId, items, currentId: items[0]?.photo.id ?? null, selected: items[0] ? [items[0].photo.id] : [], dirty: [] });
}

export function addLocalItems(items: EditorItem[]) {
  setStore((s) => ({ items: [...s.items, ...items], currentId: items[0]?.photo.id ?? s.currentId, selected: items[0] ? [items[0].photo.id] : s.selected }));
}

export function setMode(mode: Mode) {
  setStore({ mode });
}

export function setCurrent(id: string, opts: { extend?: boolean; toggle?: boolean } = {}) {
  setStore((s) => {
    if (opts.toggle) {
      const has = s.selected.includes(id);
      const selected = has ? s.selected.filter((x) => x !== id) : [...s.selected, id];
      return { currentId: id, selected: selected.length ? selected : [id] };
    }
    if (opts.extend && s.currentId) {
      const ids = s.items.map((i) => i.photo.id);
      const a = ids.indexOf(s.currentId), b = ids.indexOf(id);
      const [lo, hi] = a < b ? [a, b] : [b, a];
      return { currentId: id, selected: ids.slice(lo, hi + 1) };
    }
    return { currentId: id, selected: [id] };
  });
}

export function setSelected(ids: string[]) {
  setStore((s) => ({ selected: ids, currentId: ids.includes(s.currentId ?? "") ? s.currentId : ids[0] ?? s.currentId }));
}

/** Change state for some photos; marks them dirty for the background save. */
export function updateStates(ids: string[], patch: Partial<EditorState> | ((st: EditorState) => Partial<EditorState>)) {
  const set = new Set(ids);
  setStore((s) => ({
    items: s.items.map((it) => (set.has(it.photo.id) ? { ...it, state: { ...it.state, ...(typeof patch === "function" ? patch(it.state) : patch) } } : it)),
    dirty: Array.from(new Set([...s.dirty, ...ids.filter((x) => !x.startsWith("local:"))])),
  }));
}

export function setRecipe(id: string, recipe: Recipe | null) {
  updateStates([id], { recipe, editedAt: new Date().toISOString() });
}

export function currentItem(s: StoreShape = state): EditorItem | null {
  return s.items.find((i) => i.photo.id === s.currentId) ?? null;
}

export function selectedItems(s: StoreShape = state): EditorItem[] {
  const set = new Set(s.selected);
  return s.items.filter((i) => set.has(i.photo.id));
}

export function toast(msg: string) {
  setStore({ toast: msg });
  setTimeout(() => {
    if (state.toast === msg) setStore({ toast: null });
  }, 3500);
}

/** Save dirty states to the server. Called by the workspace on a timer and before leaving. */
export async function flushDirty(): Promise<boolean> {
  const s = state;
  if (!s.projectId || !s.dirty.length || s.saving) return true;
  const ids = s.dirty.slice(0, 500);
  const byId = new Map(s.items.map((i) => [i.photo.id, i.state] as const));
  const updates = ids.map((id) => byId.get(id)).filter(Boolean);
  setStore({ saving: true });
  try {
    const res = await fetch("/api/editor/state", {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ collectionId: s.projectId, updates }),
    });
    if (!res.ok) throw new Error(String(res.status));
    setStore((cur) => ({ dirty: cur.dirty.filter((d) => !ids.includes(d)), saving: false }));
    return true;
  } catch {
    setStore({ saving: false });
    return false;
  }
}
