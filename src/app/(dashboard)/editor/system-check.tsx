"use client";

// E04 "System requirements", the web version: a Device check that tells the
// photographer, in plain words, what this device and browser can do for the
// editor, and one line on whether it is ready for full-size editing.

import { useEffect, useState } from "react";
import Link from "next/link";
import { heicLikelySupported } from "./local-files";
import { runningInstalled } from "./pwa";

export interface DeviceReport {
  worker: boolean;
  offscreenCanvas: boolean;
  webgl2: boolean;
  maxTexture: number | null;
  webgpu: boolean | null; // null: browser has no WebGPU at all
  memoryGb: number | null; // Chromium only, capped at 8 by the browser
  cores: number | null;
  quotaBytes: number | null;
  usageBytes: number | null;
  persisted: boolean | null;
  openFolders: boolean;
  saveFiles: boolean;
  install: "installed" | "prompt" | "safari" | "no";
  heic: boolean;
  phone: boolean;
}

export type Verdict = { ready: boolean; line: string };

/** One line verdict from a report (pure, unit testable). */
export function deviceVerdict(r: DeviceReport): Verdict {
  const gpu = r.webgl2 || r.webgpu === true;
  const memOk = r.memoryGb === null ? !r.phone : r.memoryGb >= 8;
  const coresOk = r.cores === null ? !r.phone : r.cores >= 4;
  const ready = r.worker && r.offscreenCanvas && gpu && memOk && coresOk && !r.phone;
  return ready ? { ready, line: "Ready for full-size editing" } : { ready, line: "Works; large exports may be slow" };
}

function withTimeout<T>(p: Promise<T>, ms: number, fallback: T): Promise<T> {
  return Promise.race([p, new Promise<T>((res) => setTimeout(() => res(fallback), ms))]).catch(() => fallback);
}

export async function runDeviceCheck(): Promise<DeviceReport> {
  const nav = navigator as Navigator & { deviceMemory?: number; gpu?: { requestAdapter(): Promise<unknown> } };
  const w = window as Window & { showDirectoryPicker?: unknown; showSaveFilePicker?: unknown; OffscreenCanvas?: unknown };

  let offscreen = false;
  try {
    if (typeof OffscreenCanvas !== "undefined") {
      const oc = new OffscreenCanvas(4, 4);
      offscreen = !!oc.getContext("2d");
    }
  } catch {}

  let webgl2 = false;
  let maxTexture: number | null = null;
  try {
    const c = document.createElement("canvas");
    const gl = c.getContext("webgl2");
    if (gl) {
      webgl2 = true;
      maxTexture = gl.getParameter(gl.MAX_TEXTURE_SIZE) as number;
      gl.getExtension("WEBGL_lose_context")?.loseContext();
    }
  } catch {}

  let webgpu: boolean | null = null;
  if (nav.gpu && typeof nav.gpu.requestAdapter === "function") {
    webgpu = await withTimeout(nav.gpu.requestAdapter().then((a) => !!a), 2500, false);
  }

  let quotaBytes: number | null = null;
  let usageBytes: number | null = null;
  let persisted: boolean | null = null;
  try {
    if (nav.storage?.estimate) {
      const est = await withTimeout(nav.storage.estimate(), 2500, {} as StorageEstimate);
      quotaBytes = typeof est.quota === "number" ? est.quota : null;
      usageBytes = typeof est.usage === "number" ? est.usage : null;
    }
    if (nav.storage?.persisted) persisted = await withTimeout(nav.storage.persisted(), 1500, null as boolean | null);
  } catch {}

  const ua = nav.userAgent;
  const phone = /iPhone|iPod|Android.+Mobile|Mobile Safari/.test(ua) && !/iPad/.test(ua);
  const safari = /AppleWebKit/.test(ua) && /Safari/.test(ua) && !/Chrome|Chromium|Edg|OPR|Firefox|CriOS|FxiOS/.test(ua);
  const install: DeviceReport["install"] = runningInstalled()
    ? "installed"
    : "onbeforeinstallprompt" in window
      ? "prompt"
      : safari || /iPhone|iPad|iPod/.test(ua)
        ? "safari"
        : "no";

  return {
    worker: typeof Worker !== "undefined",
    offscreenCanvas: offscreen,
    webgl2,
    maxTexture,
    webgpu,
    memoryGb: typeof nav.deviceMemory === "number" ? nav.deviceMemory : null,
    cores: typeof nav.hardwareConcurrency === "number" && nav.hardwareConcurrency > 0 ? nav.hardwareConcurrency : null,
    quotaBytes,
    usageBytes,
    persisted,
    openFolders: typeof w.showDirectoryPicker === "function",
    saveFiles: typeof w.showSaveFilePicker === "function",
    install,
    heic: heicLikelySupported(),
    phone,
  };
}

function gb(bytes: number): string {
  const g = bytes / 1024 ** 3;
  return g >= 10 ? `${Math.round(g)} GB` : g >= 1 ? `${g.toFixed(1)} GB` : `${Math.round(bytes / 1024 ** 2)} MB`;
}

type Tone = "ok" | "warn" | "off";
interface Row {
  label: string;
  value: string;
  tone: Tone;
}

export function reportRows(r: DeviceReport): Row[] {
  const rows: Row[] = [];
  rows.push({
    label: "Background processing",
    value: r.worker && r.offscreenCanvas ? "Yes: edits render without freezing the screen" : r.worker ? "Partly: some work runs on the main screen" : "No: the screen may pause while photos render",
    tone: r.worker && r.offscreenCanvas ? "ok" : "warn",
  });
  const gpu = r.webgpu ? "WebGPU and WebGL 2" : r.webgl2 ? "WebGL 2" : "";
  rows.push({
    label: "Graphics",
    value: gpu ? `${gpu}${r.maxTexture ? ` (up to ${r.maxTexture} px)` : ""}` : "No graphics acceleration in this browser",
    tone: gpu ? "ok" : "warn",
  });
  rows.push({
    label: "Memory",
    value:
      r.memoryGb === null
        ? "This browser doesn't say"
        : r.memoryGb >= 8
          ? "8 GB or more"
          : `About ${r.memoryGb} GB (8 GB recommended for 45 MP RAW)`,
    tone: r.memoryGb === null ? "off" : r.memoryGb >= 8 ? "ok" : "warn",
  });
  rows.push({
    label: "Processor",
    value: r.cores === null ? "This browser doesn't say" : `${r.cores} core${r.cores === 1 ? "" : "s"}`,
    tone: r.cores === null ? "off" : r.cores >= 4 ? "ok" : "warn",
  });
  rows.push({
    label: "Space for the editor",
    value:
      r.quotaBytes === null
        ? "This browser doesn't say"
        : `${gb(Math.max(0, r.quotaBytes - (r.usageBytes ?? 0)))} free${r.persisted ? ", kept safe" : ""}`,
    tone: r.quotaBytes === null ? "off" : r.quotaBytes - (r.usageBytes ?? 0) > 1024 ** 3 ? "ok" : "warn",
  });
  rows.push({
    label: "Open and save folders",
    value: r.openFolders ? (r.saveFiles ? "Yes: open folders and save into them" : "Open folders: yes") : "Pick files one batch at a time; exports go to Downloads",
    tone: r.openFolders ? "ok" : "off",
  });
  rows.push({
    label: "Install as an app",
    value:
      r.install === "installed"
        ? "Installed: you're using the app"
        : r.install === "prompt"
          ? "Yes: use Install app"
          : r.install === "safari"
            ? r.phone || /iPhone|iPad/.test(typeof navigator !== "undefined" ? navigator.userAgent : "")
              ? "Yes: Share > Add to Home Screen"
              : "Yes: File > Add to Dock"
            : "Not in this browser (use Chrome, Edge or Safari)",
    tone: r.install === "no" ? "off" : "ok",
  });
  rows.push({
    label: "HEIC photos (iPhone)",
    value: r.heic ? "Opens straight from the device" : "Not in this browser: open HEIC in Safari, or upload them",
    tone: r.heic ? "ok" : "off",
  });
  return rows;
}

const TONE_DOT: Record<Tone, string> = { ok: "bg-ok-600", warn: "bg-amber-500", off: "bg-neutral-300" };

/** The Device check panel: runs the check on mount and lists the results. */
export function DeviceCheck({ showHelpLink = true }: { showHelpLink?: boolean }) {
  const [report, setReport] = useState<DeviceReport | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let alive = true;
    runDeviceCheck()
      .then((r) => alive && setReport(r))
      .catch(() => alive && setFailed(true));
    return () => {
      alive = false;
    };
  }, []);

  if (failed) return <p className="text-sm text-neutral-600">The device check could not run in this browser.</p>;
  if (!report)
    return (
      <p className="frame-meta" aria-live="polite">
        Checking this device…
      </p>
    );

  const v = deviceVerdict(report);
  return (
    <div>
      <p className={`font-bold text-base ${v.ready ? "text-ok-700" : "text-ink"}`} data-testid="device-verdict">
        {v.line}
      </p>
      {report.phone && <p className="mt-1 text-sm text-neutral-600">Phones are great for culling and quick edits. Use a computer for big batches and full-size exports.</p>}
      <ul className="mt-3 border-t border-neutral-200">
        {reportRows(report).map((row) => (
          <li key={row.label} className="flex min-h-[44px] items-start gap-3 border-b border-neutral-200 py-2.5">
            <span aria-hidden className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${TONE_DOT[row.tone]}`} />
            <span className="w-36 shrink-0 text-sm font-bold text-ink">{row.label}</span>
            <span className="text-sm text-neutral-600">{row.value}</span>
          </li>
        ))}
      </ul>
      {showHelpLink && (
        <p className="mt-3 text-sm">
          <Link href="/editor/requirements" className="font-bold text-ink underline underline-offset-2">
            What the editor needs
          </Link>
        </p>
      )}
    </div>
  );
}

/** A "Device check" button that opens the panel in a dialog (bottom sheet on phones). */
export function DeviceCheckButton({ className = "", compact = false }: { className?: string; compact?: boolean }) {
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label="Device check"
        title="Device check"
        className={compact ? `inline-flex h-11 w-11 items-center justify-center rounded text-ink hover:bg-neutral-100 ${className}` : `btn-secondary h-11 ${className}`}
      >
        <svg aria-hidden width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <rect x="2" y="4" width="20" height="13" rx="1" />
          <path d="M8 21h8M12 17v4M7.5 10.5l3 3 6-6" />
        </svg>
        {!compact && <span>Device check</span>}
      </button>
      {open && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-ink/40 sm:items-center" onClick={() => setOpen(false)}>
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Device check"
            className="max-h-[90vh] w-full overflow-y-auto bg-white p-5 pb-[calc(20px+env(safe-area-inset-bottom))] shadow-lift sm:max-w-lg sm:rounded"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mb-3 flex items-start justify-between gap-3">
              <h2 className="font-display text-[22px]">Device check</h2>
              <button type="button" onClick={() => setOpen(false)} aria-label="Close" className="-mr-3 -mt-2 inline-flex h-11 w-11 items-center justify-center text-neutral-500 hover:text-ink">
                <svg aria-hidden width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M6 6l12 12M18 6L6 18" /></svg>
              </button>
            </div>
            <DeviceCheck />
          </div>
        </div>
      )}
    </>
  );
}

export default DeviceCheckButton;
