"use client";

// Canvas drawing for the 3D scenes: proof prints with mono frame numbers and
// grease-pencil pick circles, in the Contact Sheet look.

import type * as THREE_NS from "three";
import type { Three } from "./stage";

export const INK = "#111111";
export const RED = "#d7261e";
export const MUTED = "#555555";
export const MONO = '"IBM Plex Mono", ui-monospace, Menlo, monospace';
export const SANS = '"Inter Tight", "Helvetica Neue", Arial, sans-serif';

const imageCache = new Map<string, Promise<HTMLImageElement>>();

export function loadImage(src: string): Promise<HTMLImageElement> {
  let p = imageCache.get(src);
  if (!p) {
    p = new Promise((resolve, reject) => {
      const img = new Image();
      img.decoding = "async";
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error(`Could not load ${src}`));
      img.src = src;
    });
    imageCache.set(src, p);
  }
  return p;
}

let fontsReady: Promise<unknown> | null = null;
export function loadFonts(): Promise<unknown> {
  if (!fontsReady) {
    fontsReady =
      typeof document !== "undefined" && document.fonts
        ? Promise.all([
            document.fonts.load(`500 24px ${MONO}`),
            document.fonts.load(`800 24px ${SANS}`),
          ]).catch(() => null)
        : Promise.resolve(null);
  }
  return fontsReady;
}

/** Draw `img` to cover the box, with an optional zoom and pan (Ken Burns). */
export function drawCover(
  ctx: CanvasRenderingContext2D,
  img: CanvasImageSource & { width: number; height: number },
  x: number,
  y: number,
  w: number,
  h: number,
  zoom = 1,
  panX = 0,
  panY = 0,
) {
  const s = Math.max(w / img.width, h / img.height) * zoom;
  const dw = img.width * s;
  const dh = img.height * s;
  const dx = x + (w - dw) / 2 + panX * (dw - w) * 0.5;
  const dy = y + (h - dh) / 2 + panY * (dh - h) * 0.5;
  ctx.save();
  ctx.beginPath();
  ctx.rect(x, y, w, h);
  ctx.clip();
  ctx.drawImage(img, dx, dy, dw, dh);
  ctx.restore();
}

/** A hand-drawn looking loop around a box, like a grease pencil on a proof. */
export function greasePencil(ctx: CanvasRenderingContext2D, cx: number, cy: number, rx: number, ry: number, width: number, seed = 1) {
  const rnd = (n: number) => {
    const x = Math.sin(seed * 999 + n * 77.7) * 43758.5453;
    return x - Math.floor(x);
  };
  ctx.save();
  ctx.strokeStyle = RED;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  for (let pass = 0; pass < 2; pass++) {
    ctx.globalAlpha = pass ? 0.55 : 0.92;
    ctx.lineWidth = width * (pass ? 0.6 : 1);
    ctx.beginPath();
    const start = -0.4 + rnd(pass) * 0.3;
    const sweep = Math.PI * 2 + 0.35;
    for (let i = 0; i <= 64; i++) {
      const a = start + (i / 64) * sweep;
      const wob = 1 + (rnd(i + pass * 100) - 0.5) * 0.035 + (i / 64) * 0.04;
      const x = cx + Math.cos(a) * rx * wob;
      const y = cy + Math.sin(a) * ry * wob;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();
  }
  ctx.restore();
}

export interface PrintOptions {
  frame: string;
  picked?: boolean;
  /** Text on the right of the print's lower margin. */
  note?: string;
  /** Card shape: width / height of the whole print. */
  aspect: number;
  /** Long side of the canvas in pixels. */
  size?: number;
  seed?: number;
}

/** Draw a proof print: white paper, the photo, and the frame number below. */
export function drawPrint(canvas: HTMLCanvasElement, img: HTMLImageElement | null, o: PrintOptions) {
  const long = o.size ?? 512;
  const W = o.aspect >= 1 ? long : Math.round(long * o.aspect);
  const H = o.aspect >= 1 ? Math.round(long / o.aspect) : long;
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, W, H);
  const m = Math.round(Math.min(W, H) * 0.055);
  const strip = Math.round(H * 0.1);
  const px = m;
  const py = m;
  const pw = W - m * 2;
  const ph = H - m - strip;
  if (img) drawCover(ctx, img, px, py, pw, ph);
  else {
    ctx.fillStyle = "#e9e9e9";
    ctx.fillRect(px, py, pw, ph);
  }
  // Hairline around the paper so white prints read on white.
  ctx.strokeStyle = "rgba(17,17,17,0.14)";
  ctx.lineWidth = 2;
  ctx.strokeRect(1, 1, W - 2, H - 2);

  const fs = Math.round(strip * 0.36);
  ctx.font = `500 ${fs}px ${MONO}`;
  ctx.textBaseline = "middle";
  const ty = H - strip / 2 - m * 0.1;
  ctx.fillStyle = o.picked ? RED : MUTED;
  ctx.fillText(o.picked ? `${o.frame} ♥` : o.frame, px, ty);
  if (o.note) {
    ctx.fillStyle = MUTED;
    ctx.textAlign = "right";
    ctx.fillText(o.note, W - m, ty);
    ctx.textAlign = "left";
  }
  if (o.picked) {
    greasePencil(ctx, px + pw / 2, py + ph / 2, pw * 0.53, ph * 0.53, Math.max(6, W * 0.016), o.seed ?? 1);
  }
}

export function canvasTexture(THREE: Three, canvas: HTMLCanvasElement, renderer: THREE_NS.WebGLRenderer) {
  const t = new THREE.CanvasTexture(canvas);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = Math.min(4, renderer.capabilities.getMaxAnisotropy());
  t.generateMipmaps = true;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  return t;
}

/** A soft round shadow to lay under floating prints. */
export function shadowTexture(THREE: Three) {
  const c = document.createElement("canvas");
  c.width = c.height = 128;
  const ctx = c.getContext("2d")!;
  const g = ctx.createRadialGradient(64, 64, 4, 64, 64, 64);
  g.addColorStop(0, "rgba(0,0,0,0.55)");
  g.addColorStop(0.5, "rgba(0,0,0,0.22)");
  g.addColorStop(1, "rgba(0,0,0,0)");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export const pad3 = (n: number) => String(n).padStart(3, "0");

/** Card shape for a photo: portrait prints are 4:5, landscape 5:4. */
export const printAspect = (w: number, h: number) => (w > h * 1.08 ? 1.25 : w < h * 0.92 ? 0.8 : 0.9);
