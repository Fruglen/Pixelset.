import type { FreeElement } from "./blocks";

// Website batch 2 (W10): the Flex canvas layers panel. Layers are listed top
// first (highest z). Reordering rewrites every element's z so the order is
// always strict and stays within the 0..99 range the renderer accepts.

export function layersTopFirst(elements: FreeElement[]): FreeElement[] {
  return elements
    .map((e, i) => ({ e, i }))
    .sort((a, b) => (b.e.z ?? 1) - (a.e.z ?? 1) || b.i - a.i)
    .map((x) => x.e);
}

export function applyLayerOrder(elements: FreeElement[], topFirstIds: string[]): FreeElement[] {
  const n = topFirstIds.length;
  const z = new Map(topFirstIds.map((id, i) => [id, Math.min(99, n - i)]));
  return elements.map((e) => (z.has(e.id) ? { ...e, z: z.get(e.id) } : e));
}

/** Move one layer up (towards the front) or down (towards the back). */
export function moveLayer(elements: FreeElement[], id: string, dir: "up" | "down" | "front" | "back"): FreeElement[] {
  const ids = layersTopFirst(elements).map((e) => e.id);
  const i = ids.indexOf(id);
  if (i < 0) return elements;
  ids.splice(i, 1);
  const to = dir === "front" ? 0 : dir === "back" ? ids.length : dir === "up" ? Math.max(0, i - 1) : Math.min(ids.length, i + 1);
  ids.splice(to, 0, id);
  return applyLayerOrder(elements, ids);
}

export function layerLabel(el: FreeElement): string {
  if (el.name) return el.name;
  if (el.kind === "form") return "Sign up form";
  const kind = el.kind === "shape" ? (el.shape === "line" ? "Line" : el.shape === "circle" ? "Circle" : "Rectangle") : el.kind[0].toUpperCase() + el.kind.slice(1);
  const txt = (el.text ?? "").replace(/\[[^\]]*\]/g, "").trim();
  if ((el.kind === "text" || el.kind === "button") && txt) return `${kind}: ${txt.slice(0, 28)}${txt.length > 28 ? "…" : ""}`;
  if (el.kind === "image" && el.alt) return `Image: ${el.alt.slice(0, 28)}`;
  return kind;
}

export function visibleElements(elements: FreeElement[]): FreeElement[] {
  return elements.filter((e) => !e.hidden);
}
