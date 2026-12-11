// Pixora Photo Editor: syncing an edit to other photos.
//
// "exact" copies the chosen groups of settings as they are.
// "adapt" copies them, then corrects exposure and white balance for each
// photo's own starting point, so a sequence shot as the light changed ends up
// looking the same instead of getting the same numbers. The correction is
// measured by rendering a small copy of the target photo (on device).

import type { RGBAImage } from "./types";
import type { ImageStats } from "./analysis";
import { copyGroups, neutralRecipe, sanitizeRecipe, type Recipe, type SyncGroup } from "./recipe";
import { measure, predictResult, solveToTarget, targetFromStats } from "./style";

export type SyncMode = "exact" | "adapt";

export function syncRecipe(
  source: Recipe,
  sourceStats: ImageStats | null,
  targetThumb: RGBAImage | null,
  groups: readonly SyncGroup[],
  mode: SyncMode,
  base?: Recipe | null,
): Recipe {
  const out = copyGroups(source, base ? sanitizeRecipe(base) : neutralRecipe(), groups);
  if (mode !== "adapt" || !sourceStats || !targetThumb) return out;
  const light = groups.includes("light");
  const color = groups.includes("color");
  if (!light && !color) return out;
  // Where the source edit took its photo, estimated from the source original + its recipe.
  const goal = predictResult(targetFromStats(sourceStats), sanitizeRecipe(source));
  // Re-solve only the groups being synced, starting from the copied settings.
  const solved = solveToTarget(targetThumb, goal, out, 4, 0.9);
  if (light) {
    out.exposure = solved.exposure;
    out.contrast = solved.contrast;
    out.whites = solved.whites;
    out.blacks = solved.blacks;
  }
  if (color) {
    out.temp = solved.temp;
    out.tint = solved.tint;
    out.saturation = solved.saturation;
  }
  return sanitizeRecipe(out);
}

/** How different two photos' starting points are (0 same .. 1 very different); for "similar photos" hints. */
export function lightDistance(a: RGBAImage, b: RGBAImage): number {
  const x = measure(a), y = measure(b);
  return Math.min(1, Math.abs(x.brightness - y.brightness) * 2 + Math.abs(x.warmth - y.warmth) * 2 + Math.abs(x.contrast - y.contrast) * 2);
}
