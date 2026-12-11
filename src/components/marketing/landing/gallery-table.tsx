"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type * as THREE_NS from "three";
import { GALLERY_SETS, type Photo } from "./photos";
import { MONO, MUTED, canvasTexture, drawPrint, loadFonts, loadImage, pad3, shadowTexture } from "./prints";
import { bindDrag, clamp, damp, useStage, type StageContext, type StageScene } from "./stage";

interface TableScene extends StageScene {
  setPhotos(photos: Photo[]): void;
  setPicked(picked: boolean[]): void;
  setPicksOnly(on: boolean): void;
}

/**
 * Client gallery as a light table: twelve prints on a contact sheet you can
 * tilt and turn. Tap a print to mark it as a favorite, the way a client does.
 */
export function GalleryTable3D() {
  const hostRef = useRef<HTMLDivElement>(null);
  const [setIdx, setSetIdx] = useState(0);
  const [picked, setPicked] = useState<boolean[]>(() => GALLERY_SETS[0].photos.map((_, i) => i === 1 || i === 5));
  const [picksOnly, setPicksOnly] = useState(false);
  const toggleRef = useRef<(i: number) => void>(() => undefined);
  const set = GALLERY_SETS[setIdx];
  const count = picked.filter(Boolean).length;

  const toggle = useCallback((i: number) => {
    setPicked((p) => p.map((v, k) => (k === i ? !v : v)));
  }, []);
  toggleRef.current = toggle;

  const setup = useCallback(async (ctx: StageContext): Promise<TableScene> => {
    const { THREE, renderer, host } = ctx;
    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(34, ctx.width / ctx.height, 0.1, 80);
    scene.add(new THREE.HemisphereLight(0xffffff, 0xdedede, 2.6));
    const sun = new THREE.DirectionalLight(0xffffff, 0.9);
    sun.position.set(-3, 6, 8);
    scene.add(sun);
    await loadFonts();

    const table = new THREE.Group();
    scene.add(table);

    // The contact sheet the prints sit on.
    const sheetCanvas = document.createElement("canvas");
    const sheetTex = canvasTexture(THREE, sheetCanvas, renderer);
    const sheetMat = new THREE.MeshBasicMaterial({ map: sheetTex });
    const sheet = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 0.06), sheetMat);
    table.add(sheet);

    const shadowTex = shadowTexture(THREE);
    const shadowGeo = new THREE.PlaneGeometry(1, 1);
    const printGeo = new THREE.BoxGeometry(1, 1.25, 0.025);
    const edgeMat = new THREE.MeshLambertMaterial({ color: 0xf2f2f2 });

    type Slot = {
      mesh: THREE_NS.Mesh<THREE_NS.BoxGeometry, THREE_NS.Material[]>;
      face: THREE_NS.MeshBasicMaterial;
      canvas: HTMLCanvasElement;
      tex: THREE_NS.CanvasTexture;
      shadow: THREE_NS.Mesh<THREE_NS.PlaneGeometry, THREE_NS.MeshBasicMaterial>;
      img: HTMLImageElement | null;
      photo: Photo | null;
      pending: Photo | null;
      picked: boolean;
      flip: number;
      flipT: number;
      lift: number;
      hover: number;
      pop: number;
      x: number;
      y: number;
    };
    const slots: Slot[] = [];
    for (let i = 0; i < 12; i++) {
      const canvas = document.createElement("canvas");
      drawPrint(canvas, null, { frame: pad3(i + 1), aspect: 0.8 });
      const tex = canvasTexture(THREE, canvas, renderer);
      const face = new THREE.MeshBasicMaterial({ map: tex, transparent: true });
      const back = new THREE.MeshBasicMaterial({ color: 0xffffff });
      const mesh = new THREE.Mesh(printGeo, [edgeMat, edgeMat, edgeMat, edgeMat, face, back]);
      mesh.userData.index = i;
      const shadow = new THREE.Mesh(shadowGeo, new THREE.MeshBasicMaterial({ map: shadowTex, transparent: true, depthWrite: false, opacity: 0.35 }));
      table.add(shadow);
      table.add(mesh);
      slots.push({ mesh, face, canvas, tex, shadow, img: null, photo: null, pending: null, picked: false, flip: 0, flipT: 0, lift: 0, hover: 0, pop: 0, x: 0, y: 0 });
    }

    const redraw = (s: Slot, i: number) => {
      drawPrint(s.canvas, s.img, { frame: pad3(i + 1), aspect: 0.8, picked: s.picked, seed: i + 3, size: ctx.lite ? 320 : 448 });
      s.tex.needsUpdate = true;
    };

    let cols = 4;
    let rows = 3;
    let sheetW = 1;
    let sheetH = 1;
    const drawSheet = () => {
      const W = 1024;
      const H = Math.round((W * sheetH) / sheetW);
      sheetCanvas.width = W;
      sheetCanvas.height = H;
      const c = sheetCanvas.getContext("2d")!;
      c.fillStyle = "#ffffff";
      c.fillRect(0, 0, W, H);
      c.fillStyle = MUTED;
      c.font = `500 ${Math.round(W * 0.022)}px ${MONO}`;
      c.textBaseline = "middle";
      const top = (0.32 / sheetH) * H;
      c.fillText("PIXORA  ·  CLIENT GALLERY  ·  CONTACT SHEET", W * 0.04, top);
      c.textAlign = "right";
      c.fillText("12 FRAMES", W * 0.96, top);
      c.fillStyle = "rgba(17,17,17,.18)";
      c.fillRect(W * 0.04, top + W * 0.02, W * 0.92, 2);
      sheetTex.needsUpdate = true;
    };

    const layout = (w: number, h: number) => {
      camera.aspect = w / h;
      const narrow = camera.aspect < 0.85;
      cols = narrow ? 3 : 4;
      rows = narrow ? 4 : 3;
      const gx = 1.22;
      const gy = 1.5;
      sheetW = cols * gx + 0.5;
      sheetH = rows * gy + 0.9;
      sheet.scale.set(sheetW, sheetH, 1);
      sheet.position.set(0, 0, -0.05);
      drawSheet();
      slots.forEach((s, i) => {
        const c = i % cols;
        const r = Math.floor(i / cols);
        s.x = (c - (cols - 1) / 2) * gx;
        s.y = ((rows - 1) / 2 - r) * gy - 0.22;
      });
      // Fit the sheet in view whatever the screen shape.
      const vfov = (camera.fov * Math.PI) / 180;
      const fitH = (sheetH * 0.82) / (2 * Math.tan(vfov / 2));
      const fitW = (sheetW * 1.02) / (2 * Math.tan(vfov / 2) * camera.aspect);
      dist = Math.max(fitH, fitW) + 0.6;
      camera.updateProjectionMatrix();
    };
    let dist = 12;
    layout(ctx.width, ctx.height);

    let picksOnly = false;
    const setPhotos = (photos: Photo[]) => {
      photos.forEach((ph, i) => {
        const s = slots[i];
        if (!s) return;
        if (!s.photo) {
          s.photo = ph;
          loadImage(ph.src).then((img) => {
            if (s.photo === ph) {
              s.img = img;
              redraw(s, i);
            }
          });
        } else if (s.photo !== ph) {
          s.pending = ph;
          s.flipT += 1; // a half turn: the swap happens edge-on
          loadImage(ph.src).catch(() => undefined);
        }
      });
    };

    // Turn and tilt.
    let yaw = -0.18;
    let yawT = -0.18;
    let tilt = 0.62;
    let tiltT = 0.62;
    let idle = 0;
    let hovered = -1;
    const ray = new THREE.Raycaster();
    const ndc = new THREE.Vector2();
    const pick = (x: number, y: number) => {
      ndc.set(x * 2 - 1, -(y * 2 - 1));
      ray.setFromCamera(ndc, camera);
      const hits = ray.intersectObjects(
        slots.map((s) => s.mesh),
        false,
      );
      return hits.length ? (hits[0].object.userData.index as number) : -1;
    };
    const unbind = bindDrag(host, {
      drag: (dx, dy) => {
        idle = 0;
        yawT = clamp(yawT + dx * 0.006, -0.75, 0.75);
        tiltT = clamp(tiltT + dy * 0.004, 0.15, 1.05);
      },
      tap: (x, y) => {
        const i = pick(x, y);
        if (i >= 0) {
          slots[i].pop = 1;
          toggleRef.current(i);
        }
      },
      hover: (x, y) => {
        hovered = pick(x, y);
        host.style.cursor = hovered >= 0 ? "pointer" : "grab";
      },
      leave: () => {
        hovered = -1;
      },
    });

    return {
      setPhotos,
      setPicked(p: boolean[]) {
        slots.forEach((s, i) => {
          const v = !!p[i];
          if (s.picked !== v) {
            s.picked = v;
            s.pop = Math.max(s.pop, 0.6);
            if (!s.pending) redraw(s, i);
          }
        });
      },
      setPicksOnly(on: boolean) {
        picksOnly = on;
      },
      resize: layout,
      frame(dt: number, t: number) {
        idle += dt;
        if (idle > 2.5) yawT = damp(yawT, Math.sin(t * 0.25) * 0.22, 0.6, dt);
        yaw = damp(yaw, yawT, 5, dt);
        tilt = damp(tilt, tiltT, 5, dt);
        table.rotation.set(-tilt, yaw, 0);
        camera.position.set(0, 0, dist);
        camera.lookAt(0, 0, 0);
        slots.forEach((s, i) => {
          s.flip = damp(s.flip, s.flipT, 6, dt);
          const turn = s.flip % 1;
          if (s.pending && Math.abs(s.flipT - s.flip) < 0.5) {
            s.photo = s.pending;
            s.pending = null;
            s.img = null;
            const ph = s.photo;
            redraw(s, i);
            loadImage(ph.src).then((img) => {
              if (s.photo === ph) {
                s.img = img;
                redraw(s, i);
              }
            });
          }
          s.hover = damp(s.hover, hovered === i ? 1 : 0, 12, dt);
          s.pop = damp(s.pop, 0, 3.5, dt);
          const dim = picksOnly && !s.picked;
          s.lift = damp(s.lift, dim ? -0.04 : s.picked ? 0.22 : 0, 6, dt);
          const z = 0.04 + s.lift + s.hover * 0.28 + s.pop * 0.9;
          s.mesh.position.set(s.x, s.y, z);
          s.mesh.rotation.set(0, Math.sin(turn * Math.PI) * Math.PI * 0.5 * (turn > 0.5 ? -1 : 1), s.pop * 0.12 * Math.sin(i));
          const sc = dim ? 0.86 : 1 + s.hover * 0.04;
          s.mesh.scale.setScalar(damp(s.mesh.scale.x, sc, 8, dt));
          const op = dim ? 0.25 : 1;
          s.face.opacity = damp(s.face.opacity, op, 8, dt);
          s.shadow.position.set(s.x + 0.06 + z * 0.15, s.y - 0.08 - z * 0.25, -0.015);
          s.shadow.scale.set(1.3 + z * 0.6, 1.55 + z * 0.6, 1);
          s.shadow.material.opacity = (dim ? 0.08 : 0.3) * (1 - Math.min(0.6, z * 0.4));
        });
        renderer.render(scene, camera);
      },
      dispose() {
        unbind();
        slots.forEach((s) => {
          s.tex.dispose();
          s.face.dispose();
          (s.mesh.material[5] as THREE_NS.Material).dispose();
          s.shadow.material.dispose();
        });
        printGeo.dispose();
        edgeMat.dispose();
        shadowGeo.dispose();
        shadowTex.dispose();
        sheetTex.dispose();
        sheetMat.dispose();
        sheet.geometry.dispose();
      },
    };
  }, []);

  const { mode, scene } = useStage(hostRef, setup);

  useEffect(() => {
    scene.current?.setPhotos(set.photos);
  }, [set, scene, mode]);
  useEffect(() => {
    scene.current?.setPicked(picked);
  }, [picked, scene, mode]);
  useEffect(() => {
    scene.current?.setPicksOnly(picksOnly);
  }, [picksOnly, scene, mode]);

  const chooseSet = (i: number) => {
    setSetIdx(i);
    setPicked(GALLERY_SETS[i].photos.map(() => false));
    setPicksOnly(false);
  };

  return (
    <div>
      {/* Gallery header, like the client sees it. */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="font-mono text-[12px] uppercase tracking-[0.06em] text-[var(--mk-muted)]">Sample gallery</p>
          <p className="mt-2 text-[1.9rem] font-extrabold leading-none tracking-[-0.03em] sm:text-[2.4rem]">{set.label}</p>
          <p className="mt-2 font-mono text-[12px] uppercase tracking-[0.06em] text-[var(--mk-muted)]" aria-live="polite">
            12 frames · <span className="text-[var(--mk-accent-deep)]">{count} picked</span>
          </p>
        </div>
        <div className="flex gap-2">
          <button
            type="button"
            aria-pressed={picksOnly}
            onClick={() => setPicksOnly((v) => !v)}
            className={`mk-btn !min-h-[44px] !px-4 ${picksOnly ? "mk-btn-dark" : "mk-btn-ghost"}`}
          >
            {picksOnly ? "Show all" : "Show picks"}
          </button>
          <button
            type="button"
            onClick={() => setPicked((p) => p.map(() => false))}
            disabled={count === 0}
            className="mk-btn mk-btn-ghost !min-h-[44px] !px-4"
          >
            Clear
          </button>
        </div>
      </div>

      <nav aria-label="Gallery sets" className="mt-5 flex gap-6 border-y border-[var(--mk-line)] font-mono text-[12px] uppercase tracking-[0.06em]">
        {GALLERY_SETS.map((s, i) => (
          <button
            key={s.id}
            type="button"
            onClick={() => chooseSet(i)}
            aria-current={i === setIdx ? "true" : undefined}
            className={`mk-focus -mb-px h-11 border-b-2 ${i === setIdx ? "border-[var(--mk-ink)] text-[var(--mk-ink)]" : "border-transparent text-[var(--mk-muted)] hover:text-[var(--mk-ink)]"}`}
          >
            {s.label}
          </button>
        ))}
      </nav>

      {mode !== "static" ? (
        <div
          ref={hostRef}
          className="relative mt-4 h-[560px] w-full cursor-grab select-none overflow-hidden rounded-[4px] bg-[var(--mk-paper-2)] sm:h-[600px]"
          style={{ touchAction: "pan-y" }}
        >
          {mode === "pending" && (
            <p className="absolute inset-0 flex items-center justify-center font-mono text-[12px] uppercase tracking-[0.06em] text-[var(--mk-muted)]">Laying out the prints…</p>
          )}
          <p className="pointer-events-none absolute bottom-3 left-1/2 -translate-x-1/2 whitespace-nowrap font-mono text-[11px] uppercase tracking-[0.06em] text-[var(--mk-muted)]">
            Drag to turn · tap a print to pick it
          </p>
        </div>
      ) : (
        <ul className="mt-4 grid grid-cols-3 gap-x-2 gap-y-3 sm:grid-cols-4 sm:gap-x-4">
          {set.photos.map((ph, i) => (
            <li key={ph.id + i}>
              <button
                type="button"
                aria-pressed={picked[i]}
                aria-label={`Frame ${pad3(i + 1)}: ${ph.alt}`}
                onClick={() => toggle(i)}
                className="mk-focus block w-full text-left"
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={ph.src}
                  alt=""
                  loading="lazy"
                  className={`aspect-[4/5] w-full rounded-[2px] object-cover ${picked[i] ? "outline outline-2 outline-offset-[3px] outline-[var(--mk-accent)]" : ""}`}
                />
                <span className={`mt-1.5 block font-mono text-[11px] ${picked[i] ? "font-medium text-[var(--mk-accent-deep)]" : "text-[var(--mk-muted)]"}`}>
                  {pad3(i + 1)}
                  {picked[i] ? " ♥" : ""}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}

      {/* Frame strip: the same picks as buttons, for keyboards and screen readers. */}
      {mode !== "static" && (
        <div role="group" aria-label="Pick frames" className="mt-3 flex gap-1.5 overflow-x-auto pb-1">
          {set.photos.map((ph, i) => (
            <button
              key={ph.id + i}
              type="button"
              aria-pressed={picked[i]}
              aria-label={`Frame ${pad3(i + 1)}: ${ph.alt}`}
              onClick={() => toggle(i)}
              className={`mk-focus h-11 min-w-[52px] shrink-0 rounded-[2px] border font-mono text-[12px] ${
                picked[i] ? "border-[var(--mk-accent)] text-[var(--mk-accent-deep)]" : "border-[var(--mk-line)] text-[var(--mk-muted)] hover:border-[var(--mk-ink)]"
              }`}
            >
              {pad3(i + 1)}
              {picked[i] ? " ♥" : ""}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

