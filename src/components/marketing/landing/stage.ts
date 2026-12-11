"use client";

// Shared plumbing for the landing page's WebGL scenes, following the FutureMK
// pattern: three.js is loaded only when a scene comes near the screen, the
// render loop pauses off screen and in background tabs, pixel ratio is capped,
// and anyone with reduced motion or no WebGL gets the static version instead.

import { useEffect, useRef, useState, type RefObject } from "react";
import type * as THREE_NS from "three";

export type Three = typeof import("three");

export interface StageContext {
  THREE: Three;
  renderer: THREE_NS.WebGLRenderer;
  canvas: HTMLCanvasElement;
  host: HTMLElement;
  width: number;
  height: number;
  /** Narrow screen or coarse pointer: scenes draw less. */
  lite: boolean;
}

export interface StageScene {
  /** Draw one frame. `dt` and `t` are in seconds. */
  frame(dt: number, t: number): void;
  resize?(width: number, height: number): void;
  dispose?(): void;
}

export type StageMode = "pending" | "live" | "static";

export function wants3D(): boolean {
  if (typeof window === "undefined") return false;
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return false;
  try {
    const c = document.createElement("canvas");
    return !!(c.getContext("webgl2") || c.getContext("webgl"));
  } catch {
    return false;
  }
}

/**
 * Mounts a WebGL scene inside `hostRef` when it nears the viewport.
 * Returns the mode ("pending" before the first frame, "live" once drawn,
 * "static" when the page should show the no-3D version) and the scene.
 */
export function useStage<S extends StageScene>(
  hostRef: RefObject<HTMLElement | null>,
  setup: (ctx: StageContext) => S | Promise<S>,
): { mode: StageMode; scene: RefObject<S | null> } {
  const [mode, setMode] = useState<StageMode>("pending");
  const sceneRef = useRef<S | null>(null);
  const setupRef = useRef(setup);
  setupRef.current = setup;

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    if (!wants3D()) {
      setMode("static");
      return;
    }

    let disposed = false;
    let started = false;
    let visible = false;
    let raf = 0;
    let renderer: THREE_NS.WebGLRenderer | null = null;
    let scene: S | null = null;
    let ro: ResizeObserver | null = null;
    let last = 0;
    let clock = 0;
    let drewFirst = false;

    const loop = (now: number) => {
      raf = 0;
      if (disposed || !scene) return;
      const dt = last ? Math.min((now - last) / 1000, 1 / 20) : 1 / 60;
      last = now;
      clock += dt;
      try {
        scene.frame(dt, clock);
      } catch (err) {
        console.error(err);
        teardown();
        setMode("static");
        return;
      }
      if (!drewFirst) {
        drewFirst = true;
        setMode("live");
      }
      if (visible && !document.hidden) raf = requestAnimationFrame(loop);
    };

    const play = () => {
      if (!raf && scene && visible && !document.hidden) {
        last = 0;
        raf = requestAnimationFrame(loop);
      }
    };

    const teardown = () => {
      if (raf) cancelAnimationFrame(raf);
      raf = 0;
      ro?.disconnect();
      try {
        scene?.dispose?.();
      } catch {
        /* ignore */
      }
      if (renderer) {
        renderer.dispose();
        renderer.forceContextLoss();
        renderer.domElement.remove();
      }
      renderer = null;
      scene = null;
      sceneRef.current = null;
    };

    const start = async () => {
      started = true;
      try {
        const THREE = await import("three");
        if (disposed) return;
        const lite = window.matchMedia("(max-width: 760px), (pointer: coarse)").matches;
        const r = new THREE.WebGLRenderer({ antialias: window.devicePixelRatio < 2, alpha: true, powerPreference: "high-performance" });
        renderer = r;
        r.setPixelRatio(Math.min(window.devicePixelRatio || 1, lite ? 1.5 : 1.75));
        r.outputColorSpace = THREE.SRGBColorSpace;
        const canvas = r.domElement;
        canvas.setAttribute("aria-hidden", "true");
        canvas.style.cssText = "position:absolute;inset:0;width:100%;height:100%;display:block;outline:none;";
        host.prepend(canvas);
        const { width, height } = host.getBoundingClientRect();
        r.setSize(Math.max(1, width), Math.max(1, height), false);
        const s = await setupRef.current({ THREE, renderer: r, canvas, host, width, height, lite });
        if (disposed) {
          s.dispose?.();
          return;
        }
        scene = s;
        sceneRef.current = s;
        ro = new ResizeObserver(() => {
          if (!renderer || !scene) return;
          const b = host.getBoundingClientRect();
          renderer.setSize(Math.max(1, b.width), Math.max(1, b.height), false);
          scene.resize?.(b.width, b.height);
          if (!raf) scene.frame(0, clock);
        });
        ro.observe(host);
        // Draw once even if the user scrolled past before it loaded.
        scene.frame(0, 0);
        if (!drewFirst) {
          drewFirst = true;
          setMode("live");
        }
        play();
      } catch (err) {
        console.error(err);
        teardown();
        if (!disposed) setMode("static");
      }
    };

    const near = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting) && !started) start();
      },
      { rootMargin: "400px 0px" },
    );
    const onScreen = new IntersectionObserver((entries) => {
      visible = entries.some((e) => e.isIntersecting);
      if (visible) play();
    });
    near.observe(host);
    onScreen.observe(host);
    const onVis = () => play();
    document.addEventListener("visibilitychange", onVis);

    return () => {
      disposed = true;
      near.disconnect();
      onScreen.disconnect();
      document.removeEventListener("visibilitychange", onVis);
      teardown();
    };
  }, [hostRef]);

  return { mode, scene: sceneRef };
}

/** Pointer drag with taps, built so vertical page scrolling still works on phones. */
export function bindDrag(
  el: HTMLElement,
  h: {
    drag?: (dx: number, dy: number, e: PointerEvent) => void;
    release?: (vx: number) => void;
    tap?: (x: number, y: number) => void;
    hover?: (x: number, y: number) => void;
    leave?: () => void;
  },
): () => void {
  let down = false;
  let moved = 0;
  let sx = 0;
  let sy = 0;
  let lx = 0;
  let ly = 0;
  let lt = 0;
  let vx = 0;
  let id = -1;
  const local = (e: PointerEvent) => {
    const b = el.getBoundingClientRect();
    return [(e.clientX - b.left) / b.width, (e.clientY - b.top) / b.height] as const;
  };
  const onDown = (e: PointerEvent) => {
    if (e.button !== 0) return;
    down = true;
    moved = 0;
    id = e.pointerId;
    sx = lx = e.clientX;
    sy = ly = e.clientY;
    lt = performance.now();
    vx = 0;
  };
  const onMove = (e: PointerEvent) => {
    if (!down || e.pointerId !== id) {
      if (e.pointerType === "mouse" && h.hover) {
        const [x, y] = local(e);
        h.hover(x, y);
      }
      return;
    }
    const dx = e.clientX - lx;
    const dy = e.clientY - ly;
    moved = Math.max(moved, Math.hypot(e.clientX - sx, e.clientY - sy));
    const now = performance.now();
    vx = dx / Math.max(1, now - lt);
    lx = e.clientX;
    ly = e.clientY;
    lt = now;
    if (moved > 6) {
      if (!el.hasPointerCapture(id)) {
        try {
          el.setPointerCapture(id);
        } catch {
          /* ignore */
        }
      }
      h.drag?.(dx, e.pointerType === "mouse" ? dy : 0, e);
    }
  };
  const onUp = (e: PointerEvent) => {
    if (!down || e.pointerId !== id) return;
    down = false;
    if (moved <= 6) {
      const [x, y] = local(e);
      h.tap?.(x, y);
    } else {
      h.release?.(vx);
    }
  };
  const onCancel = () => {
    down = false;
  };
  const onLeave = () => h.leave?.();
  el.addEventListener("pointerdown", onDown);
  el.addEventListener("pointermove", onMove);
  el.addEventListener("pointerup", onUp);
  el.addEventListener("pointercancel", onCancel);
  el.addEventListener("pointerleave", onLeave);
  return () => {
    el.removeEventListener("pointerdown", onDown);
    el.removeEventListener("pointermove", onMove);
    el.removeEventListener("pointerup", onUp);
    el.removeEventListener("pointercancel", onCancel);
    el.removeEventListener("pointerleave", onLeave);
  };
}

export const damp = (a: number, b: number, lambda: number, dt: number) => a + (b - a) * (1 - Math.exp(-lambda * dt));
export const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
export const easeOutBack = (x: number) => {
  const c1 = 1.4;
  const c3 = c1 + 1;
  return 1 + c3 * Math.pow(x - 1, 3) + c1 * Math.pow(x - 1, 2);
};
