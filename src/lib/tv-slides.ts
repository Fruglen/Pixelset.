// TV mode slideshow helpers (pure, shared by the TV screen and tests).

/** Seconds each photo stays on screen; Up/Down on the remote moves through these. */
export const SLIDE_SPEEDS = [3, 5, 8, 12] as const;
export const DEFAULT_SLIDE_SPEED = 5;

/** Step the slideshow speed: dir +1 = slower (longer), -1 = faster. Stays inside the list. */
export function stepSlideSpeed(current: number, dir: 1 | -1): number {
  const list: readonly number[] = SLIDE_SPEEDS;
  let i = list.indexOf(current);
  if (i < 0) i = list.indexOf(DEFAULT_SLIDE_SPEED);
  return list[Math.max(0, Math.min(list.length - 1, i + dir))];
}

/** Next or previous slide, wrapping around so the slideshow can run all evening. */
export function wrapSlide(index: number, delta: number, count: number): number {
  if (count <= 0) return 0;
  return (((index + delta) % count) + count) % count;
}

/** Slides to load ahead so the next photo is ready before it shows. */
export function slidesToPreload(index: number, count: number, ahead = 2): number[] {
  const out: number[] = [];
  for (let d = 1; d <= Math.min(ahead, count - 1); d++) out.push(wrapSlide(index, d, count));
  return out;
}
