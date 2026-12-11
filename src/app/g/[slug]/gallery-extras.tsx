"use client";

import { useEffect, useState } from "react";

// Gallery build 2026-12-11: small client-gallery pieces kept out of the big
// gallery-view file: film speed + cast controls (G12), embedded videos (G15)
// and the timed sign-up pop-up (G112).

const SPEEDS = [0.5, 1, 1.25, 1.5, 2];

type CastVideo = HTMLVideoElement & {
  webkitShowPlaybackTargetPicker?: () => void;
  remote?: { prompt: () => Promise<void>; watchAvailability?: (cb: (available: boolean) => void) => Promise<number> };
};

/** Speed buttons and a cast button for the film player. */
export function PlayerControls({ videoRef, mediaKey }: { videoRef: React.RefObject<HTMLVideoElement | null>; mediaKey: string }) {
  const [speed, setSpeed] = useState(1);
  const [castKind, setCastKind] = useState<"" | "airplay" | "remote">("");
  const [castMsg, setCastMsg] = useState("");

  useEffect(() => {
    setSpeed(1);
    setCastMsg("");
    const v = videoRef.current as CastVideo | null;
    if (!v) return;
    v.playbackRate = 1;
    if (typeof v.webkitShowPlaybackTargetPicker === "function") setCastKind("airplay");
    else if (v.remote && typeof v.remote.prompt === "function") setCastKind("remote");
    else setCastKind("");
  }, [videoRef, mediaKey]);

  function pick(s: number) {
    setSpeed(s);
    if (videoRef.current) videoRef.current.playbackRate = s;
  }

  async function cast() {
    const v = videoRef.current as CastVideo | null;
    if (!v) return;
    setCastMsg("");
    try {
      if (castKind === "airplay") v.webkitShowPlaybackTargetPicker?.();
      else if (castKind === "remote") await v.remote!.prompt();
    } catch {
      setCastMsg("No TV or speaker was found on this network.");
    }
  }

  return (
    <div className="flex flex-wrap items-center justify-center gap-1.5 text-xs text-neutral-600" data-testid="player-controls">
      <span className="mr-1 text-neutral-400">Speed</span>
      {SPEEDS.map((s) => (
        <button
          key={s}
          type="button"
          onClick={() => pick(s)}
          aria-pressed={speed === s}
          className={`min-h-[36px] min-w-[44px] rounded-full border px-2 ${speed === s ? "border-neutral-900 bg-neutral-900 text-white" : "border-neutral-300 hover:bg-neutral-100"}`}
        >
          {s}×
        </button>
      ))}
      {castKind && (
        <button type="button" onClick={cast} className="min-h-[36px] rounded-full border border-neutral-300 px-3 hover:bg-neutral-100 inline-flex items-center gap-1.5" title="Play on a TV">
          <svg className="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.75} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M2 8V6a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-6" />
            <path d="M2 12a8 8 0 0 1 8 8M2 16a4 4 0 0 1 4 4M2 20h.01" />
          </svg>
          {castKind === "airplay" ? "AirPlay" : "Cast"}
        </button>
      )}
      {castMsg && <span className="w-full text-center text-neutral-500">{castMsg}</span>}
    </div>
  );
}

/** A YouTube or Vimeo item shown inside the gallery. Only our own parsed player URLs reach here. */
export function EmbedFrame({ src, title }: { src: string; title: string }) {
  if (!/^https:\/\/(www\.youtube-nocookie\.com\/embed\/|player\.vimeo\.com\/video\/)/.test(src)) return null;
  return (
    <div className="w-full max-w-5xl aspect-video">
      <iframe
        src={src}
        title={title}
        className="h-full w-full rounded"
        allow="accelerometer; autoplay; encrypted-media; gyroscope; picture-in-picture; fullscreen"
        allowFullScreen
        referrerPolicy="strict-origin-when-cross-origin"
        data-testid="embed-frame"
      />
    </div>
  );
}

/** G112: a timed, dismissable sign-up pop-up. Shows once per gallery per browser. */
export function SignupPopup({ slug, galleryId, brand, delaySec, hasEmail }: { slug: string; galleryId: string; brand: string; delaySec: number; hasEmail: boolean }) {
  const [open, setOpen] = useState(false);
  const [email, setEmail] = useState("");
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState("");
  const key = `px-signup-${galleryId}`;

  useEffect(() => {
    let seen = false;
    try {
      seen = localStorage.getItem(key) === "1";
    } catch {}
    if (seen) return;
    const t = setTimeout(() => setOpen(true), Math.max(3, delaySec) * 1000);
    return () => clearTimeout(t);
  }, [key, delaySec]);

  function close() {
    setOpen(false);
    try {
      localStorage.setItem(key, "1");
    } catch {}
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    const res = await fetch(`/api/gallery/${slug}/subscribe`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email, name, source: "POPUP" }),
    });
    setBusy(false);
    if (!res.ok) {
      const d = await res.json().catch(() => ({}));
      setError(d.error || "That did not work. Please try again.");
      return;
    }
    setDone(true);
    try {
      localStorage.setItem(key, "1");
    } catch {}
  }

  if (!open) return null;
  return (
    <div className="fixed inset-x-0 bottom-0 z-40 p-3 sm:inset-auto sm:bottom-6 sm:right-6 sm:p-0" role="dialog" aria-label="Stay in touch" data-testid="signup-popup">
      <div className="mx-auto w-full max-w-sm rounded-xl border border-neutral-200 bg-white p-5 text-neutral-900 shadow-2xl">
        <div className="flex items-start gap-3">
          <div className="flex-1">
            <p className="text-base font-medium">Stay in touch with {brand}</p>
            <p className="mt-1 text-sm text-neutral-600">{done ? "Thank you. You are on the list." : "Hear about new sessions and offers first. You can leave at any time."}</p>
          </div>
          <button type="button" onClick={close} aria-label="Close" className="-mr-2 -mt-2 inline-flex h-11 w-11 items-center justify-center rounded-full text-neutral-500 hover:bg-neutral-100">
            ✕
          </button>
        </div>
        {!done && (
          <form onSubmit={submit} className="mt-3 space-y-2">
            {!hasEmail && <input className="input min-h-[44px]" placeholder="Your name (optional)" value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" />}
            <input className="input min-h-[44px]" type="email" required placeholder="you@example.com" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" />
            {error && <p className="text-xs text-red-600">{error}</p>}
            <button className="min-h-[44px] w-full rounded bg-black px-4 text-sm font-medium text-white hover:bg-neutral-800" disabled={busy}>
              {busy ? "Adding…" : "Keep me posted"}
            </button>
          </form>
        )}
      </div>
    </div>
  );
}
