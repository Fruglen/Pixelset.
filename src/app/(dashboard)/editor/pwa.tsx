"use client";

// Pixora Editor as an installable app (E03 / D14).
//  - PwaSetup: adds the editor's manifest to editor pages only, registers the
//    editor service worker (scope /editor, offline shell + self update), opens
//    photos the operating system hands to the installed app (file handlers)
//    as local items, and keeps content clear of the window buttons when the
//    app runs with a custom title bar (window-controls-overlay).
//  - InstallButton: "Install app". Uses the browser's own install prompt where
//    there is one; on Safari it shows the two or three plain steps instead;
//    hidden once the editor runs as an installed app.

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { addLocalItems, getStore, setMode, subscribe, toast, type Mode } from "./editor-store";
import { filesFromHandles, openLocalFiles } from "./local-files";

export const EDITOR_MANIFEST = "/editor-manifest.webmanifest";
export const EDITOR_SW = "/editor-sw.js";
export const EDITOR_SCOPE = "/editor";

type BeforeInstallPromptEvent = Event & {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
};

type LaunchParams = { files?: ReadonlyArray<unknown>; targetURL?: string };
type LaunchWindow = Window & { launchQueue?: { setConsumer(fn: (p: LaunchParams) => void): void } };

// ------------------------------------------------ install state (shared)

let deferredPrompt: BeforeInstallPromptEvent | null = null;
let installedNow = false;
let captureStarted = false;
const installListeners = new Set<() => void>();
let installVersion = 0;

function notifyInstall() {
  installVersion++;
  installListeners.forEach((l) => l());
}

/** Catch the browser's install prompt as early as possible (it fires once). */
function startInstallCapture() {
  if (captureStarted || typeof window === "undefined") return;
  captureStarted = true;
  window.addEventListener("beforeinstallprompt", (e) => {
    e.preventDefault();
    deferredPrompt = e as BeforeInstallPromptEvent;
    notifyInstall();
  });
  window.addEventListener("appinstalled", () => {
    installedNow = true;
    deferredPrompt = null;
    notifyInstall();
  });
}
// Start at import time on the client so a prompt fired before mount is kept.
if (typeof window !== "undefined") startInstallCapture();

/** True when the editor runs as an installed app (its own window). */
export function runningInstalled(): boolean {
  if (typeof window === "undefined") return false;
  const mq = (q: string) => window.matchMedia?.(q).matches;
  return (
    !!mq("(display-mode: standalone)") ||
    !!mq("(display-mode: window-controls-overlay)") ||
    !!mq("(display-mode: minimal-ui)") ||
    (window.navigator as { standalone?: boolean }).standalone === true
  );
}

type SafariKind = "ios" | "mac" | null;
function safariKind(): SafariKind {
  if (typeof navigator === "undefined") return null;
  const ua = navigator.userAgent;
  const ipadAsMac = /Macintosh/.test(ua) && navigator.maxTouchPoints > 1;
  if (/iPhone|iPad|iPod/.test(ua) || ipadAsMac) return "ios";
  const safari = /Safari/.test(ua) && /AppleWebKit/.test(ua) && !/Chrome|Chromium|Edg|OPR|Firefox/.test(ua);
  if (safari && /Macintosh/.test(ua)) return "mac";
  return null;
}

function useInstallVersion() {
  return useSyncExternalStore(
    (l) => {
      installListeners.add(l);
      return () => {
        installListeners.delete(l);
      };
    },
    () => installVersion,
    () => 0
  );
}

// --------------------------------------------------------- InstallButton

export function InstallButton({ className = "", compact = false }: { className?: string; compact?: boolean }) {
  useInstallVersion();
  const [mounted, setMounted] = useState(false);
  const [standalone, setStandalone] = useState(false);
  const [steps, setSteps] = useState(false);
  const [safari, setSafari] = useState<SafariKind>(null);
  const wrap = useRef<HTMLDivElement>(null);

  useEffect(() => {
    startInstallCapture();
    setMounted(true);
    setStandalone(runningInstalled());
    setSafari(safariKind());
    const mq = window.matchMedia?.("(display-mode: standalone)");
    const onChange = () => setStandalone(runningInstalled());
    mq?.addEventListener?.("change", onChange);
    return () => mq?.removeEventListener?.("change", onChange);
  }, []);

  useEffect(() => {
    if (!steps) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setSteps(false);
    const onDown = (e: PointerEvent) => {
      if (wrap.current && !wrap.current.contains(e.target as Node)) setSteps(false);
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener("pointerdown", onDown);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("pointerdown", onDown);
    };
  }, [steps]);

  if (!mounted || standalone || installedNow) return null;
  const canPrompt = !!deferredPrompt;
  if (!canPrompt && !safari) return null; // browser cannot install (or is not ready yet)

  async function install() {
    const p = deferredPrompt;
    if (!p) {
      setSteps((v) => !v);
      return;
    }
    try {
      await p.prompt();
      const choice = await p.userChoice.catch(() => ({ outcome: "dismissed" as const }));
      if (choice.outcome === "accepted") {
        installedNow = true;
        toast("Pixora Editor is installed. Open it from your apps.");
      }
    } catch {
      /* prompt can only be used once */
    }
    deferredPrompt = null;
    notifyInstall();
  }

  return (
    <div ref={wrap} className={`relative inline-block ${className}`}>
      <button
        type="button"
        onClick={install}
        aria-label="Install Pixora Editor"
        aria-expanded={canPrompt ? undefined : steps}
        title="Install Pixora Editor"
        className={compact ? "inline-flex h-11 w-11 items-center justify-center rounded text-ink hover:bg-neutral-100" : "btn-secondary h-11"}
      >
        <svg aria-hidden width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <rect x="3" y="4" width="18" height="14" rx="1" />
          <path d="M12 7v7M9 11l3 3 3-3M8 21h8" />
        </svg>
        {!compact && <span>Install app</span>}
      </button>
      {steps && safari && (
        <div
          role="dialog"
          aria-label="How to install Pixora Editor"
          className="fixed inset-x-0 bottom-0 z-50 border-t border-neutral-200 bg-white p-5 pb-[calc(20px+env(safe-area-inset-bottom))] shadow-lift sm:absolute sm:inset-x-auto sm:bottom-auto sm:right-0 sm:top-full sm:mt-2 sm:w-80 sm:rounded sm:border"
        >
          <div className="flex items-start justify-between gap-3">
            <p className="sheet-label">Install Pixora Editor</p>
            <button type="button" onClick={() => setSteps(false)} aria-label="Close" className="-mr-3 -mt-3 inline-flex h-11 w-11 items-center justify-center text-neutral-500 hover:text-ink">
              <svg aria-hidden width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M6 6l12 12M18 6L6 18" /></svg>
            </button>
          </div>
          {safari === "ios" ? (
            <ol className="mt-2 list-decimal space-y-1.5 pl-5 text-sm text-ink">
              <li>Tap the <b>Share</b> button in Safari.</li>
              <li>Choose <b>Add to Home Screen</b>.</li>
              <li>Tap <b>Add</b>.</li>
            </ol>
          ) : (
            <ol className="mt-2 list-decimal space-y-1.5 pl-5 text-sm text-ink">
              <li>In the menu bar, choose <b>File &gt; Add to Dock</b>.</li>
              <li>Click <b>Add</b>.</li>
            </ol>
          )}
          <p className="mt-3 text-sm text-neutral-600">The editor then opens in its own window, like any app.</p>
        </div>
      )}
    </div>
  );
}

// -------------------------------------------------------------- PwaSetup

function ensureHeadTag(tag: "link" | "meta", attrs: Record<string, string>, id: string): HTMLElement {
  let el = document.getElementById(id);
  if (!el) {
    el = document.createElement(tag);
    el.id = id;
    Object.keys(attrs).forEach((k) => el!.setAttribute(k, attrs[k]));
    document.head.appendChild(el);
  }
  return el;
}

const MODES: Mode[] = ["cull", "edit", "deliver"];

/** Open files handed over by the OS; put them back once if a project load replaced them. */
async function openLaunchedFiles(handles: ReadonlyArray<unknown>) {
  const files = await filesFromHandles(handles);
  if (!files.length) return;
  const res = await openLocalFiles(files);
  if (res.items.length) {
    toast(`Opened ${res.items.length} photo${res.items.length === 1 ? "" : "s"} from your computer`);
    const ids = res.items.map((i) => i.photo.id);
    let done = false;
    const stop = subscribe(() => {
      if (done) return;
      const have = getStore().items.some((i) => ids.includes(i.photo.id));
      if (!have) {
        done = true;
        stop();
        addLocalItems(res.items);
      }
    });
    setTimeout(() => {
      if (!done) {
        done = true;
        stop();
      }
    }, 8000);
  }
  if (res.errors.length) setTimeout(() => toast(res.errors[0]), res.items.length ? 3600 : 0);
}

export function PwaSetup() {
  useEffect(() => {
    startInstallCapture();

    // Manifest for editor pages only (the rest of Pixora keeps its own).
    // If a site-wide manifest is ever added, point it at the editor's while an
    // editor page is open (browsers read the first manifest link) and put it back after.
    const other = document.querySelector<HTMLLinkElement>('link[rel="manifest"]:not(#pixora-editor-manifest)');
    const otherHref = other?.getAttribute("href") ?? null;
    const added: HTMLElement[] = [];
    if (other) other.setAttribute("href", EDITOR_MANIFEST);
    else added.push(ensureHeadTag("link", { rel: "manifest", href: EDITOR_MANIFEST }, "pixora-editor-manifest"));
    added.push(ensureHeadTag("meta", { name: "apple-mobile-web-app-capable", content: "yes" }, "pixora-editor-apple-capable"));
    added.push(ensureHeadTag("meta", { name: "mobile-web-app-capable", content: "yes" }, "pixora-editor-capable"));
    added.push(ensureHeadTag("meta", { name: "apple-mobile-web-app-title", content: "Pixora Editor" }, "pixora-editor-apple-title"));

    // Shortcuts open /editor?mode=cull|edit|deliver.
    const params = new URLSearchParams(window.location.search);
    const m = params.get("mode") as Mode | null;
    if (m && MODES.includes(m)) setMode(m);

    // Service worker: offline shell and automatic updates. Production builds
    // only (the dev server rebuilds files in place); ?sw=1 forces it.
    let timer: ReturnType<typeof setInterval> | null = null;
    let onVisible: (() => void) | null = null;
    const wantSw = process.env.NODE_ENV === "production" || params.get("sw") === "1";
    if (wantSw && "serviceWorker" in navigator && window.isSecureContext) {
      navigator.serviceWorker
        .register(EDITOR_SW, { scope: EDITOR_SCOPE })
        .then((reg) => {
          const check = () => reg.update().catch(() => undefined);
          timer = setInterval(check, 30 * 60 * 1000);
          onVisible = () => {
            if (document.visibilityState === "visible") check();
          };
          document.addEventListener("visibilitychange", onVisible);
        })
        .catch(() => undefined);
    }

    // Files opened with the installed app (double click, "Open with").
    const lw = window as LaunchWindow;
    if (lw.launchQueue && typeof lw.launchQueue.setConsumer === "function") {
      lw.launchQueue.setConsumer((p) => {
        if (p && p.files && p.files.length) void openLaunchedFiles(p.files);
      });
    }

    return () => {
      added.forEach((el) => el.remove());
      if (other && otherHref !== null) other.setAttribute("href", otherHref);
      if (timer) clearInterval(timer);
      if (onVisible) document.removeEventListener("visibilitychange", onVisible);
    };
  }, []);

  // With a custom title bar (window-controls-overlay) keep the page below the
  // title bar area and let that strip drag the window.
  return (
    <>
      <style
        dangerouslySetInnerHTML={{
          __html:
            "@media (display-mode: window-controls-overlay){body{padding-top:env(titlebar-area-height,0px)}.px-editor-titlebar{display:flex}}" +
            ".px-editor-titlebar{display:none;position:fixed;top:0;left:env(titlebar-area-x,0);width:env(titlebar-area-width,100%);height:env(titlebar-area-height,0px);-webkit-app-region:drag;app-region:drag;align-items:center;padding:0 12px;z-index:60}",
        }}
      />
      <div className="px-editor-titlebar border-b border-neutral-200 bg-white" aria-hidden>
        <span className="frame-meta">Pixora Editor</span>
      </div>
    </>
  );
}

export default PwaSetup;
