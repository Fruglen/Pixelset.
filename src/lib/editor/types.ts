// Pixora Photo Editor: shared types for the pure image modules.
//
// Every module under src/lib/editor/ is pure TypeScript with no DOM, no
// Node-only APIs and no dependencies, so the same code runs in the browser
// (editor canvas, Web Worker, local export), on the server (sharp raw
// buffers) and in unit tests.

/** 8-bit RGBA pixels, row-major, 4 bytes per pixel (alpha is kept as is). */
export interface RGBAImage {
  width: number;
  height: number;
  data: Uint8ClampedArray;
}

/** A single-channel 0..1 map the size of an image (masks, weights). */
export interface FloatMap {
  width: number;
  height: number;
  data: Float32Array;
}

export function makeImage(width: number, height: number): RGBAImage {
  return { width, height, data: new Uint8ClampedArray(width * height * 4) };
}

export const clamp = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v);
