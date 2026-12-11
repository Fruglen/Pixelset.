"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { filmTypeLabel } from "@/lib/film-types";
import { TV_CODE_LENGTH, isTvCode, normalizeTvCode } from "@/lib/tv-code";
import { DEFAULT_SLIDE_SPEED, slidesToPreload, stepSlideSpeed, wrapSlide } from "@/lib/tv-slides";

// GLE-145: 10-foot UI. Everything is driven by the keys a TV remote sends to
// its browser: arrows, Enter/OK, Escape/Backspace (Back) and the media keys.
// Focus is always on exactly one element and always visible.

type TvVideo = {
  id: string;
  url: string;
  posterUrl: string;
  filename: string;
  filmType: string;
  durationSec: number | null;
  setName: string;
};
type TvPhoto = { id: string; url: string; width: number | null; height: number | null; setName: string };
type Paired = { name: string; brand: string; coverUrl: string; eventDate: string | null; videos: TvVideo[]; photos: TvPhoto[] };
type Stage = "code" | "password" | "browse" | "play" | "slides";

// Same length as the gallery lightbox's Play All title card (GLE-144).
const TITLE_CARD_MS = 1600;
const SEEK_SECONDS = 10;
const OVERLAY_HIDE_MS = 3500;

function title(v: TvVideo): string {
  return v.filename.replace(/\.[^.]+$/, "");
}

function clock(sec: number | null | undefined): string {
  if (!sec || sec <= 0 || !Number.isFinite(sec)) return "";
  const s = Math.floor(sec);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = s % 60;
  return h > 0 ? `${h}:${String(m).padStart(2, "0")}:${String(r).padStart(2, "0")}` : `${m}:${String(r).padStart(2, "0")}`;
}

function isTypingTarget(e: KeyboardEvent): boolean {
  const tag = (e.target as HTMLElement | null)?.tagName;
  return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT";
}

export default function TvClient() {
  const [stage, setStage] = useState<Stage>("code");
  const [code, setCode] = useState("");
  const [password, setPassword] = useState("");
  const [pending, setPending] = useState<{ name: string; brand: string } | null>(null);
  const [paired, setPaired] = useState<Paired | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const codeRef = useRef<HTMLInputElement | null>(null);
  const passwordRef = useRef<HTMLInputElement | null>(null);

  // Browse: focus index, -2 is the Slideshow button, -1 is the Play All button, 0.. are film cards.
  const [focusIdx, setFocusIdx] = useState(0);
  const slideshowRef = useRef<HTMLButtonElement | null>(null);

  // TV mode slideshow
  const [slideIdx, setSlideIdx] = useState(0);
  const [prevSlideIdx, setPrevSlideIdx] = useState<number | null>(null);
  const [slideSpeed, setSlideSpeed] = useState(DEFAULT_SLIDE_SPEED);
  const [slidePaused, setSlidePaused] = useState(false);
  const slidesRef = useRef<HTMLDivElement | null>(null);
  const cardRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const playAllRef = useRef<HTMLButtonElement | null>(null);
  const returnFocus = useRef(0);

  // Player
  const [playIdx, setPlayIdx] = useState<number | null>(null);
  const [cardDoneIdx, setCardDoneIdx] = useState<number | null>(null);
  const [paused, setPaused] = useState(false);
  const [time, setTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [overlay, setOverlay] = useState(true);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const playerRef = useRef<HTMLDivElement | null>(null);
  const overlayTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const videos = paired?.videos ?? [];
  const photos = paired?.photos ?? [];
  const hasFilms = videos.length > 0;
  const hasSlides = photos.length > 0;
  const current = playIdx !== null ? videos[playIdx] ?? null : null;
  const titleCard = stage === "play" && playIdx !== null && cardDoneIdx !== playIdx;

  // ---------- pairing ----------

  const pair = useCallback(
    async (withPassword: string | null) => {
      setBusy(true);
      setError("");
      try {
        const res = await fetch("/api/tv", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(withPassword === null ? { code } : { code, password: withPassword }),
        });
        const data = await res.json().catch(() => ({}));
        if (data.needsPassword) {
          setPending({ name: data.name ?? "", brand: data.brand ?? "" });
          setStage("password");
          if (!res.ok) setError(data.error || "Incorrect password");
          return;
        }
        if (!res.ok) {
          setError(data.error || "Something went wrong. Try again.");
          return;
        }
        setPaired({ name: data.name, brand: data.brand, coverUrl: data.coverUrl ?? "", eventDate: data.eventDate ?? null, videos: data.videos ?? [], photos: data.photos ?? [] });
        setPassword("");
        const first = (data.videos?.length ?? 0) > 0 ? 0 : -2;
        returnFocus.current = first;
        setFocusIdx(first);
        setStage("browse");
      } catch {
        setError("Could not reach the gallery. Check the TV's internet connection.");
      } finally {
        setBusy(false);
      }
    },
    [code]
  );

  function reset() {
    setStage("code");
    setPaired(null);
    setPending(null);
    setCode("");
    setPassword("");
    setError("");
    setPlayIdx(null);
  }

  // Initial and stage focus.
  useEffect(() => {
    if (stage === "code") codeRef.current?.focus();
    if (stage === "password") passwordRef.current?.focus();
  }, [stage]);

  useEffect(() => {
    if (stage !== "browse") return;
    const idx = returnFocus.current;
    const el =
      (idx === -2 || !hasFilms) && hasSlides
        ? slideshowRef.current
        : idx < 0 || !hasFilms
          ? playAllRef.current
          : cardRefs.current[Math.min(idx, videos.length - 1)];
    // Next frame, so the list has rendered.
    const raf = requestAnimationFrame(() => el?.focus());
    return () => cancelAnimationFrame(raf);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stage, videos.length, photos.length]);

  // ---------- browse: remote navigation ----------

  function columns(): number {
    const cards = cardRefs.current.filter(Boolean) as HTMLButtonElement[];
    if (cards.length < 2) return 1;
    const top = cards[0].offsetTop;
    let n = 0;
    for (const c of cards) {
      if (c.offsetTop !== top) break;
      n++;
    }
    return Math.max(1, n);
  }

  function focusCard(idx: number) {
    let clamped = Math.max(-2, Math.min(videos.length - 1, idx));
    // Only buttons that exist can take focus.
    if (clamped === -2 && !hasSlides) clamped = -1;
    if (clamped === -1 && !hasFilms) clamped = hasSlides ? -2 : 0;
    setFocusIdx(clamped);
    const el = clamped === -2 ? slideshowRef.current : clamped === -1 ? playAllRef.current : cardRefs.current[clamped];
    el?.focus();
    el?.scrollIntoView({ block: "center", behavior: "smooth" });
  }

  const startPlay = useCallback((idx: number) => {
    returnFocus.current = idx;
    setCardDoneIdx(null);
    setPaused(false);
    setTime(0);
    setDuration(0);
    setOverlay(true);
    setPlayIdx(idx);
    setStage("play");
  }, []);

  const stopPlay = useCallback(
    (focusTo: number) => {
      videoRef.current?.pause();
      returnFocus.current = focusTo;
      setPlayIdx(null);
      setStage("browse");
    },
    []
  );

  useEffect(() => {
    if (stage !== "browse") return;
    function onKey(e: KeyboardEvent) {
      if (isTypingTarget(e)) return;
      const cols = columns();
      switch (e.key) {
        case "ArrowRight":
          e.preventDefault();
          if (focusIdx === -2) focusCard(hasFilms ? -1 : -2);
          else focusCard(focusIdx < 0 ? 0 : focusIdx + 1);
          break;
        case "ArrowLeft":
          e.preventDefault();
          if (focusIdx === -1) focusCard(-2);
          else focusCard(focusIdx <= 0 ? focusIdx : focusIdx - 1);
          break;
        case "ArrowDown":
          e.preventDefault();
          if (hasFilms) focusCard(focusIdx < 0 ? 0 : Math.min(videos.length - 1, focusIdx + cols));
          break;
        case "ArrowUp":
          e.preventDefault();
          focusCard(focusIdx - cols < 0 ? (focusIdx < 0 ? focusIdx : -1) : focusIdx - cols);
          break;
        case "Enter":
        case " ":
        case "MediaPlayPause":
          e.preventDefault();
          if (focusIdx === -2 && hasSlides) startSlides(0);
          else if (hasFilms) startPlay(focusIdx < 0 ? 0 : focusIdx);
          break;
        case "Escape":
        case "Backspace":
        case "GoBack":
        case "BrowserBack":
          e.preventDefault();
          reset();
          break;
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stage, focusIdx, videos.length, photos.length, startPlay]);


  // ---------- player ----------

  // Title card before every film, then the video mounts and autoplays.
  useEffect(() => {
    if (stage !== "play" || playIdx === null) return;
    const idx = playIdx;
    const timer = setTimeout(() => setCardDoneIdx(idx), TITLE_CARD_MS);
    return () => clearTimeout(timer);
  }, [stage, playIdx]);

  // Keep focus inside the player so the page never scrolls or loses the remote.
  useEffect(() => {
    if (stage === "play") playerRef.current?.focus();
  }, [stage, titleCard]);

  const showOverlay = useCallback(() => {
    setOverlay(true);
    if (overlayTimer.current) clearTimeout(overlayTimer.current);
    overlayTimer.current = setTimeout(() => setOverlay(false), OVERLAY_HIDE_MS);
  }, []);

  useEffect(() => {
    if (stage !== "play") return;
    showOverlay();
    return () => {
      if (overlayTimer.current) clearTimeout(overlayTimer.current);
    };
  }, [stage, playIdx, showOverlay]);

  function next() {
    if (playIdx === null) return;
    if (playIdx < videos.length - 1) {
      setCardDoneIdx(null);
      setTime(0);
      setDuration(0);
      setPaused(false);
      setPlayIdx(playIdx + 1);
    } else {
      // Play All finished: back to the list, focus on the film that just ended.
      stopPlay(playIdx);
    }
  }

  function previous() {
    if (playIdx === null) return;
    const v = videoRef.current;
    if (v && v.currentTime > 3) {
      v.currentTime = 0;
      return;
    }
    if (playIdx > 0) {
      setCardDoneIdx(null);
      setTime(0);
      setDuration(0);
      setPaused(false);
      setPlayIdx(playIdx - 1);
    }
  }

  function togglePlay() {
    const v = videoRef.current;
    if (!v) return;
    if (v.paused) v.play().catch(() => {});
    else v.pause();
  }

  function seek(delta: number) {
    const v = videoRef.current;
    if (!v) return;
    const max = Number.isFinite(v.duration) ? v.duration : Infinity;
    v.currentTime = Math.max(0, Math.min(max, v.currentTime + delta));
    setTime(v.currentTime);
  }

  useEffect(() => {
    if (stage !== "play") return;
    function onKey(e: KeyboardEvent) {
      if (isTypingTarget(e)) return;
      showOverlay();
      switch (e.key) {
        case " ":
        case "Enter":
        case "MediaPlayPause":
        case "MediaPlay":
        case "MediaPause":
          e.preventDefault();
          if (titleCard) setCardDoneIdx(playIdx);
          else togglePlay();
          break;
        case "ArrowRight":
          e.preventDefault();
          seek(SEEK_SECONDS);
          break;
        case "ArrowLeft":
          e.preventDefault();
          seek(-SEEK_SECONDS);
          break;
        case "MediaTrackNext":
        case "PageDown":
          e.preventDefault();
          next();
          break;
        case "MediaTrackPrevious":
        case "PageUp":
          e.preventDefault();
          previous();
          break;
        case "Escape":
        case "Backspace":
        case "GoBack":
        case "BrowserBack":
        case "MediaStop":
          e.preventDefault();
          stopPlay(playIdx ?? 0);
          break;
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stage, playIdx, titleCard, videos.length, showOverlay, stopPlay]);

  // ---------- TV mode slideshow ----------

  function startSlides(idx: number) {
    returnFocus.current = -2;
    setPrevSlideIdx(null);
    setSlideIdx(idx);
    setSlidePaused(false);
    setStage("slides");
  }

  function goSlide(delta: number) {
    setPrevSlideIdx(slideIdx);
    setSlideIdx(wrapSlide(slideIdx, delta, photos.length));
  }

  // Auto-advance; any manual move restarts the timer because slideIdx changes.
  useEffect(() => {
    if (stage !== "slides" || slidePaused || photos.length < 2) return;
    const timer = setTimeout(() => {
      setPrevSlideIdx(slideIdx);
      setSlideIdx(wrapSlide(slideIdx, 1, photos.length));
    }, slideSpeed * 1000);
    return () => clearTimeout(timer);
  }, [stage, slidePaused, slideIdx, slideSpeed, photos.length]);

  useEffect(() => {
    if (stage === "slides") slidesRef.current?.focus();
  }, [stage]);

  // Drop the outgoing photo once it has faded, so it never shows around a photo of another shape.
  useEffect(() => {
    if (prevSlideIdx === null) return;
    const timer = setTimeout(() => setPrevSlideIdx(null), 950);
    return () => clearTimeout(timer);
  }, [prevSlideIdx, slideIdx]);

  useEffect(() => {
    if (stage !== "slides") return;
    showOverlay();
    function onKey(e: KeyboardEvent) {
      if (isTypingTarget(e)) return;
      showOverlay();
      switch (e.key) {
        case "ArrowRight":
        case "MediaTrackNext":
        case "PageDown":
          e.preventDefault();
          goSlide(1);
          break;
        case "ArrowLeft":
        case "MediaTrackPrevious":
        case "PageUp":
          e.preventDefault();
          goSlide(-1);
          break;
        case "ArrowUp":
          e.preventDefault();
          setSlideSpeed((sp) => stepSlideSpeed(sp, -1));
          break;
        case "ArrowDown":
          e.preventDefault();
          setSlideSpeed((sp) => stepSlideSpeed(sp, 1));
          break;
        case " ":
        case "Enter":
        case "MediaPlayPause":
        case "MediaPlay":
        case "MediaPause":
          e.preventDefault();
          setSlidePaused((p) => !p);
          break;
        case "Escape":
        case "Backspace":
        case "GoBack":
        case "BrowserBack":
        case "MediaStop":
          e.preventDefault();
          returnFocus.current = -2;
          setStage("browse");
          break;
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stage, slideIdx, photos.length, showOverlay]);

  const progress = duration > 0 ? Math.min(100, (time / duration) * 100) : 0;
  const codeChars = useMemo(() => Array.from({ length: TV_CODE_LENGTH }, (_, i) => code[i] ?? ""), [code]);

  // ---------- render ----------

  return (
    <main className="min-h-screen bg-[#07080a] text-white antialiased font-sans selection:bg-white/20">
      {stage === "code" && (
        <section className="min-h-screen flex flex-col items-center justify-center px-8 py-16 text-center">
          <p className="uppercase tracking-[0.4em] text-white/50 text-[clamp(0.9rem,1.4vw,1.4rem)] mb-6">TV browser experience</p>
          <h1 className="font-semibold leading-none text-[clamp(2.6rem,7vw,6.5rem)] mb-10">Watch on TV</h1>
          <p className="text-white/70 text-[clamp(1.1rem,2.2vw,2rem)] max-w-4xl mb-12">
            Enter the 6-character code shown in your gallery.
          </p>
          <form
            className="relative"
            onSubmit={(e) => {
              e.preventDefault();
              if (isTvCode(code) && !busy) pair(null);
            }}
          >
            <label htmlFor="tv-code" className="sr-only">
              Gallery code
            </label>
            <div className="flex gap-[1.2vw] justify-center" aria-hidden="true">
              {codeChars.map((ch, i) => {
                const active = i === Math.min(code.length, TV_CODE_LENGTH - 1);
                return (
                  <span
                    key={i}
                    className={`w-[clamp(3.2rem,8vw,7.5rem)] h-[clamp(4.2rem,10.5vw,10rem)] rounded-2xl border-4 flex items-center justify-center font-mono text-[clamp(2.2rem,5.5vw,5.5rem)] transition-all ${
                      active ? "border-white bg-white/10 scale-105" : ch ? "border-white/60" : "border-white/25"
                    }`}
                  >
                    {ch}
                  </span>
                );
              })}
            </div>
            <input
              id="tv-code"
              ref={codeRef}
              className="absolute inset-0 w-full h-full opacity-0 cursor-text"
              value={code}
              autoFocus
              autoComplete="off"
              autoCapitalize="characters"
              spellCheck={false}
              inputMode="text"
              maxLength={TV_CODE_LENGTH}
              onChange={(e) => {
                setError("");
                setCode(normalizeTvCode(e.target.value));
              }}
              data-testid="tv-code-input"
            />
          </form>
          <button
            type="button"
            className="mt-12 rounded-full px-[clamp(2rem,4vw,4rem)] py-[clamp(0.9rem,1.6vw,1.6rem)] text-[clamp(1.2rem,2.2vw,2.2rem)] font-semibold bg-white text-black disabled:opacity-30 focus:outline-none focus:ring-[6px] focus:ring-white/80 focus:scale-105 transition-all"
            disabled={!isTvCode(code) || busy}
            onClick={() => pair(null)}
            data-testid="tv-code-submit"
          >
            {busy ? "Finding your gallery…" : "Watch"}
          </button>
          {error && (
            <p className="mt-8 text-[clamp(1rem,1.8vw,1.7rem)] text-red-300 max-w-3xl" role="alert">
              {error}
            </p>
          )}
          <p className="mt-16 text-white/40 text-[clamp(0.85rem,1.3vw,1.2rem)]">Letters and numbers only. The code never uses 0, O, 1 or I.</p>
        </section>
      )}

      {stage === "password" && (
        <section className="min-h-screen flex flex-col items-center justify-center px-8 py-16 text-center">
          <p className="uppercase tracking-[0.4em] text-white/50 text-[clamp(0.9rem,1.4vw,1.4rem)] mb-6">{pending?.brand}</p>
          <h1 className="font-semibold leading-tight text-[clamp(2.2rem,5.5vw,5rem)] mb-6">{pending?.name}</h1>
          <p className="text-white/70 text-[clamp(1.1rem,2.2vw,2rem)] max-w-4xl mb-10">This gallery is protected. Enter its password to watch.</p>
          <form
            className="flex flex-col items-center gap-8"
            onSubmit={(e) => {
              e.preventDefault();
              if (!busy) pair(password);
            }}
          >
            <label htmlFor="tv-password" className="sr-only">
              Gallery password
            </label>
            <input
              id="tv-password"
              ref={passwordRef}
              type="password"
              className="w-[min(90vw,34rem)] rounded-2xl border-4 border-white/40 bg-white/5 px-8 py-5 text-center text-[clamp(1.6rem,3.5vw,3rem)] tracking-widest outline-none focus:border-white focus:bg-white/10"
              value={password}
              autoFocus
              onChange={(e) => {
                setError("");
                setPassword(e.target.value);
              }}
              onKeyDown={(e) => {
                if (e.key === "Escape") reset();
              }}
              data-testid="tv-password-input"
            />
            <button
              type="submit"
              className="rounded-full px-[clamp(2rem,4vw,4rem)] py-[clamp(0.9rem,1.6vw,1.6rem)] text-[clamp(1.2rem,2.2vw,2.2rem)] font-semibold bg-white text-black disabled:opacity-30 focus:outline-none focus:ring-[6px] focus:ring-white/80 focus:scale-105 transition-all"
              disabled={busy}
            >
              {busy ? "Checking…" : "Unlock"}
            </button>
          </form>
          {error && (
            <p className="mt-8 text-[clamp(1rem,1.8vw,1.7rem)] text-red-300" role="alert">
              {error}
            </p>
          )}
          <button type="button" className="mt-12 text-white/50 underline underline-offset-4 text-[clamp(1rem,1.6vw,1.5rem)] focus:outline-none focus:text-white" onClick={reset}>
            Use a different code
          </button>
        </section>
      )}

      {stage === "browse" && paired && (
        <section className="min-h-screen px-[5vw] py-[5vh]">
          <header className="flex flex-col gap-3 mb-[4vh]">
            <p className="uppercase tracking-[0.4em] text-white/50 text-[clamp(0.9rem,1.4vw,1.4rem)]">{paired.brand}</p>
            <h1 className="font-semibold leading-none text-[clamp(2.4rem,6vw,6rem)]">{paired.name}</h1>
            <p className="text-white/60 text-[clamp(1rem,1.8vw,1.7rem)]">
              {!hasFilms && !hasSlides
                ? "Nothing to show in this gallery yet."
                : [hasSlides ? `${photos.length} photo${photos.length === 1 ? "" : "s"}` : "", hasFilms ? `${videos.length} film${videos.length === 1 ? "" : "s"}` : ""].filter(Boolean).join(" · ")}
              {paired.eventDate ? ` · ${new Date(paired.eventDate).toLocaleDateString(undefined, { year: "numeric", month: "long", day: "numeric" })}` : ""}
            </p>
          </header>

          <div className="mb-[4vh] flex flex-wrap gap-[2vw]">
          {hasSlides && (
            <button
              ref={slideshowRef}
              type="button"
              tabIndex={0}
              onFocus={() => setFocusIdx(-2)}
              onClick={() => startSlides(0)}
              className="inline-flex items-center gap-4 rounded-full bg-white text-black px-[clamp(1.6rem,3vw,3rem)] py-[clamp(0.8rem,1.4vw,1.4rem)] text-[clamp(1.1rem,2vw,2rem)] font-semibold focus:outline-none focus:ring-[6px] focus:ring-white/80 focus:scale-105 transition-transform"
              data-testid="tv-slideshow"
            >
              <span aria-hidden="true">▶</span> Photo slideshow
            </button>
          )}
          {videos.length > 0 && (
            <button
              ref={playAllRef}
              type="button"
              tabIndex={0}
              onFocus={() => setFocusIdx(-1)}
              onClick={() => startPlay(0)}
              className="inline-flex items-center gap-4 rounded-full bg-white/15 text-white focus:bg-white focus:text-black px-[clamp(1.6rem,3vw,3rem)] py-[clamp(0.8rem,1.4vw,1.4rem)] text-[clamp(1.1rem,2vw,2rem)] font-semibold focus:outline-none focus:ring-[6px] focus:ring-white/80 focus:scale-105 transition-transform"
              data-testid="tv-play-all"
            >
              <span aria-hidden="true">▶</span> Play all films
            </button>
          )}
          </div>

          <div className="grid gap-[2.2vw] grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4" role="list">
            {videos.map((v, i) => {
              const film = filmTypeLabel(v.filmType);
              return (
                <button
                  key={v.id}
                  ref={(el) => {
                    cardRefs.current[i] = el;
                  }}
                  type="button"
                  role="listitem"
                  tabIndex={0}
                  onFocus={() => setFocusIdx(i)}
                  onClick={() => startPlay(i)}
                  className="group text-left rounded-3xl bg-white/5 overflow-hidden focus:outline-none focus:ring-[6px] focus:ring-white focus:scale-[1.04] focus:bg-white/10 transition-transform duration-150"
                  data-testid="tv-card"
                >
                  <div className="relative aspect-video bg-black/60">
                    {v.posterUrl ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={v.posterUrl} alt="" className="absolute inset-0 w-full h-full object-cover" />
                    ) : (
                      <div className="absolute inset-0 flex items-center justify-center text-white/30 text-[clamp(2rem,5vw,5rem)]">▶</div>
                    )}
                    {v.durationSec ? (
                      <span className="absolute bottom-3 right-3 rounded-lg bg-black/70 px-3 py-1 text-[clamp(0.85rem,1.3vw,1.3rem)] font-medium">{clock(v.durationSec)}</span>
                    ) : null}
                  </div>
                  <div className="p-[1.4vw]">
                    {film && <p className="uppercase tracking-[0.3em] text-white/50 text-[clamp(0.75rem,1.1vw,1.1rem)] mb-1">{film}</p>}
                    <p className="font-semibold leading-tight text-[clamp(1.1rem,1.9vw,1.9rem)] break-words">{title(v)}</p>
                  </div>
                </button>
              );
            })}
          </div>

          <footer className="mt-[6vh] flex flex-wrap gap-x-10 gap-y-2 text-white/40 text-[clamp(0.85rem,1.3vw,1.3rem)]">
            <span>◂ ▸ ▴ ▾ Move</span>
            <span>OK / Enter Play</span>
            {hasSlides && <span>Photo slideshow runs full screen</span>}
            <span>Back / Esc Different code</span>
          </footer>
        </section>
      )}

      {stage === "play" && current && (
        <div ref={playerRef} tabIndex={-1} className="fixed inset-0 bg-black outline-none" onMouseMove={showOverlay} data-testid="tv-player">
          {titleCard ? (
            <div className="absolute inset-0 flex flex-col items-center justify-center text-center px-10" data-testid="tv-title-card">
              <p className="uppercase tracking-[0.4em] text-white/50 text-[clamp(1rem,1.8vw,1.8rem)] mb-6">{filmTypeLabel(current.filmType) || "Film"}</p>
              <p className="font-semibold leading-tight text-[clamp(2.4rem,6vw,6.5rem)] max-w-[80vw] break-words">{title(current)}</p>
              <p className="mt-8 text-white/40 text-[clamp(1rem,1.6vw,1.6rem)]">
                {playIdx !== null ? playIdx + 1 : 1} of {videos.length}
              </p>
            </div>
          ) : (
            <video
              key={current.id}
              ref={videoRef}
              src={current.url}
              poster={current.posterUrl || undefined}
              autoPlay
              playsInline
              className="absolute inset-0 w-full h-full object-contain"
              onLoadedMetadata={(e) => {
                setDuration(e.currentTarget.duration || 0);
                e.currentTarget.play().catch(() => setPaused(true));
              }}
              onTimeUpdate={(e) => setTime(e.currentTarget.currentTime)}
              onPlay={() => setPaused(false)}
              onPause={() => setPaused(true)}
              onEnded={next}
              onError={next}
              data-testid="tv-video"
            />
          )}

          {!titleCard && (
            <div className={`absolute inset-0 pointer-events-none transition-opacity duration-500 ${overlay || paused ? "opacity-100" : "opacity-0"}`}>
              <div className="absolute inset-x-0 top-0 p-[4vw] bg-gradient-to-b from-black/80 to-transparent">
                {filmTypeLabel(current.filmType) && (
                  <p className="uppercase tracking-[0.4em] text-white/60 text-[clamp(0.9rem,1.5vw,1.5rem)] mb-2">{filmTypeLabel(current.filmType)}</p>
                )}
                <p className="font-semibold leading-tight text-[clamp(1.8rem,4vw,4.5rem)] max-w-[80vw] break-words" data-testid="tv-now-playing">
                  {title(current)}
                </p>
                <p className="text-white/50 text-[clamp(0.9rem,1.5vw,1.5rem)] mt-2">
                  {paired?.name} · {playIdx !== null ? playIdx + 1 : 1} of {videos.length}
                </p>
              </div>
              <div className="absolute inset-x-0 bottom-0 p-[4vw] bg-gradient-to-t from-black/85 to-transparent">
                <div className="flex items-center gap-6 mb-5 text-[clamp(1rem,1.8vw,1.8rem)]">
                  <span className="text-[clamp(1.6rem,3vw,3rem)] leading-none" aria-hidden="true">
                    {paused ? "▶" : "❚❚"}
                  </span>
                  <span className="font-medium">{paused ? "Paused" : "Playing"}</span>
                  <span className="ml-auto tabular-nums text-white/70">
                    {clock(time) || "0:00"}
                    {duration ? ` / ${clock(duration)}` : ""}
                  </span>
                </div>
                <div className="h-[0.6vw] min-h-[6px] rounded-full bg-white/20 overflow-hidden">
                  <div className="h-full bg-white" style={{ width: `${progress}%` }} />
                </div>
                <div className="mt-6 flex flex-wrap gap-x-10 gap-y-2 text-white/50 text-[clamp(0.85rem,1.4vw,1.4rem)]">
                  <span>OK / Space {paused ? "Play" : "Pause"}</span>
                  <span>◂ ▸ {SEEK_SECONDS}s</span>
                  <span>Back / Esc All films</span>
                </div>
              </div>
            </div>
          )}
        </div>
      )}
      {stage === "slides" && photos.length > 0 && (
        <div ref={slidesRef} tabIndex={-1} className="fixed inset-0 bg-black outline-none overflow-hidden" onMouseMove={showOverlay} data-testid="tv-slides">
          <style>{`
            @keyframes tvFadeIn { from { opacity: 0 } to { opacity: 1 } }
            @keyframes tvFadeOut { from { opacity: 1 } to { opacity: 0 } }
            @keyframes tvDrift { from { transform: scale(1) } to { transform: scale(1.06) } }
            @media (prefers-reduced-motion: reduce) { .tv-slide { animation: none !important } }
          `}</style>
          {prevSlideIdx !== null && photos[prevSlideIdx] && (
            // eslint-disable-next-line @next/next/no-img-element
            <img key={`prev-${photos[prevSlideIdx].id}`} src={photos[prevSlideIdx].url} alt="" className="tv-slide absolute inset-0 w-full h-full object-contain" style={{ animation: "tvFadeOut 900ms ease both" }} />
          )}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            key={photos[slideIdx].id}
            src={photos[slideIdx].url}
            alt=""
            className="tv-slide absolute inset-0 w-full h-full object-contain"
            style={{ animation: `tvFadeIn 900ms ease both, tvDrift ${slideSpeed + 1}s linear both`, animationPlayState: slidePaused ? "running, paused" : "running, running" }}
            data-testid="tv-slide"
          />
          {slidesToPreload(slideIdx, photos.length).map((i) => (
            // eslint-disable-next-line @next/next/no-img-element
            <img key={`pre-${photos[i].id}`} src={photos[i].url} alt="" className="hidden" aria-hidden="true" />
          ))}
          <div className={`absolute inset-0 pointer-events-none transition-opacity duration-500 ${overlay || slidePaused ? "opacity-100" : "opacity-0"}`}>
            <div className="absolute inset-x-0 top-0 p-[4vw] bg-gradient-to-b from-black/75 to-transparent">
              <p className="uppercase tracking-[0.4em] text-white/60 text-[clamp(0.9rem,1.5vw,1.5rem)] mb-2">{photos[slideIdx].setName}</p>
              <p className="font-semibold leading-tight text-[clamp(1.6rem,3.4vw,3.8rem)]">{paired?.name}</p>
            </div>
            <div className="absolute inset-x-0 bottom-0 p-[4vw] bg-gradient-to-t from-black/80 to-transparent">
              <div className="flex items-center gap-6 text-[clamp(1rem,1.8vw,1.8rem)]">
                <span className="text-[clamp(1.6rem,3vw,3rem)] leading-none" aria-hidden="true">{slidePaused ? "▶" : "❚❚"}</span>
                <span className="font-medium" data-testid="tv-slide-state">{slidePaused ? "Paused" : `Every ${slideSpeed} seconds`}</span>
                <span className="ml-auto tabular-nums text-white/70">
                  {slideIdx + 1} of {photos.length}
                </span>
              </div>
              <div className="mt-6 flex flex-wrap gap-x-10 gap-y-2 text-white/50 text-[clamp(0.85rem,1.4vw,1.4rem)]">
                <span>OK / Space {slidePaused ? "Play" : "Pause"}</span>
                <span>◂ ▸ Photos</span>
                <span>▴ Faster ▾ Slower</span>
                <span>Back / Esc Menu</span>
              </div>
            </div>
          </div>
        </div>
      )}
    </main>
  );
}
