"use client";

import Link from "next/link";
import { useCallback, useRef, useState } from "react";
import type * as THREE_NS from "three";
import { HERO_PHOTOS } from "./photos";
import { canvasTexture, drawPrint, loadFonts, loadImage, pad3, printAspect, shadowTexture } from "./prints";
import { bindDrag, clamp, damp, useStage, type StageContext } from "./stage";
import { Arrow } from "../ui";

/**
 * Hero: a corridor of floating proof prints. Scrolling walks you down it,
 * the pointer looks around, and tapping a print marks it as a pick with a
 * red grease-pencil circle.
 */
export function Hero3D() {
  const hostRef = useRef<HTMLDivElement>(null);
  const [picks, setPicks] = useState(0);

  const setup = useCallback(async (ctx: StageContext) => {
    const { THREE, renderer, host } = ctx;
    let width = ctx.width;
    let height = ctx.height;
    const scene = new THREE.Scene();
    scene.fog = new THREE.Fog(0xffffff, 5, 21);
    const camera = new THREE.PerspectiveCamera(42, width / height, 0.1, 60);
    const world = new THREE.Group();
    scene.add(world);
    await loadFonts();

    const shadowTex = shadowTexture(THREE);
    const shadowMat = new THREE.MeshBasicMaterial({ map: shadowTex, transparent: true, depthWrite: false, opacity: 0.45 });
    const SPACING = 3.1;
    const N = HERO_PHOTOS.length;
    const L = Math.ceil(N / 2) * SPACING;
    const hash = (n: number) => {
      const x = Math.sin(n * 127.1 + 311.7) * 43758.5453;
      return x - Math.floor(x);
    };

    type Card = {
      mesh: THREE_NS.Mesh<THREE_NS.PlaneGeometry, THREE_NS.MeshBasicMaterial>;
      canvas: HTMLCanvasElement;
      tex: THREE_NS.CanvasTexture;
      img: HTMLImageElement | null;
      side: number;
      z0: number;
      y0: number;
      seed: number;
      aspect: number;
      picked: boolean;
      hover: number;
      pop: number;
      frame: string;
    };
    const cards: Card[] = [];
    const geos: THREE_NS.PlaneGeometry[] = [];
    const shadowGeo = new THREE.PlaneGeometry(1, 1);

    HERO_PHOTOS.forEach((ph, i) => {
      const aspect = printAspect(ph.w, ph.h);
      const h = aspect >= 1 ? 1.75 : 2.15;
      const w = h * aspect;
      const geo = new THREE.PlaneGeometry(w, h);
      geos.push(geo);
      const canvas = document.createElement("canvas");
      const frame = pad3(i * 7 + 11);
      drawPrint(canvas, null, { frame, aspect, note: "PIXORA" });
      const tex = canvasTexture(THREE, canvas, renderer);
      const mat = new THREE.MeshBasicMaterial({ map: tex, side: THREE.DoubleSide });
      const mesh = new THREE.Mesh(geo, mat);
      const shadow = new THREE.Mesh(shadowGeo, shadowMat);
      shadow.scale.set(w * 1.35, h * 1.25, 1);
      shadow.position.set(0.12, -0.16, -0.08);
      mesh.add(shadow);
      mesh.userData.index = i;
      world.add(mesh);
      const side = i % 2 ? 1 : -1;
      const card: Card = {
        mesh,
        canvas,
        tex,
        img: null,
        side,
        z0: -Math.floor(i / 2) * SPACING - (side > 0 ? SPACING / 2 : 0),
        y0: (hash(i) - 0.5) * 1.6,
        seed: i + 1,
        aspect,
        picked: i === 2 || i === 7,
        hover: 0,
        pop: 0,
        frame,
      };
      cards.push(card);
      loadImage(ph.src)
        .then((img) => {
          card.img = img;
          redraw(card);
        })
        .catch(() => undefined);
    });

    function redraw(c: Card) {
      drawPrint(c.canvas, c.img, { frame: c.frame, aspect: c.aspect, note: "PIXORA", picked: c.picked, seed: c.seed, size: ctx.lite ? 384 : 512 });
      c.tex.needsUpdate = true;
    }
    setPicks(cards.filter((c) => c.picked).length);

    // Pointer, scroll and drag state.
    const look = { x: 0, y: 0, tx: 0, ty: 0 };
    let dragYaw = 0;
    let dragYawT = 0;
    let hovered: Card | null = null;
    const ray = new THREE.Raycaster();
    const ndc = new THREE.Vector2();
    const hit = (x: number, y: number) => {
      ndc.set(x * 2 - 1, -(y * 2 - 1));
      ray.setFromCamera(ndc, camera);
      const hits = ray.intersectObjects(
        cards.map((c) => c.mesh),
        false,
      );
      return hits.length ? cards[hits[0].object.userData.index as number] : null;
    };
    const unbind = bindDrag(host, {
      drag: (dx) => {
        dragYawT = clamp(dragYawT + dx * 0.004, -0.6, 0.6);
      },
      tap: (x, y) => {
        const c = hit(x, y);
        if (!c) return;
        c.picked = !c.picked;
        c.pop = 1;
        redraw(c);
        setPicks(cards.filter((k) => k.picked).length);
      },
      hover: (x, y) => {
        look.tx = x * 2 - 1;
        look.ty = y * 2 - 1;
        hovered = hit(x, y);
        host.style.cursor = hovered ? "pointer" : "";
      },
      leave: () => {
        look.tx = 0;
        look.ty = 0;
        hovered = null;
      },
    });

    let wallX = 2.6;
    const layout = (w: number, h: number) => {
      width = w;
      height = h;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      wallX = clamp(camera.aspect * 1.7 + 0.75, 1.55, 3.9);
      // Phones: keep the far prints out from behind the headline.
      if (scene.fog instanceof THREE.Fog) {
        scene.fog.near = camera.aspect < 0.8 ? 3 : 5;
        scene.fog.far = camera.aspect < 0.8 ? 13 : 21;
      }
    };
    layout(width, height);

    let drive = 0;
    return {
      resize: layout,
      frame(dt: number, t: number) {
        const b = host.getBoundingClientRect();
        const progress = clamp(-b.top / Math.max(1, b.height), 0, 1.2);
        drive += dt * 0.32;
        const camZ = 6 - progress * 10 - drive;
        look.x = damp(look.x, look.tx, 3, dt);
        look.y = damp(look.y, look.ty, 3, dt);
        dragYaw = damp(dragYaw, dragYawT, 4, dt);
        dragYawT = damp(dragYawT, 0, 0.6, dt);
        camera.position.set(look.x * 0.35, -look.y * 0.2, camZ);
        camera.rotation.set(-look.y * 0.06, -look.x * 0.14 + dragYaw, 0);
        for (const c of cards) {
          const z = camZ + 2 - ((((camZ + 2 - c.z0) % L) + L) % L);
          c.hover = damp(c.hover, c === hovered ? 1 : 0, 10, dt);
          c.pop = damp(c.pop, 0, 4, dt);
          const bob = Math.sin(t * 0.7 + c.seed * 1.7) * 0.07;
          c.mesh.position.set(c.side * (wallX - c.hover * 0.25), c.y0 + bob + c.pop * 0.25, z);
          c.mesh.rotation.set(Math.sin(t * 0.5 + c.seed) * 0.03, -c.side * (0.95 - c.hover * 0.25), (hash(c.seed * 3) - 0.5) * 0.09 + c.pop * 0.08 * c.side);
          const s = 1 + c.hover * 0.05 + c.pop * 0.08;
          c.mesh.scale.set(s, s, 1);
        }
        renderer.render(scene, camera);
      },
      dispose() {
        unbind();
        for (const c of cards) {
          c.tex.dispose();
          c.mesh.material.dispose();
        }
        geos.forEach((g) => g.dispose());
        shadowGeo.dispose();
        shadowMat.dispose();
        shadowTex.dispose();
      },
    };
  }, []);

  const { mode } = useStage(hostRef, setup);

  return (
    <section aria-labelledby="hero-title" className="relative -mt-[68px] overflow-hidden bg-white">
      <div className="mk-mesh opacity-60" aria-hidden="true" />
      <div
        ref={hostRef}
        className={`relative w-full select-none ${mode === "static" ? "min-h-[640px] py-28" : "h-[100svh] min-h-[640px] max-h-[1000px]"}`}
        style={{ touchAction: "pan-y" }}
      >
        <div className={`pointer-events-none flex flex-col items-center justify-center px-5 pt-[68px] text-center ${mode === "static" ? "relative" : "absolute inset-0"}`}>
          <div className="relative max-w-[1120px]" data-hero-fade>
            <div aria-hidden="true" className="absolute -inset-x-10 -inset-y-16 -z-10 bg-[radial-gradient(closest-side,rgba(255,255,255,.98),rgba(255,255,255,.95)_65%,rgba(255,255,255,0))] sm:-inset-x-24 sm:-inset-y-20 sm:bg-[radial-gradient(closest-side,rgba(255,255,255,.97),rgba(255,255,255,.9)_60%,rgba(255,255,255,0))]" />
            <p className="mk-rise inline-flex items-center gap-2 rounded-full border border-black/[.08] bg-white/80 px-3.5 py-1.5 text-[.8rem] font-medium text-[var(--mk-ink-2)] shadow-[var(--mk-shadow-1)] backdrop-blur">
              <span className="h-1.5 w-1.5 rounded-full bg-[var(--mk-accent)]" aria-hidden="true" />
              Client galleries for photographers
            </p>
            <h1 id="hero-title" className="mk-mega mk-lines mt-6">
              <span><span>Galleries that feel</span></span>
              <span><span>like <span className="mk-grad-text">holding the prints.</span></span></span>
            </h1>
            <p className="mk-lead mx-auto mt-7 max-w-[600px] mk-rise-3">
              Deliver photos and films, let clients pick favorites, sell prints and book the next session. <strong>$10 a month with 200 GB included.</strong>
            </p>
            <div className="pointer-events-auto mt-9 flex flex-col items-center justify-center gap-3 sm:flex-row mk-rise-4">
              <Link href="/signup" className="mk-btn mk-btn-dark w-full sm:w-auto">
                Start free <Arrow />
              </Link>
              <a href="#gallery" className="mk-btn mk-btn-ghost w-full sm:w-auto">
                Try the gallery <Arrow />
              </a>
            </div>
            {mode === "static" && (
              <div aria-hidden="true" className="mt-12 flex justify-center" style={{ perspective: "1200px" }}>
                {HERO_PHOTOS.slice(0, 5).map((ph, i) => (
                  <figure
                    key={ph.id}
                    className={`relative -mx-2 w-[23vw] max-w-[170px] border border-black/10 bg-white p-[7px] pb-7 shadow-[0_18px_40px_-18px_rgba(0,0,0,.35)] ${i === 0 || i === 4 ? "hidden sm:block" : ""}`}
                    style={{ transform: `rotateY(${(i - 2) * -14}deg) rotateZ(${(i - 2) * 2.5}deg) translateY(${Math.abs(i - 2) * 10}px)`, zIndex: 5 - Math.abs(i - 2) }}
                  >
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={ph.src} alt="" className="aspect-[4/5] w-full object-cover" loading="lazy" />
                    <figcaption className={`absolute bottom-2 left-2 font-mono text-[10px] tracking-[0.06em] ${i === 2 ? "text-[var(--mk-accent-deep)]" : "text-[var(--mk-muted)]"}`}>
                      {pad3(i * 7 + 11)}
                      {i === 2 ? " ♥" : ""}
                    </figcaption>
                  </figure>
                ))}
              </div>
            )}
          </div>
        </div>

        {mode === "live" && (
          <p className="pointer-events-none absolute bottom-5 left-1/2 -translate-x-1/2 whitespace-nowrap rounded-[2px] border border-[var(--mk-line)] bg-white/90 px-3 py-2 font-mono text-[11px] uppercase tracking-[0.06em] text-[var(--mk-muted)]">
            Tap a frame to pick it · <span className="text-[var(--mk-accent-deep)]">{picks} picked</span>
          </p>
        )}
      </div>
    </section>
  );
}
