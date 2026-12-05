"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { GalleryPhoto } from "./gallery-view";

// Fullscreen autoplay slideshow with optional music (collection setting).
// Pixieset chrome: full-screen black, photo centred, no persistent bars —
// controls fade out after ~2.5s of inactivity and return on mouse/touch.
// Crossfades between photos every 4 seconds; Esc closes, space pauses,
// arrows navigate.
export default function Slideshow({
  photos,
  musicUrl,
  title,
  onClose,
}: {
  photos: GalleryPhoto[];
  musicUrl: string;
  title: string;
  onClose: () => void;
}) {
  const [index, setIndex] = useState(0);
  const [playing, setPlaying] = useState(true);
  const [muted, setMuted] = useState(false);
  const [controlsVisible, setControlsVisible] = useState(true);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const hideTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const showControls = useCallback(() => {
    setControlsVisible(true);
    if (hideTimer.current) clearTimeout(hideTimer.current);
    hideTimer.current = setTimeout(() => setControlsVisible(false), 2500);
  }, []);

  useEffect(() => {
    showControls();
    return () => {
      if (hideTimer.current) clearTimeout(hideTimer.current);
    };
  }, [showControls]);

  useEffect(() => {
    if (!playing) return;
    const t = setInterval(() => setIndex((i) => (i + 1) % photos.length), 4000);
    return () => clearInterval(t);
  }, [playing, photos.length]);

  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) return;
    if (playing) audio.play().catch(() => {});
    else audio.pause();
  }, [playing]);

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") onClose();
      if (e.key === " ") {
        e.preventDefault();
        setPlaying((p) => !p);
      }
      if (e.key === "ArrowRight") setIndex((i) => (i + 1) % photos.length);
      if (e.key === "ArrowLeft") setIndex((i) => (i - 1 + photos.length) % photos.length);
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose, photos.length]);

  if (photos.length === 0) return null;

  const controlsClass = `transition-opacity duration-500 ${
    controlsVisible ? "opacity-100" : "opacity-0 pointer-events-none"
  }`;

  return (
    <div
      data-testid="slideshow"
      className="fixed inset-0 z-[80] bg-black"
      onMouseMove={showControls}
      onTouchStart={showControls}
    >
      {musicUrl && (
        <audio ref={audioRef} src={musicUrl} autoPlay loop muted={muted} className="hidden" />
      )}
      {photos.map((p, i) => (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          key={p.id}
          src={p.url}
          alt={p.filename}
          className="absolute inset-0 w-full h-full object-contain transition-opacity duration-1000"
          style={{ opacity: i === index ? 1 : 0 }}
        />
      ))}

      {/* Fading controls layer — nothing is persistent. */}
      <div className={`absolute inset-0 ${controlsClass}`}>
        <button
          onClick={onClose}
          className="absolute top-4 left-4 text-white/80 hover:text-white text-xl"
          title="Close (Esc)"
        >
          ✕
        </button>
        <p className="absolute top-5 left-14 text-sm tracking-widest uppercase text-white/60">
          {title}
        </p>
        <button
          data-testid="slideshow-pause"
          onClick={() => setPlaying((p) => !p)}
          className="absolute top-4 right-4 text-xs uppercase tracking-widest text-white/80 hover:text-white"
          title="Play / pause (Space)"
        >
          {playing ? "PAUSE" : "PLAY"}
        </button>

        <div className="absolute bottom-4 inset-x-0 flex items-center justify-center gap-5 text-white/80 text-sm">
          <button
            onClick={() => setIndex((index - 1 + photos.length) % photos.length)}
            className="hover:text-white text-xl"
          >
            ‹
          </button>
          <span className="text-white/50 text-xs w-14 text-center">
            {index + 1} / {photos.length}
          </span>
          <button
            onClick={() => setIndex((index + 1) % photos.length)}
            className="hover:text-white text-xl"
          >
            ›
          </button>
          {musicUrl && (
            <button onClick={() => setMuted((m) => !m)} className="hover:text-white" title="Toggle music">
              {muted ? "🔇" : "♫"}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
