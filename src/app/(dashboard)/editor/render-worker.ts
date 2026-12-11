// Pixora Photo Editor: Web Worker that renders recipes off the main thread.
// Messages in:  {type:"render", seq, key, image?: RGBAImage, recipe, opts, masks}
//               {type:"drop", key}
// Messages out: {type:"done", seq, image} | {type:"error", seq, message}
// The original picture is sent once per key and kept here, so dragging a
// slider only sends the small recipe.

import { renderRecipe, fitLongEdge } from "@/lib/editor/pipeline";
import type { RGBAImage, FloatMap } from "@/lib/editor/types";
import type { Recipe } from "@/lib/editor/recipe";

type Msg =
  | { type: "render"; seq: number; key: string; image?: RGBAImage; recipe: Recipe; opts: { maxEdge?: number | null; fast?: boolean; ignoreCrop?: boolean; outEdge?: number | null }; masks: Record<string, FloatMap> }
  | { type: "drop"; key: string };

const originals = new Map<string, RGBAImage>();
let pending: Extract<Msg, { type: "render" }> | null = null;
let busy = false;

function keep(key: string, img: RGBAImage) {
  originals.delete(key);
  originals.set(key, img);
  // keep at most 3 originals in memory
  while (originals.size > 3) {
    const first = originals.keys().next().value as string;
    originals.delete(first);
  }
}

function run() {
  if (busy || !pending) return;
  const job = pending;
  pending = null;
  busy = true;
  try {
    const src = originals.get(job.key);
    if (!src) throw new Error("missing-original");
    let out = renderRecipe(src, job.recipe, { maxEdge: job.opts.maxEdge ?? null, fast: job.opts.fast, ignoreCrop: job.opts.ignoreCrop, aiMasks: job.masks });
    if (job.opts.outEdge) out = fitLongEdge(out, job.opts.outEdge);
    const data = out.data === src.data ? new Uint8ClampedArray(out.data) : out.data;
    (self as unknown as Worker).postMessage({ type: "done", seq: job.seq, image: { width: out.width, height: out.height, data } }, [data.buffer]);
  } catch (e) {
    (self as unknown as Worker).postMessage({ type: "error", seq: job.seq, message: e instanceof Error ? e.message : String(e) });
  } finally {
    busy = false;
    setTimeout(run, 0);
  }
}

self.onmessage = (ev: MessageEvent<Msg>) => {
  const m = ev.data;
  if (m.type === "drop") {
    originals.delete(m.key);
    return;
  }
  if (m.image) keep(m.key, m.image);
  if (pending) (self as unknown as Worker).postMessage({ type: "error", seq: pending.seq, message: "superseded" });
  pending = m;
  run();
};
