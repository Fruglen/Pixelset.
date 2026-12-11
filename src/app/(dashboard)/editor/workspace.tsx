"use client";

// Pixora Photo Editor: the workspace shell. One screen with three modes
// (Cull, Edit, Deliver) over one project (a gallery). It loads the saved
// editor state for the project, keeps it in the shared store and saves
// changes in the background every 2 seconds and when the page is hidden.

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import {
  blankState,
  flushDirty,
  getStore,
  loadItems,
  setMode,
  setStore,
  useEditorStore,
  type EditorItem,
  type EditorPhotoInfo,
  type EditorState,
  type Mode,
  type Project,
} from "./editor-store";
import CullView from "./cull-view";
import DeliverView from "./deliver-view";
import EditView from "./edit-view";
import { InstallButton, PwaSetup } from "./pwa";
import { OpenLocal } from "./open-local";

const MODES: { id: Mode; label: string }[] = [
  { id: "cull", label: "Cull" },
  { id: "edit", label: "Edit" },
  { id: "deliver", label: "Deliver" },
];

const MODE_KEY = "pixora-editor-mode";
const SAVE_EVERY_MS = 2000;
/** fetch keepalive bodies are limited to 64 KB. */
const KEEPALIVE_BYTES = 60000;

/** Last-chance save when the page goes away: as many dirty states as fit in a keepalive request. */
function flushOnExit() {
  const s = getStore();
  if (!s.projectId || !s.dirty.length) return;
  const byId: Record<string, EditorState> = {};
  for (let i = 0; i < s.items.length; i++) byId[s.items[i].photo.id] = s.items[i].state;
  const updates: EditorState[] = [];
  let size = 100;
  for (let i = 0; i < s.dirty.length && updates.length < 500; i++) {
    const st = byId[s.dirty[i]];
    if (!st) continue;
    const len = JSON.stringify(st).length + 1;
    if (size + len > KEEPALIVE_BYTES) break;
    size += len;
    updates.push(st);
  }
  if (!updates.length) return;
  try {
    fetch("/api/editor/state", {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ collectionId: s.projectId, updates }),
      keepalive: true,
    }).catch(() => null);
  } catch {
    // Nothing more we can do while the page closes.
  }
}

export default function Workspace({
  projects,
  destinations,
  projectId,
  photos,
  aiConnected,
}: {
  projects: Project[];
  destinations: Project[];
  projectId: string | null;
  photos: EditorPhotoInfo[];
  aiConnected: boolean;
}) {
  const router = useRouter();
  const mode = useEditorStore((s) => s.mode);
  const saving = useEditorStore((s) => s.saving);
  const dirtyCount = useEditorStore((s) => s.dirty.length);
  const toastMsg = useEditorStore((s) => s.toast);
  const itemCount = useEditorStore((s) => s.items.length);
  const [loaded, setLoaded] = useState(false);
  const [ready, setReady] = useState(false);
  const [loadError, setLoadError] = useState("");
  const [saveFailed, setSaveFailed] = useState(false);
  const [switching, setSwitching] = useState(false);
  const projectRef = useRef(projectId);

  const project = projects.find((p) => p.id === projectId) ?? null;

  // Load the photos into the store, then merge the saved editor state.
  useEffect(() => {
    projectRef.current = projectId;
    const items: EditorItem[] = photos.map((photo) => ({ photo, state: blankState(photo.id) }));
    // Photos opened from the device (no upload) stay open across a reload of the project.
    const locals = getStore().items.filter((it) => it.photo.local);
    loadItems(projectId, items.concat(locals));
    setStore({ projects });
    setReady(true);
    try {
      const m = window.localStorage.getItem(MODE_KEY) as Mode | null;
      if (m === "cull" || m === "edit" || m === "deliver") setMode(m);
    } catch {
      // Private browsing: start in Cull.
    }
    if (!projectId) {
      setLoaded(true);
      return;
    }
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch(`/api/editor/state?collectionId=${encodeURIComponent(projectId)}`, { cache: "no-store" });
        if (!res.ok) throw new Error(String(res.status));
        const json = (await res.json()) as { photos?: EditorState[] };
        if (cancelled || projectRef.current !== projectId) return;
        const saved: Record<string, EditorState> = {};
        const rows = Array.isArray(json.photos) ? json.photos : [];
        for (let i = 0; i < rows.length; i++) if (rows[i] && rows[i].photoId) saved[rows[i].photoId] = rows[i];
        // Changes made while loading win over the saved copy.
        setStore((s) => ({
          items: s.items.map((it) => {
            const row = saved[it.photo.id];
            if (!row || s.dirty.includes(it.photo.id)) return it;
            return { ...it, state: { ...blankState(it.photo.id), ...row } };
          }),
        }));
        setLoadError("");
      } catch {
        if (!cancelled) setLoadError("Could not load your saved flags and edits. Changes you make now will still be saved.");
      } finally {
        if (!cancelled) setLoaded(true);
      }
    })();
    return () => {
      cancelled = true;
    };
    // photos is stable per project (the page re-mounts the workspace on a project change).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projectId]);

  // Background save.
  useEffect(() => {
    const tick = async () => {
      const s = getStore();
      if (!s.dirty.length || s.saving) return;
      const ok = await flushDirty();
      setSaveFailed(!ok);
    };
    const timer = window.setInterval(tick, SAVE_EVERY_MS);
    const onHide = () => {
      if (document.visibilityState === "hidden") flushOnExit();
    };
    const onPageHide = () => flushOnExit();
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      const s = getStore();
      if (s.dirty.length || s.saving) {
        flushOnExit();
        e.preventDefault();
        e.returnValue = "";
      }
    };
    document.addEventListener("visibilitychange", onHide);
    window.addEventListener("pagehide", onPageHide);
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => {
      // Leaving the editor inside the app (a link, Pro mode): save what is left.
      void flushDirty();
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onHide);
      window.removeEventListener("pagehide", onPageHide);
      window.removeEventListener("beforeunload", onBeforeUnload);
    };
  }, []);

  function chooseMode(m: Mode) {
    setMode(m);
    try {
      window.localStorage.setItem(MODE_KEY, m);
    } catch {
      // ignore
    }
  }

  async function switchProject(id: string) {
    if (!id || id === projectId) return;
    setSwitching(true);
    await flushDirty();
    router.push(`/editor?project=${encodeURIComponent(id)}`);
  }

  const status = saveFailed ? "Not saved, retrying" : saving || dirtyCount > 0 ? "Saving..." : loaded ? "Saved" : "Loading...";

  return (
    <div className="fixed inset-0 z-40 flex flex-col bg-white text-ink">
      <PwaSetup />
      {/* Top bar */}
      <header className="shrink-0 border-b border-neutral-200 bg-white">
        <div className="flex h-14 items-center gap-1 px-1 md:gap-3 md:px-3">
          <Link
            href="/dashboard"
            className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded text-ink hover:bg-neutral-100"
            aria-label="Back to the dashboard"
            title="Back to the dashboard"
          >
            <svg width="20" height="20" viewBox="0 0 20 20" fill="none" aria-hidden="true">
              <path d="M12.5 4.5 7 10l5.5 5.5" stroke="currentColor" strokeWidth="1.8" strokeLinecap="square" />
            </svg>
          </Link>
          <div className="min-w-0 flex-1 md:flex-none md:w-72">
            <label htmlFor="editor-project" className="sr-only">
              Project
            </label>
            {projects.length ? (
              <select
                id="editor-project"
                className="input h-11 truncate pr-8 font-bold"
                value={projectId ?? ""}
                disabled={switching}
                onChange={(e) => switchProject(e.target.value)}
              >
                {projects.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} · {p.photoCount}
                  </option>
                ))}
              </select>
            ) : (
              <span className="font-bold">Photo Editor</span>
            )}
          </div>

          {/* Mode tabs (desktop: in the bar) */}
          <nav className="mx-auto hidden items-stretch gap-6 md:flex" aria-label="Editor mode">
            {MODES.map((m) => (
              <button
                key={m.id}
                type="button"
                onClick={() => chooseMode(m.id)}
                className={`h-14 px-1 text-sm ${mode === m.id ? "tab-active" : "tab-inactive"}`}
                aria-current={mode === m.id ? "page" : undefined}
              >
                {m.label}
              </button>
            ))}
          </nav>

          <div className="ml-auto flex shrink-0 items-center gap-1 md:ml-0 md:gap-2">
            <span
              className={`frame-meta hidden whitespace-nowrap sm:inline ${saveFailed ? "!text-amber-700" : ""}`}
              role="status"
              aria-live="polite"
            >
              {status}
            </span>
            <span
              className={`inline-block h-2 w-2 rounded-full sm:hidden ${saveFailed ? "bg-amber-500" : saving || dirtyCount ? "bg-neutral-400" : "bg-ok-600"}`}
              title={status}
              aria-label={status}
            />
            <OpenLocal compact />
            <InstallButton compact />
            <Link href="/editor?pro=1" className="inline-flex h-11 items-center whitespace-nowrap px-2 text-sm font-medium text-neutral-600 hover:text-ink">
              Pro mode
            </Link>
          </div>
        </div>
        {/* Mode tabs (phone: own row) */}
        <nav className="grid grid-cols-3 border-t border-neutral-200 md:hidden" aria-label="Editor mode">
          {MODES.map((m) => (
            <button
              key={m.id}
              type="button"
              onClick={() => chooseMode(m.id)}
              className={`h-11 text-sm ${mode === m.id ? "tab-active" : "tab-inactive"}`}
              aria-current={mode === m.id ? "page" : undefined}
            >
              {m.label}
            </button>
          ))}
        </nav>
        {loadError ? <p className="border-t border-amber-200 bg-amber-50 px-4 py-2 text-sm text-amber-800">{loadError}</p> : null}
      </header>

      {/* Mode content */}
      <main className="relative min-h-0 flex-1">
        {!ready ? (
          <div className="flex h-full items-center justify-center">
            <p className="frame-meta">Loading photos...</p>
          </div>
        ) : !project && !itemCount ? (
          <div className="mx-auto max-w-md px-5 py-16 text-center">
            <p className="sheet-label mb-3">No photos yet</p>
            <h1 className="font-display text-[28px] leading-tight">Upload a shoot to start editing</h1>
            <p className="mt-3 text-sm text-neutral-600">
              The editor works on the photos in your galleries. Add photos to a gallery, then come back here to cull, edit and deliver them.
            </p>
            <div className="mt-6 flex flex-col items-center gap-3">
              <Link href="/collections" className="btn-primary">
                Go to galleries
              </Link>
              <OpenLocal noFolder />
            </div>
          </div>
        ) : mode === "cull" ? (
          <CullView aiConnected={aiConnected} />
        ) : mode === "edit" ? (
          <EditView />
        ) : (
          <DeliverView project={project} destinations={destinations} />
        )}
      </main>

      {toastMsg ? (
        <div className="pointer-events-none fixed inset-x-0 bottom-24 z-50 flex justify-center px-4 md:bottom-8" role="status" aria-live="polite">
          <p className="max-w-md rounded bg-ink px-4 py-3 text-sm text-white shadow-lift">{toastMsg}</p>
        </div>
      ) : null}
    </div>
  );
}
