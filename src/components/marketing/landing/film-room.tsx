"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type * as THREE_NS from "three";
import { FILMS } from "./photos";
import { MONO, RED, SANS, canvasTexture, drawCover, loadFonts, loadImage, shadowTexture } from "./prints";
import { bindDrag, damp, useStage, wants3D, type StageContext, type StageScene } from "./stage";

interface RoomScene extends StageScene {
  select(i: number): void;
  setPlaying(on: boolean): void;
  setTv(on: boolean): void;
}

const SLIDE = 3.4; // seconds per photo
const FADE = 0.8;
const pad2 = (n: number) => String(n).padStart(2, "0");

/**
 * Video galleries as a screening room: films ride a turntable around a TV.
 * Spin it, pick a film and it plays on the screen. TV mode fills the view,
 * the way clients watch on the TV at home.
 */
export function FilmRoom3D() {
  const hostRef = useRef<HTMLDivElement>(null);
  const [sel, setSel] = useState(0);
  const [playing, setPlaying] = useState(true);
  const [tv, setTv] = useState(false);
  const [slide, setSlide] = useState(0);
  const selectRef = useRef<(i: number) => void>(() => undefined);
  selectRef.current = (i: number) => setSel(((i % FILMS.length) + FILMS.length) % FILMS.length);
  const film = FILMS[sel];
  const slideRef = useRef<(k: number) => void>(() => undefined);
  slideRef.current = setSlide;

  const setup = useCallback(async (ctx: StageContext): Promise<RoomScene> => {
    const { THREE, renderer, host, lite } = ctx;
    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(38, ctx.width / ctx.height, 0.1, 80);
    scene.add(new THREE.HemisphereLight(0xffffff, 0x222222, 2.2));
    const key = new THREE.DirectionalLight(0xffffff, 1.4);
    key.position.set(4, 6, 8);
    scene.add(key);
    await loadFonts();

    // TV
    const SW = 5.6;
    const SH = SW * (9 / 16);
    const TVY = 1.2;
    const TVZ = -1.2;
    const tvGroup = new THREE.Group();
    tvGroup.position.set(0, TVY, TVZ);
    scene.add(tvGroup);
    const bezelMat = new THREE.MeshLambertMaterial({ color: 0x1c1c1c });
    const bezel = new THREE.Mesh(new THREE.BoxGeometry(SW + 0.22, SH + 0.22, 0.16), bezelMat);
    tvGroup.add(bezel);
    const standMat = new THREE.MeshLambertMaterial({ color: 0x2a2a2a });
    const stand = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.9, 0.12), standMat);
    stand.position.set(0, -SH / 2 - 0.5, -0.04);
    tvGroup.add(stand);
    const foot = new THREE.Mesh(new THREE.BoxGeometry(1.8, 0.08, 0.7), standMat);
    foot.position.set(0, -SH / 2 - 0.95, 0);
    tvGroup.add(foot);
    const screenCanvas = document.createElement("canvas");
    screenCanvas.width = lite ? 768 : 1024;
    screenCanvas.height = Math.round((screenCanvas.width * 9) / 16);
    const sctx = screenCanvas.getContext("2d")!;
    const screenTex = canvasTexture(THREE, screenCanvas, renderer);
    screenTex.generateMipmaps = false;
    screenTex.minFilter = THREE.LinearFilter;
    const screenMat = new THREE.MeshBasicMaterial({ map: screenTex, toneMapped: false });
    const screen = new THREE.Mesh(new THREE.PlaneGeometry(SW, SH), screenMat);
    screen.position.z = 0.082;
    tvGroup.add(screen);
    // Light the screen throws on the floor.
    const glowTex = shadowTexture(THREE);
    const glowMat = new THREE.MeshBasicMaterial({ map: glowTex, transparent: true, depthWrite: false, opacity: 0.18, color: 0xffffff, blending: THREE.AdditiveBlending });
    const glow = new THREE.Mesh(new THREE.PlaneGeometry(SW * 2.2, 5), glowMat);
    glow.rotation.x = -Math.PI / 2;
    glow.position.set(0, TVY - SH / 2 - 1.0, TVZ + 1.6);
    scene.add(glow);

    // Turntable of films
    const ring = new THREE.Group();
    scene.add(ring);
    const R = 4.7;
    const CW = 2.3;
    const CH = CW * (360 / 512);
    const cardGeo = new THREE.PlaneGeometry(CW, CH);
    type Card = { mesh: THREE_NS.Mesh<THREE_NS.PlaneGeometry, THREE_NS.MeshBasicMaterial>; canvas: HTMLCanvasElement; tex: THREE_NS.CanvasTexture; img: HTMLImageElement | null; hover: number };
    const step = (Math.PI * 2) / FILMS.length;
    let selected = 0;
    const drawPoster = (c: Card, i: number, on: boolean) => {
      const W = 512;
      const H = 360;
      c.canvas.width = W;
      c.canvas.height = H;
      const g = c.canvas.getContext("2d")!;
      g.fillStyle = "#161616";
      g.fillRect(0, 0, W, H);
      if (c.img) drawCover(g, c.img, 10, 10, W - 20, 268);
      g.font = `500 17px ${MONO}`;
      g.fillStyle = on ? RED : "#a3a3a3";
      g.textBaseline = "middle";
      g.fillText(`FILM ${pad2(i + 1)} · ${FILMS[i].kind.toUpperCase()}`, 12, 302);
      g.font = `800 25px ${SANS}`;
      g.fillStyle = "#ffffff";
      g.fillText(FILMS[i].title, 12, 336);
      if (on) {
        g.strokeStyle = RED;
        g.lineWidth = 8;
        g.strokeRect(4, 4, W - 8, H - 8);
      }
      c.tex.needsUpdate = true;
    };
    const cards: Card[] = FILMS.map((f, i) => {
      const canvas = document.createElement("canvas");
      const tex = canvasTexture(THREE, canvas, renderer);
      const mesh = new THREE.Mesh(cardGeo, new THREE.MeshBasicMaterial({ map: tex, side: THREE.DoubleSide, transparent: true }));
      mesh.userData.index = i;
      ring.add(mesh);
      const card: Card = { mesh, canvas, tex, img: null, hover: 0 };
      drawPoster(card, i, i === 0);
      loadImage(f.photos[0].src).then((img) => {
        card.img = img;
        drawPoster(card, i, i === selected);
      });
      return card;
    });

    // Playback state
    let playing = true;
    let tvOn = 0;
    let tvT = 0;
    let filmT = 0;
    let flash = 0;
    let lastSlide = -1;
    const imgs = new Map<string, HTMLImageElement>();
    const want = (i: number) =>
      FILMS[i].photos.forEach((p) => {
        if (!imgs.has(p.src)) loadImage(p.src).then((im) => imgs.set(p.src, im)).catch(() => undefined);
      });
    want(0);
    want(1);

    const drawScreen = () => {
      const W = screenCanvas.width;
      const H = screenCanvas.height;
      const f = FILMS[selected];
      const n = f.photos.length;
      const total = n * SLIDE;
      const tt = filmT % total;
      const k = Math.floor(tt / SLIDE);
      const local = tt - k * SLIDE;
      sctx.fillStyle = "#000";
      sctx.fillRect(0, 0, W, H);
      const layer = (idx: number, lt: number, alpha: number) => {
        const im = imgs.get(f.photos[idx % n].src);
        if (!im || alpha <= 0) return;
        const p = lt / (SLIDE + FADE);
        sctx.globalAlpha = alpha;
        const dir = idx % 2 ? 1 : -1;
        drawCover(sctx, im, 0, 0, W, H, 1.04 + p * 0.12, dir * (p - 0.5) * 0.9, (p - 0.5) * 0.4);
        sctx.globalAlpha = 1;
      };
      layer(k, local + FADE, 1);
      if (local > SLIDE - FADE) layer(k + 1, local - (SLIDE - FADE), (local - (SLIDE - FADE)) / FADE);
      // Lower third and progress.
      const grad = sctx.createLinearGradient(0, H * 0.62, 0, H);
      grad.addColorStop(0, "rgba(0,0,0,0)");
      grad.addColorStop(1, "rgba(0,0,0,0.72)");
      sctx.fillStyle = grad;
      sctx.fillRect(0, H * 0.62, W, H * 0.38);
      const u = W / 1024;
      sctx.font = `500 ${Math.round(17 * u)}px ${MONO}`;
      sctx.textBaseline = "middle";
      sctx.fillStyle = "rgba(255,255,255,.75)";
      sctx.fillText(`FILM ${pad2(selected + 1)} · ${f.kind.toUpperCase()} · ${pad2(k + 1)}/${pad2(n)}`, 40 * u, H - 92 * u);
      sctx.font = `800 ${Math.round(40 * u)}px ${SANS}`;
      sctx.fillStyle = "#fff";
      sctx.fillText(f.title, 38 * u, H - 54 * u);
      sctx.fillStyle = "rgba(255,255,255,.22)";
      sctx.fillRect(40 * u, H - 22 * u, W - 80 * u, 4 * u);
      sctx.fillStyle = RED;
      sctx.fillRect(40 * u, H - 22 * u, (W - 80 * u) * (tt / total), 4 * u);
      sctx.font = `500 ${Math.round(16 * u)}px ${MONO}`;
      sctx.fillStyle = playing ? RED : "rgba(255,255,255,.8)";
      sctx.fillText(playing ? "● PLAYING" : "❚❚ PAUSED", 40 * u, 40 * u);
      if (flash > 0.01) {
        // Channel change: a burst of grain.
        const cell = Math.round(8 * u);
        sctx.globalAlpha = Math.min(1, flash * 1.4);
        for (let y = 0; y < H; y += cell)
          for (let x = 0; x < W; x += cell) {
            const v = (Math.random() * 255) | 0;
            sctx.fillStyle = `rgb(${v},${v},${v})`;
            sctx.fillRect(x, y, cell, cell);
          }
        sctx.globalAlpha = 1;
      }
      screenTex.needsUpdate = true;
      if (k !== lastSlide) {
        lastSlide = k;
        slideCb(k);
      }
    };

    // Ring rotation
    let rot = 0;
    let rotT = 0;
    let dragging = false;
    let hovered = -1;
    const ray = new THREE.Raycaster();
    const ndc = new THREE.Vector2();
    const hit = (x: number, y: number) => {
      ndc.set(x * 2 - 1, -(y * 2 - 1));
      ray.setFromCamera(ndc, camera);
      const hits = ray.intersectObjects(
        cards.map((c) => c.mesh),
        false,
      );
      return hits.length ? (hits[0].object.userData.index as number) : -1;
    };
    const nearestTo = (r: number) => ((Math.round(-r / step) % FILMS.length) + FILMS.length) % FILMS.length;
    const unbind = bindDrag(host, {
      drag: (dx) => {
        if (tvOn) return;
        dragging = true;
        rotT += dx * 0.006;
      },
      release: (vx) => {
        dragging = false;
        rotT += vx * 0.35;
        const i = nearestTo(rotT);
        selectRef.current(i);
      },
      tap: (x, y) => {
        if (tvOn) return;
        const i = hit(x, y);
        if (i >= 0) selectRef.current(i);
      },
      hover: (x, y) => {
        hovered = tvOn ? -1 : hit(x, y);
        host.style.cursor = hovered >= 0 ? "pointer" : tvOn ? "" : "grab";
      },
      leave: () => {
        hovered = -1;
      },
    });

    let camZ = 11.5;
    let tvZ = 6;
    let camLookY = 0.2;
    const layout = (w: number, h: number) => {
      camera.aspect = w / h;
      const t = Math.tan((camera.fov * Math.PI) / 360);
      // Room view: the TV and the turntable both fit. On a narrow phone the TV
      // gets the width and the reel runs off both edges like a carousel.
      const halfW = camera.aspect < 0.8 ? SW / 2 + 0.7 : R + CW * 0.6;
      camZ = Math.max(camera.aspect < 0.8 ? 7.5 : 11.5, halfW / 0.92 / (t * camera.aspect) + TVZ + 1.5);
      camLookY = camera.aspect < 0.8 ? -0.1 : 0.2;
      // TV mode: the screen fills the view.
      tvZ = TVZ + Math.max(SH / 2 / 0.94 / t, SW / 2 / 0.96 / (t * camera.aspect));
      camera.updateProjectionMatrix();
    };
    layout(ctx.width, ctx.height);

    const slideCb = (k: number) => slideRef.current(k);

    return {
      select(i: number) {
        if (i === selected) return;
        const prev = selected;
        selected = i;
        filmT = 0;
        lastSlide = -1;
        flash = 1;
        want(i);
        want((i + 1) % FILMS.length);
        drawPoster(cards[prev], prev, false);
        drawPoster(cards[i], i, true);
        if (!dragging) {
          // Shortest way round to bring film i to the front.
          const target = -i * step;
          const d = Math.atan2(Math.sin(target - rotT), Math.cos(target - rotT));
          rotT += d;
        }
      },
      setPlaying(on: boolean) {
        playing = on;
      },
      setTv(on: boolean) {
        tvOn = on ? 1 : 0;
      },
      resize: layout,
      frame(dt: number, t: number) {
        if (playing) filmT += dt;
        flash = damp(flash, 0, 7, dt);
        tvT = damp(tvT, tvOn, 3.2, dt);
        rot = damp(rot, rotT, 5, dt);
        if (!dragging && tvOn === 0 && Math.abs(rotT - -selected * step) > 0.001) {
          const target = -selected * step;
          rotT += Math.atan2(Math.sin(target - rotT), Math.cos(target - rotT)) * Math.min(1, dt * 2);
        }
        ring.position.set(0, -1.85 - tvT * 3.5, TVZ);
        ring.rotation.y = rot;
        cards.forEach((c, i) => {
          const a = i * step;
          c.hover = damp(c.hover, hovered === i ? 1 : 0, 10, dt);
          const front = Math.cos(a + rot);
          c.mesh.position.set(Math.sin(a) * R, Math.sin(t * 0.8 + i) * 0.05 + c.hover * 0.15, Math.cos(a) * R);
          c.mesh.rotation.set(0, a, 0);
          const s = (i === selected ? 1.1 : 1) + c.hover * 0.06;
          c.mesh.scale.setScalar(damp(c.mesh.scale.x, s, 8, dt));
          c.mesh.material.opacity = (0.35 + 0.65 * Math.max(0, (front + 1) / 2)) * (1 - tvT);
        });
        glowMat.opacity = 0.16 * (1 - tvT);
        const z = camZ + (tvZ - camZ) * tvT;
        const y = 0.9 + (TVY - 0.9) * tvT;
        camera.position.set(Math.sin(t * 0.2) * 0.3 * (1 - tvT), y, z);
        camera.lookAt(0, camLookY + (TVY - camLookY) * tvT, TVZ);
        if (!lite || ((t * 60) | 0) % 2 === 0 || flash > 0.01) drawScreen();
        renderer.render(scene, camera);
      },
      dispose() {
        unbind();
        cards.forEach((c) => {
          c.tex.dispose();
          c.mesh.material.dispose();
        });
        cardGeo.dispose();
        screenTex.dispose();
        screenMat.dispose();
        screen.geometry.dispose();
        bezel.geometry.dispose();
        bezelMat.dispose();
        stand.geometry.dispose();
        foot.geometry.dispose();
        standMat.dispose();
        glowTex.dispose();
        glowMat.dispose();
        glow.geometry.dispose();
      },
    };
  }, []);

  const { mode, scene } = useStage(hostRef, setup);

  useEffect(() => {
    if (!wants3D()) setPlaying(false);
  }, []);
  useEffect(() => {
    scene.current?.select(sel);
    setSlide(0);
  }, [sel, scene, mode]);
  useEffect(() => {
    scene.current?.setPlaying(playing);
  }, [playing, scene, mode]);
  useEffect(() => {
    scene.current?.setTv(tv);
    if (!tv) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setTv(false);
      if (e.key === "ArrowRight") selectRef.current(sel + 1);
      if (e.key === "ArrowLeft") selectRef.current(sel - 1);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [tv, scene, mode, sel]);

  // Without 3D: a plain player that steps through the film's photos.
  useEffect(() => {
    if (mode !== "static" || !playing) return;
    const id = window.setInterval(() => setSlide((s) => (s + 1) % film.photos.length), SLIDE * 1000);
    return () => window.clearInterval(id);
  }, [mode, playing, film]);

  const go = (d: number) => selectRef.current(sel + d);

  return (
    <div>
      {mode !== "static" ? (
        <div
          ref={hostRef}
          className={`relative w-full select-none overflow-hidden rounded-[4px] bg-[#0b0b0b] transition-[height] duration-500 ${tv ? "h-[min(78vh,720px)]" : "h-[560px] sm:h-[620px]"}`}
          style={{ touchAction: "pan-y" }}
        >
          {mode === "pending" && (
            <p className="absolute inset-0 flex items-center justify-center font-mono text-[12px] uppercase tracking-[0.06em] text-[var(--mk-on-ink-muted)]">Setting up the screening room…</p>
          )}
          {!tv && (
            <p className="pointer-events-none absolute bottom-3 left-1/2 -translate-x-1/2 whitespace-nowrap font-mono text-[11px] uppercase tracking-[0.06em] text-[var(--mk-on-ink-muted)]">
              Spin the films · tap one to play it
            </p>
          )}
        </div>
      ) : (
        <div className="relative aspect-video w-full overflow-hidden rounded-[4px] bg-black">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={film.photos[slide % film.photos.length].src} alt={film.photos[slide % film.photos.length].alt} className="absolute inset-0 h-full w-full object-cover" />
          <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/75 to-transparent p-4 sm:p-6">
            <p className="font-mono text-[11px] uppercase tracking-[0.06em] text-white/75">
              Film {pad2(sel + 1)} · {film.kind} · {pad2((slide % film.photos.length) + 1)}/{pad2(film.photos.length)}
            </p>
            <p className="mt-1 text-[1.5rem] font-extrabold leading-tight text-white">{film.title}</p>
          </div>
        </div>
      )}

      <p className="sr-only" aria-live="polite">
        Now showing film {sel + 1} of {FILMS.length}: {film.title}
      </p>

      <div className="mt-4 flex flex-wrap items-center gap-2">
        <button type="button" onClick={() => go(-1)} className="mk-btn mk-btn-light !min-h-[44px] !px-4" aria-label="Previous film">
          <span aria-hidden="true">←</span>
        </button>
        <button type="button" onClick={() => setPlaying((v) => !v)} className="mk-btn mk-btn-light !min-h-[44px] !px-4 min-w-[96px]" aria-pressed={playing}>
          {playing ? "Pause" : "Play"}
        </button>
        <button type="button" onClick={() => go(1)} className="mk-btn mk-btn-light !min-h-[44px] !px-4" aria-label="Next film">
          <span aria-hidden="true">→</span>
        </button>
        {mode !== "static" && (
          <button
            type="button"
            onClick={() => setTv((v) => !v)}
            aria-pressed={tv}
            className={`mk-btn !min-h-[44px] !px-4 ${tv ? "bg-[var(--mk-accent)] text-white hover:bg-[var(--mk-accent-deep)]" : "border border-white/40 text-white hover:bg-white hover:text-[var(--mk-ink)]"}`}
          >
            {tv ? "Exit TV mode" : "TV mode"}
          </button>
        )}
      </div>

      <div role="group" aria-label="Films" className="mt-3 flex gap-2 overflow-x-auto pb-1">
        {FILMS.map((f, i) => (
          <button
            key={f.id}
            type="button"
            aria-pressed={i === sel}
            onClick={() => setSel(i)}
            className={`mk-focus h-11 shrink-0 rounded-[2px] border px-3 text-left font-mono text-[11px] uppercase tracking-[0.06em] ${
              i === sel ? "border-[var(--mk-accent)] text-white" : "border-white/20 text-[var(--mk-on-ink-muted)] hover:border-white/60 hover:text-white"
            }`}
          >
            {pad2(i + 1)} · {f.title}
          </button>
        ))}
      </div>
    </div>
  );
}
