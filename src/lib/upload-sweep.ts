import { readdir, rm, stat } from "fs/promises";
import path from "path";
import { abortStaleMultiparts, b2Enabled } from "./storage";

// GLE-124 (M6): removes abandoned uploads. Runs from /api/cron/studio and,
// because that cron is optional, opportunistically when a new upload starts.
// The window leaves a dropped upload a generous time to resume.

export const STALE_UPLOAD_MS = 48 * 60 * 60 * 1000;
const SWEEP_EVERY_MS = 60 * 60 * 1000;

async function sweepLocalTemp(cutoffMs: number): Promise<number> {
  const root = path.join(process.cwd(), ".uploads-tmp");
  let names: string[];
  try {
    names = await readdir(root);
  } catch {
    return 0;
  }
  let removed = 0;
  for (const name of names) {
    if (!name.startsWith("chunks-") && !name.endsWith(".part")) continue;
    const p = path.join(root, name);
    try {
      if ((await stat(p)).mtimeMs < cutoffMs) {
        await rm(p, { recursive: true, force: true });
        removed++;
      }
    } catch {}
  }
  return removed;
}

export async function sweepAbandonedUploads(now = Date.now()): Promise<{ localRemoved: number; multipartsAborted: number }> {
  const cutoffMs = now - STALE_UPLOAD_MS;
  const localRemoved = await sweepLocalTemp(cutoffMs);
  const multipartsAborted = b2Enabled() ? await abortStaleMultiparts(new Date(cutoffMs)) : 0;
  return { localRemoved, multipartsAborted };
}

let lastSweep = 0;

/** Fire-and-forget, at most once an hour per server process. */
export function maybeSweepAbandonedUploads() {
  const now = Date.now();
  if (now - lastSweep < SWEEP_EVERY_MS) return;
  lastSweep = now;
  void sweepAbandonedUploads(now).catch((e) => {
    console.error(`[uploads] abandoned upload sweep failed: ${(e as Error)?.name ?? "Error"}`);
  });
}
