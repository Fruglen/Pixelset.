"use client";

// "Open from device": edit photos straight from the computer or phone, with
// no upload. JPEG, PNG, HEIC (where the browser reads it), TIFF (Safari) and
// camera RAW (embedded preview). Edits are kept on this device and come back
// when the same file is opened again. See local-files.ts.

import { useEffect, useRef, useState } from "react";
import { toast } from "./editor-store";
import { LOCAL_ACCEPT, canPickFiles, canPickFolder, fileKind, openLocalFiles, pickFilesWithPicker, pickFolderWithPicker } from "./local-files";

export { openLocalFiles } from "./local-files";

export interface OpenLocalProps {
  className?: string;
  /** Icon-only button (toolbars). */
  compact?: boolean;
  /** Hide the "Open folder" button. */
  noFolder?: boolean;
  onOpened?: (count: number) => void;
}

export function OpenLocal({ className = "", compact = false, noFolder = false, onOpened }: OpenLocalProps) {
  const fileInput = useRef<HTMLInputElement>(null);
  const folderInput = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState<{ done: number; total: number } | null>(null);
  const [errors, setErrors] = useState<string[]>([]);
  const [folderOk, setFolderOk] = useState(false);

  useEffect(() => {
    const ios = /iPhone|iPad|iPod/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
    setFolderOk(!ios && (canPickFolder() || "webkitdirectory" in document.createElement("input")));
  }, []);

  async function open(files: File[]) {
    const photos = files.filter((f) => fileKind(f.name, f.type));
    if (!files.length) return;
    if (!photos.length) {
      setErrors(["No photos the editor can open were in that selection."]);
      return;
    }
    setErrors([]);
    setBusy({ done: 0, total: photos.length });
    try {
      const res = await openLocalFiles(photos, { onProgress: (done, total) => setBusy({ done, total }) });
      setErrors(res.errors);
      if (res.items.length) {
        toast(`Opened ${res.items.length} photo${res.items.length === 1 ? "" : "s"} from this device`);
        onOpened?.(res.items.length);
      } else if (!res.errors.length) {
        toast("Those photos are already open");
      }
    } finally {
      setBusy(null);
    }
  }

  async function chooseFiles() {
    if (busy) return;
    if (canPickFiles()) {
      const files = await pickFilesWithPicker();
      if (files.length) await open(files);
      return;
    }
    fileInput.current?.click();
  }

  async function chooseFolder() {
    if (busy) return;
    if (canPickFolder()) {
      const files = await pickFolderWithPicker();
      if (files.length) await open(files);
      return;
    }
    folderInput.current?.click();
  }

  const fromInput = (e: React.ChangeEvent<HTMLInputElement>) => {
    const list = e.target.files ? Array.from(e.target.files) : [];
    e.target.value = "";
    void open(list);
  };

  return (
    <div className={`relative ${className}`}>
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={chooseFiles}
          disabled={!!busy}
          aria-label="Open photos from this device"
          title="Open photos from this device (no upload)"
          className={compact ? "inline-flex h-11 w-11 items-center justify-center rounded text-ink hover:bg-neutral-100 disabled:opacity-50" : "btn-secondary h-11"}
        >
          <svg aria-hidden width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M3 7a1 1 0 0 1 1-1h5l2 2h9a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1z" />
            <path d="M12 11v5M9.5 13.5 12 11l2.5 2.5" />
          </svg>
          {!compact && <span>{busy ? `Reading ${Math.min(busy.done + 1, busy.total)} of ${busy.total}` : "Open from device"}</span>}
        </button>
        {!compact && !noFolder && folderOk && (
          <button type="button" onClick={chooseFolder} disabled={!!busy} className="inline-flex h-11 items-center rounded px-3 text-sm font-bold text-ink hover:bg-neutral-100 disabled:opacity-50">
            Open folder
          </button>
        )}
      </div>
      {compact && busy && (
        <p className="frame-meta mt-1" aria-live="polite">
          {Math.min(busy.done + 1, busy.total)} / {busy.total}
        </p>
      )}
      <input ref={fileInput} type="file" multiple accept={LOCAL_ACCEPT} className="hidden" onChange={fromInput} data-testid="open-local-input" />
      <input
        ref={folderInput}
        type="file"
        multiple
        className="hidden"
        onChange={fromInput}
        {...({ webkitdirectory: "", directory: "" } as Record<string, string>)}
      />
      {errors.length > 0 && (
        <div role="alert" className="card absolute left-0 top-full z-40 mt-2 w-[min(22rem,calc(100vw-2rem))] p-3 shadow-lift">
          <div className="flex items-start justify-between gap-2">
            <p className="sheet-label is-alert">Some files didn&rsquo;t open</p>
            <button type="button" onClick={() => setErrors([])} aria-label="Close" className="-mr-2 -mt-2 inline-flex h-11 w-11 items-center justify-center text-neutral-500 hover:text-ink">
              <svg aria-hidden width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M6 6l12 12M18 6L6 18" /></svg>
            </button>
          </div>
          <ul className="mt-1 space-y-1 text-sm text-ink">
            {errors.slice(0, 4).map((e, i) => (
              <li key={i}>{e}</li>
            ))}
          </ul>
          {errors.length > 4 && <p className="mt-1 text-sm text-neutral-600">And {errors.length - 4} more.</p>}
        </div>
      )}
    </div>
  );
}

export default OpenLocal;
