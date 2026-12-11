"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import type * as THREE_NS from "three";
import { ADD_ON_PRICES, PLAN_PRICE_CENTS, PLAN_STORAGE_LABEL, PUBLIC_PLANS } from "@/lib/pricing";
import { INK, MONO, RED, SANS, loadFonts, shadowTexture } from "./prints";
import { bindDrag, clamp, damp, easeOutBack, useStage, type StageContext, type StageScene } from "./stage";

const MAX_TB = 10;
const dollars = (cents: number) => `$${(cents / 100).toLocaleString("en-US", { maximumFractionDigits: 2 })}`;

interface StackScene extends StageScene {
  setExtra(n: number): void;
}

/**
 * Pricing with a storage tower: the base block is the 200 GB in the plan and
 * every extra 1 TB you add drops onto the stack, with the monthly price
 * worked out beside it.
 */
export function Pricing3D() {
  const hostRef = useRef<HTMLDivElement>(null);
  const [extra, setExtra] = useState(0);
  const base = PLAN_PRICE_CENTS;
  const block = ADD_ON_PRICES.storageBlock;
  const total = base + extra * block;

  const setup = useCallback(async (ctx: StageContext): Promise<StackScene> => {
    const { THREE, renderer, host } = ctx;
    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(32, ctx.width / ctx.height, 0.1, 80);
    scene.add(new THREE.HemisphereLight(0xffffff, 0xcfcfcf, 2.4));
    const sun = new THREE.DirectionalLight(0xffffff, 1.6);
    sun.position.set(-4, 9, 6);
    scene.add(sun);
    await loadFonts();

    const S = 3; // footprint
    const BASE_H = 0.7;
    const BLOCK_H = 0.34;
    const GAP = 0.04;
    const tower = new THREE.Group();
    scene.add(tower);

    const label = (lines: [string, string], color: string, w = 512, h = 128) => {
      const c = document.createElement("canvas");
      c.width = w;
      c.height = h;
      const g = c.getContext("2d")!;
      g.fillStyle = "#ffffff";
      g.fillRect(0, 0, w, h);
      g.textBaseline = "middle";
      g.font = `800 ${Math.round(h * 0.36)}px ${SANS}`;
      g.fillStyle = color;
      g.fillText(lines[0], w * 0.05, h * 0.5);
      g.font = `500 ${Math.round(h * 0.2)}px ${MONO}`;
      g.fillStyle = "#555555";
      g.textAlign = "right";
      g.fillText(lines[1], w * 0.95, h * 0.5);
      const t = new THREE.CanvasTexture(c);
      t.colorSpace = THREE.SRGBColorSpace;
      t.anisotropy = Math.min(4, renderer.capabilities.getMaxAnisotropy());
      return t;
    };

    const white = new THREE.MeshLambertMaterial({ color: 0xffffff });
    const inkLine = new THREE.LineBasicMaterial({ color: INK });
    const redLine = new THREE.LineBasicMaterial({ color: RED });

    // Base block: the storage in the plan.
    const baseGeo = new THREE.BoxGeometry(S, BASE_H, S);
    const baseTex = label([PLAN_STORAGE_LABEL, "IN THE PLAN"], INK, 512, Math.round((512 * BASE_H) / S));
    const baseFront = new THREE.MeshBasicMaterial({ map: baseTex });
    const baseMesh = new THREE.Mesh(baseGeo, [white, white, white, white, baseFront, white]);
    baseMesh.position.y = BASE_H / 2;
    const baseEdges = new THREE.LineSegments(new THREE.EdgesGeometry(baseGeo), inkLine);
    baseMesh.add(baseEdges);
    tower.add(baseMesh);

    // Extra 1 TB blocks.
    const blockGeo = new THREE.BoxGeometry(S * 0.98, BLOCK_H, S * 0.98);
    const blockEdgesGeo = new THREE.EdgesGeometry(blockGeo);
    type Block = { mesh: THREE_NS.Mesh; mats: THREE_NS.Material[]; tex: THREE_NS.CanvasTexture; t: number; on: boolean; y: number };
    const blocks: Block[] = [];
    for (let i = 0; i < MAX_TB; i++) {
      const tex = label([`+1 TB`, `${dollars(ADD_ON_PRICES.storageBlock)}/MO`], RED, 512, Math.round((512 * BLOCK_H) / (S * 0.98)));
      const front = new THREE.MeshBasicMaterial({ map: tex, transparent: true });
      const side = new THREE.MeshLambertMaterial({ color: 0xffffff, transparent: true });
      const mesh = new THREE.Mesh(blockGeo, [side, side, side, side, front, side]);
      const edges = new THREE.LineSegments(blockEdgesGeo, redLine);
      mesh.add(edges);
      mesh.visible = false;
      tower.add(mesh);
      blocks.push({ mesh, mats: [front, side], tex, t: 0, on: false, y: BASE_H + GAP + BLOCK_H / 2 + i * (BLOCK_H + GAP) });
    }

    const shadowTex = shadowTexture(THREE);
    const shadow = new THREE.Mesh(new THREE.PlaneGeometry(S * 2.4, S * 2.4), new THREE.MeshBasicMaterial({ map: shadowTex, transparent: true, depthWrite: false, opacity: 0.5 }));
    shadow.rotation.x = -Math.PI / 2;
    shadow.position.y = 0.002;
    scene.add(shadow);

    let count = 0;
    let lookY = 1;
    let yaw = -0.6;
    let yawT = -0.6;
    let idle = 0;
    const unbind = bindDrag(host, {
      drag: (dx) => {
        idle = 0;
        yawT += dx * 0.008;
      },
    });
    let dist = 12;
    const layout = (w: number, h: number) => {
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
    };
    layout(ctx.width, ctx.height);

    return {
      setExtra(n: number) {
        count = clamp(n, 0, MAX_TB);
        blocks.forEach((b, i) => {
          const on = i < count;
          if (on && !b.on) b.t = 0;
          b.on = on;
        });
      },
      resize: layout,
      frame(dt: number, t: number) {
        idle += dt;
        if (idle > 2) yawT += dt * 0.18;
        yaw = damp(yaw, yawT, 4, dt);
        tower.rotation.y = yaw;
        let topY = BASE_H;
        blocks.forEach((b, i) => {
          if (b.on) {
            b.t = Math.min(1, b.t + dt * 2.2);
            const e = easeOutBack(b.t);
            b.mesh.visible = true;
            b.mesh.position.y = b.y + (1 - e) * 3.2;
            b.mats.forEach((m) => (m.opacity = Math.min(1, b.t * 3)));
            topY = Math.max(topY, b.y + BLOCK_H / 2);
          } else if (b.mesh.visible) {
            b.t = Math.max(0, b.t - dt * 3);
            b.mesh.position.y = b.y + (1 - b.t) * 1.6;
            b.mats.forEach((m) => (m.opacity = b.t));
            if (b.t <= 0) b.mesh.visible = false;
          }
          b.mesh.rotation.y = Math.sin(t * 1.3 + i) * 0.01;
        });
        // Keep the whole tower in frame as it grows.
        lookY = damp(lookY, topY * 0.5, 3, dt);
        const tt = Math.tan((camera.fov * Math.PI) / 360);
        const needH = topY + 1.4;
        const needW = S * 1.6;
        dist = damp(dist, Math.max(needH / 2 / 0.86 / tt, needW / 2 / 0.86 / (tt * camera.aspect)) + 1.5, 3, dt);
        camera.position.set(0, lookY + dist * 0.42, dist);
        camera.lookAt(0, lookY, 0);
        renderer.render(scene, camera);
      },
      dispose() {
        unbind();
        baseGeo.dispose();
        baseTex.dispose();
        baseFront.dispose();
        baseEdges.geometry.dispose();
        blockGeo.dispose();
        blockEdgesGeo.dispose();
        blocks.forEach((b) => {
          b.tex.dispose();
          b.mats.forEach((m) => m.dispose());
        });
        white.dispose();
        inkLine.dispose();
        redLine.dispose();
        shadowTex.dispose();
        shadow.geometry.dispose();
        (shadow.material as THREE_NS.Material).dispose();
      },
    };
  }, []);

  const { mode, scene } = useStage(hostRef, setup);
  useEffect(() => {
    scene.current?.setExtra(extra);
  }, [extra, scene, mode]);

  const storage = extra ? `${PLAN_STORAGE_LABEL} + ${extra} TB` : PLAN_STORAGE_LABEL;

  return (
    <div className="grid items-center gap-10 lg:grid-cols-[1.05fr_1fr] lg:gap-14">
      <div className="order-2 lg:order-1">
        <div className="mk-card p-5 sm:p-7">
          <div className="flex items-baseline justify-between gap-4">
            <label htmlFor="extra-tb" className="font-mono text-[12px] uppercase tracking-[0.06em] text-[var(--mk-muted)]">
              Extra storage
            </label>
            <output htmlFor="extra-tb" className="font-mono text-[13px] tracking-[0.06em] text-[var(--mk-ink)]">
              {extra} TB
            </output>
          </div>
          <input
            id="extra-tb"
            type="range"
            min={0}
            max={MAX_TB}
            step={1}
            value={extra}
            onChange={(e) => setExtra(Number(e.target.value))}
            aria-valuetext={`${extra} terabytes extra, ${dollars(total)} a month`}
            className="mk-range mt-3 w-full"
          />
          <div className="mt-1 flex justify-between font-mono text-[11px] text-[var(--mk-muted)]" aria-hidden="true">
            <span>0</span>
            <span>5 TB</span>
            <span>10 TB</span>
          </div>

          <dl className="mt-6 grid grid-cols-[1fr_auto] gap-y-2 text-[0.95rem]">
            <dt className="text-[var(--mk-ink-2)]">Pixora plan, {PLAN_STORAGE_LABEL} included</dt>
            <dd className="text-right font-mono">{dollars(base)}</dd>
            <dt className="text-[var(--mk-ink-2)]">
              Extra storage, {extra} × 1 TB at {dollars(block)}
            </dt>
            <dd className="text-right font-mono">{dollars(extra * block)}</dd>
          </dl>
          <div className="mk-rule my-5" />
          <div className="flex items-end justify-between gap-4">
            <div>
              <p className="font-mono text-[12px] uppercase tracking-[0.06em] text-[var(--mk-muted)]">You pay</p>
              <p className="mt-1 text-[0.95rem] text-[var(--mk-ink-2)]">{storage} of storage</p>
            </div>
            <p className="text-right" aria-live="polite">
              <span className="text-[3.2rem] font-extrabold leading-none tracking-[-0.04em]">{dollars(total)}</span>
              <span className="ml-1 text-[var(--mk-muted)]">a month</span>
            </p>
          </div>
          <Link href="/signup" className="mk-btn mk-btn-dark mt-6 w-full">
            Start free, upgrade when you are ready
          </Link>
        </div>
      </div>

      <div className="order-1 lg:order-2">
        {mode !== "static" ? (
          <div ref={hostRef} className="relative h-[380px] w-full cursor-grab select-none sm:h-[460px]" style={{ touchAction: "pan-y" }}>
            {mode === "pending" && <StackPlaceholder extra={extra} />}
          </div>
        ) : (
          <StackPlaceholder extra={extra} />
        )}
      </div>
    </div>
  );
}

/** A flat drawing of the tower for reduced motion and no-WebGL. */
function StackPlaceholder({ extra }: { extra: number }) {
  return (
    <div className="flex h-[380px] flex-col-reverse items-center justify-start sm:h-[460px]" aria-hidden="true">
      <div className="flex h-16 w-[min(70%,300px)] items-center justify-between border-2 border-[var(--mk-ink)] bg-white px-4">
        <span className="text-xl font-extrabold">{PLAN_STORAGE_LABEL}</span>
        <span className="font-mono text-[11px] text-[var(--mk-muted)]">IN THE PLAN</span>
      </div>
      {Array.from({ length: extra }, (_, i) => (
        <div key={i} className="mb-1 flex h-7 w-[min(68%,292px)] items-center justify-between border-2 border-[var(--mk-accent)] bg-white px-3">
          <span className="text-sm font-extrabold text-[var(--mk-accent-deep)]">+1 TB</span>
          <span className="font-mono text-[10px] text-[var(--mk-muted)]">$12/MO</span>
        </div>
      ))}
    </div>
  );
}

/** The two plans as cards that tilt toward the pointer. */
export function PlanCards() {
  return (
    <div className="grid gap-5 md:grid-cols-2">
      {PUBLIC_PLANS.map((plan) => (
        <TiltCard key={plan.id} highlight={!!plan.highlight}>
          <div className="flex items-baseline justify-between">
            <h3 className="mk-h3">{plan.name}</h3>
            {plan.highlight && <span className="font-mono text-[11px] uppercase tracking-[0.06em] text-[var(--mk-accent-deep)]">Everything included</span>}
          </div>
          <p className="mt-4">
            <span className="text-[3rem] font-extrabold leading-none tracking-[-0.04em]">{plan.price}</span>
            <span className="ml-2 text-[var(--mk-muted)]">{plan.per}</span>
          </p>
          <p className="mt-3 text-[var(--mk-ink-2)]">{plan.blurb}</p>
          <ul className="mt-5 space-y-2.5 text-[0.95rem]">
            {plan.features.map((f) => (
              <li key={f} className="flex gap-2.5">
                <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke={plan.highlight ? "var(--mk-accent)" : "currentColor"} strokeWidth="2.2" className="mt-[3px] shrink-0">
                  <path d="M5 12.5l4.5 4.5L19 7.5" />
                </svg>
                <span>{f}</span>
              </li>
            ))}
          </ul>
          <Link href="/signup" className={`mk-btn mt-7 w-full ${plan.highlight ? "mk-btn-dark" : "mk-btn-ghost"}`}>
            {plan.cta}
          </Link>
        </TiltCard>
      ))}
    </div>
  );
}

function TiltCard({ children, highlight }: { children: React.ReactNode; highlight: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  const onMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.pointerType !== "mouse" || !ref.current) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const b = ref.current.getBoundingClientRect();
    const x = (e.clientX - b.left) / b.width - 0.5;
    const y = (e.clientY - b.top) / b.height - 0.5;
    ref.current.style.transform = `perspective(1000px) rotateX(${(-y * 6).toFixed(2)}deg) rotateY(${(x * 8).toFixed(2)}deg) translateZ(0)`;
  };
  const onLeave = () => {
    if (ref.current) ref.current.style.transform = "";
  };
  return (
    <div
      ref={ref}
      onPointerMove={onMove}
      onPointerLeave={onLeave}
      className={`rounded-[4px] bg-white p-6 transition-transform duration-300 ease-out will-change-transform sm:p-8 ${
        highlight ? "border-2 border-[var(--mk-ink)] shadow-[6px_6px_0_0_var(--mk-accent)]" : "border border-[var(--mk-line)]"
      }`}
    >
      {children}
    </div>
  );
}
