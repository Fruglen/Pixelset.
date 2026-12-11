// Mobile fix 2026-12-10: one small pool of image render slots shared by the
// preview and watermark routes. Unbounded parallel sharp jobs (a phone opening
// a gallery fires 20-40 tile requests at once) starved the 512 MB instance and
// made a share of the tiles fail to load; two slots keep the server responsive
// and let the tiles arrive one after another instead of not at all.

const MAX_CONCURRENT_RENDERS = 2;
let activeRenders = 0;
const renderWaiters: (() => void)[] = [];

/** Run an image job in one of the limited render slots. */
export async function withRenderSlot<T>(job: () => Promise<T>): Promise<T> {
  if (activeRenders >= MAX_CONCURRENT_RENDERS) {
    await new Promise<void>((resolve) => renderWaiters.push(resolve));
  }
  activeRenders++;
  try {
    return await job();
  } finally {
    activeRenders--;
    const next = renderWaiters.shift();
    if (next) next();
  }
}
