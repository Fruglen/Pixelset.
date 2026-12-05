"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import InstallPrompt from "./install-prompt";

export type AppPhoto = { id: string; url: string; filename: string };

type Props = {
  brand: string;
  appName: string;
  greeting: string;
  collectionName: string;
  eventDate: string | null;
  coverUrl: string;
  accentColor: string;
  contactEmail: string;
  contactPhone: string;
  gallerySlug: string;
  hideBranding: boolean;
  photos: AppPhoto[];
};

// Pixieset Mobile Gallery App guest experience (spec E12 / capture §S4):
// light in-app flow — cover -> 2-column grid -> white lightbox, with a
// 4-icon bottom tab bar (home, favorites, share, account). No download,
// buy or play controls anywhere in the app.
export default function AppExperience({
  brand,
  appName,
  greeting,
  collectionName,
  eventDate,
  coverUrl,
  accentColor,
  contactEmail,
  contactPhone,
  gallerySlug,
  hideBranding,
  photos,
}: Props) {
  const [screen, setScreen] = useState<"cover" | "app">("cover");
  const [tab, setTab] = useState<"home" | "favorites" | "account">("home");
  const [favorites, setFavorites] = useState<string[]>([]);
  const [lightbox, setLightbox] = useState<{ list: AppPhoto[]; index: number } | null>(null);
  const [copied, setCopied] = useState(false);

  const storageKey = `pixora-app-favorites:${gallerySlug}`;

  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(storageKey);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) setFavorites(parsed.filter((x) => typeof x === "string"));
      }
    } catch {
      // storage unavailable — favorites simply won't persist
    }
  }, [storageKey]);

  const toggleFavorite = useCallback(
    (id: string) => {
      setFavorites((prev) => {
        const next = prev.includes(id) ? prev.filter((f) => f !== id) : [...prev, id];
        try {
          window.localStorage.setItem(storageKey, JSON.stringify(next));
        } catch {
          // ignore persistence failures
        }
        return next;
      });
    },
    [storageKey]
  );

  const favoritePhotos = useMemo(
    () => photos.filter((p) => favorites.includes(p.id)),
    [photos, favorites]
  );

  const share = useCallback(async () => {
    const url = `${window.location.origin}/g/${gallerySlug}`;
    const canShare = typeof navigator !== "undefined" && "share" in navigator;
    if (canShare) {
      try {
        await navigator.share({ title: appName, url });
        return;
      } catch {
        // user dismissed the share sheet — nothing more to do
        return;
      }
    }
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      // clipboard unavailable
    }
  }, [gallerySlug, appName]);

  const goTab = (next: "home" | "favorites" | "account") => {
    if (next === "home" && screen === "app" && tab === "home") {
      setScreen("cover");
      return;
    }
    if (next === "home" && screen === "cover") return;
    setTab(next);
    setScreen("app");
  };

  const dateLabel = eventDate
    ? new Date(eventDate)
        .toLocaleDateString("en-US", { year: "numeric", month: "long", day: "numeric" })
        .toUpperCase()
    : null;

  const gridPhotos = tab === "favorites" ? favoritePhotos : photos;

  return (
    <div className="min-h-screen bg-white text-neutral-900">
      <div className="max-w-md mx-auto">
        {screen === "cover" ? (
          /* ---------- Cover screen ---------- */
          <div className="relative h-[100dvh] overflow-hidden bg-neutral-900">
            {coverUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={coverUrl} alt={collectionName} className="absolute inset-0 w-full h-full object-cover" />
            ) : (
              <div className="absolute inset-0" style={{ background: accentColor }} />
            )}
            <div className="absolute inset-0 bg-gradient-to-t from-black/60 via-black/10 to-black/30" />
            <div className="absolute inset-0 flex flex-col items-center justify-center text-center px-6 pb-20">
              {dateLabel && (
                <p className="text-[11px] tracking-[0.3em] uppercase text-white/85 mb-3">{dateLabel}</p>
              )}
              <h1 className="text-white text-3xl font-semibold uppercase tracking-[0.12em] leading-snug">
                {collectionName}
              </h1>
              <button
                onClick={() => {
                  setTab("home");
                  setScreen("app");
                }}
                className="mt-8 border border-white text-white uppercase tracking-[0.25em] text-xs px-8 py-3 hover:bg-white/10 transition-colors"
              >
                View Photos
              </button>
            </div>
            <p className="absolute bottom-20 inset-x-0 text-center text-[11px] tracking-[0.3em] uppercase text-white/80">
              {brand}
            </p>
          </div>
        ) : (
          /* ---------- In-app views ---------- */
          <div className="pb-24">
            {tab === "account" ? (
              <div className="px-6 pt-10 space-y-6">
                <div className="text-center space-y-1">
                  <p className="text-xs tracking-[0.25em] uppercase text-neutral-400">{brand}</p>
                  <h2 className="text-xl font-semibold">{appName}</h2>
                  {greeting && <p className="text-sm text-neutral-500 pt-1">{greeting}</p>}
                </div>

                <div className="space-y-3">
                  {contactEmail && (
                    <a
                      href={`mailto:${contactEmail}`}
                      className="block text-center rounded-full py-3 text-sm border border-neutral-300 hover:bg-neutral-50"
                    >
                      ✉ {contactEmail}
                    </a>
                  )}
                  {contactPhone && (
                    <a
                      href={`tel:${contactPhone}`}
                      className="block text-center rounded-full py-3 text-sm border border-neutral-300 hover:bg-neutral-50"
                    >
                      ✆ {contactPhone}
                    </a>
                  )}
                  <a
                    href={`/g/${gallerySlug}`}
                    className="block text-center rounded-full py-3 text-sm font-medium text-white"
                    style={{ background: accentColor }}
                  >
                    Open full gallery
                  </a>
                </div>

                <InstallPrompt appName={appName} />

                {!hideBranding && (
                  <p className="text-center text-xs text-neutral-300 pt-2">Powered by Pixora</p>
                )}
              </div>
            ) : (
              <>
                <div className="px-4 pt-6 pb-3">
                  <h2 className="text-sm font-semibold uppercase tracking-[0.15em]">{collectionName}</h2>
                  <p className="text-xs text-neutral-400 uppercase tracking-[0.2em] mt-0.5">{brand}</p>
                </div>
                {tab === "favorites" && gridPhotos.length === 0 ? (
                  <p className="text-center text-sm text-neutral-400 py-16">No favorites yet</p>
                ) : (
                  <div className="grid grid-cols-2 gap-0.5 px-0.5">
                    {gridPhotos.map((photo, i) => {
                      const isFav = favorites.includes(photo.id);
                      return (
                        <div key={photo.id} className="relative">
                          <button
                            onClick={() => setLightbox({ list: gridPhotos, index: i })}
                            className="block w-full"
                            aria-label={photo.filename}
                          >
                            {/* eslint-disable-next-line @next/next/no-img-element */}
                            <img src={photo.url} alt={photo.filename} className="aspect-square w-full object-cover" />
                          </button>
                          <button
                            onClick={() => toggleFavorite(photo.id)}
                            aria-label={isFav ? "Remove from favorites" : "Add to favorites"}
                            className="absolute bottom-2 right-2 h-8 w-8 rounded-full bg-white/90 shadow flex items-center justify-center"
                          >
                            <HeartIcon filled={isFav} className="h-4 w-4" />
                          </button>
                        </div>
                      );
                    })}
                  </div>
                )}
              </>
            )}
          </div>
        )}
      </div>

      {/* ---------- "Link copied" note ---------- */}
      {copied && (
        <div className="fixed bottom-20 inset-x-0 flex justify-center z-40 pointer-events-none">
          <span className="bg-neutral-900 text-white text-xs px-4 py-2 rounded-full shadow">Link copied</span>
        </div>
      )}

      {/* ---------- Bottom tab bar ---------- */}
      <nav className="fixed bottom-0 inset-x-0 bg-white border-t border-neutral-200 z-40">
        <div className="max-w-md mx-auto grid grid-cols-4">
          <TabButton
            label="Home"
            active={screen === "cover" || (screen === "app" && tab === "home")}
            accentColor={accentColor}
            onClick={() => goTab("home")}
          >
            <HomeIcon className="h-6 w-6" />
          </TabButton>
          <TabButton
            label="Favorites"
            active={screen === "app" && tab === "favorites"}
            accentColor={accentColor}
            onClick={() => goTab("favorites")}
          >
            <HeartIcon filled={screen === "app" && tab === "favorites"} className="h-6 w-6" />
          </TabButton>
          <TabButton label="Share" active={false} accentColor={accentColor} onClick={share}>
            <SendIcon className="h-6 w-6" />
          </TabButton>
          <TabButton
            label="Account"
            active={screen === "app" && tab === "account"}
            accentColor={accentColor}
            onClick={() => goTab("account")}
          >
            <AccountIcon className="h-6 w-6" />
          </TabButton>
        </div>
      </nav>

      {/* ---------- Lightbox ---------- */}
      {lightbox && lightbox.list.length > 0 && (
        <Lightbox
          list={lightbox.list}
          index={Math.min(lightbox.index, lightbox.list.length - 1)}
          favorites={favorites}
          onToggleFavorite={toggleFavorite}
          onShare={share}
          onClose={() => setLightbox(null)}
          onNavigate={(index) => setLightbox((lb) => (lb ? { ...lb, index } : lb))}
        />
      )}
    </div>
  );
}

function TabButton({
  children,
  label,
  active,
  accentColor,
  onClick,
}: {
  children: React.ReactNode;
  label: string;
  active: boolean;
  accentColor: string;
  onClick: () => void;
}) {
  return (
    <button
      onClick={onClick}
      aria-label={label}
      className="flex flex-col items-center justify-center py-2.5"
      style={{ color: active ? accentColor : "#a3a3a3" }}
    >
      {children}
    </button>
  );
}

function Lightbox({
  list,
  index,
  favorites,
  onToggleFavorite,
  onShare,
  onClose,
  onNavigate,
}: {
  list: AppPhoto[];
  index: number;
  favorites: string[];
  onToggleFavorite: (id: string) => void;
  onShare: () => void;
  onClose: () => void;
  onNavigate: (index: number) => void;
}) {
  const photo = list[index];
  const isFav = favorites.includes(photo.id);
  const prev = () => onNavigate((index - 1 + list.length) % list.length);
  const next = () => onNavigate((index + 1) % list.length);

  return (
    <div className="fixed inset-0 z-50 bg-white text-neutral-900 flex flex-col">
      <div className="max-w-md mx-auto w-full flex flex-col flex-1 min-h-0">
        {/* Top bar: counter left; heart / Share / × right. No download/buy/play. */}
        <div className="flex items-center justify-between px-4 py-3">
          <span className="text-sm text-neutral-700">
            {index + 1} / {list.length}
          </span>
          <div className="flex items-center gap-5">
            <button onClick={() => onToggleFavorite(photo.id)} aria-label="Toggle favorite">
              <HeartIcon filled={isFav} className="h-6 w-6" />
            </button>
            <button onClick={onShare} className="text-sm text-neutral-700">
              Share
            </button>
            <button onClick={onClose} aria-label="Close" className="text-2xl leading-none text-neutral-700">
              ×
            </button>
          </div>
        </div>

        {/* Photo with prev/next chevrons + tap zones */}
        <div className="relative flex-1 min-h-0 flex items-center justify-center">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={photo.url} alt={photo.filename} className="max-h-full max-w-full object-contain" />
          {list.length > 1 && (
            <>
              <button
                onClick={prev}
                aria-label="Previous photo"
                className="absolute left-0 top-0 h-full w-1/4 flex items-center justify-start pl-1 text-neutral-400"
              >
                <span className="text-4xl font-light">‹</span>
              </button>
              <button
                onClick={next}
                aria-label="Next photo"
                className="absolute right-0 top-0 h-full w-1/4 flex items-center justify-end pr-1 text-neutral-400"
              >
                <span className="text-4xl font-light">›</span>
              </button>
            </>
          )}
        </div>

        <p className="text-center text-xs text-neutral-400 py-3">{photo.filename}</p>
      </div>
    </div>
  );
}

function HeartIcon({ filled, className }: { filled?: boolean; className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill={filled ? "currentColor" : "none"}
      stroke="currentColor"
      strokeWidth="1.8"
      className={className}
      aria-hidden="true"
    >
      <path
        strokeLinecap="round"
        strokeLinejoin="round"
        d="M21 8.25c0-2.485-2.099-4.5-4.688-4.5-1.935 0-3.597 1.126-4.312 2.733-.715-1.607-2.377-2.733-4.313-2.733C5.1 3.75 3 5.765 3 8.25c0 7.22 9 12 9 12s9-4.78 9-12z"
      />
    </svg>
  );
}

function HomeIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className={className} aria-hidden="true">
      <path
        strokeLinecap="round"
        strokeLinejoin="round"
        d="M3.75 6A2.25 2.25 0 016 3.75h2.25A2.25 2.25 0 0110.5 6v2.25a2.25 2.25 0 01-2.25 2.25H6a2.25 2.25 0 01-2.25-2.25V6zM3.75 15.75A2.25 2.25 0 016 13.5h2.25a2.25 2.25 0 012.25 2.25V18a2.25 2.25 0 01-2.25 2.25H6A2.25 2.25 0 013.75 18v-2.25zM13.5 6a2.25 2.25 0 012.25-2.25H18A2.25 2.25 0 0120.25 6v2.25A2.25 2.25 0 0118 10.5h-2.25a2.25 2.25 0 01-2.25-2.25V6zM13.5 15.75a2.25 2.25 0 012.25-2.25H18a2.25 2.25 0 012.25 2.25V18A2.25 2.25 0 0118 20.25h-2.25A2.25 2.25 0 0113.5 18v-2.25z"
      />
    </svg>
  );
}

function SendIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className={className} aria-hidden="true">
      <path
        strokeLinecap="round"
        strokeLinejoin="round"
        d="M6 12L3.269 3.126A59.768 59.768 0 0121.485 12 59.77 59.77 0 013.27 20.876L5.999 12zm0 0h7.5"
      />
    </svg>
  );
}

function AccountIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className={className} aria-hidden="true">
      <path
        strokeLinecap="round"
        strokeLinejoin="round"
        d="M17.982 18.725A7.488 7.488 0 0012 15.75a7.488 7.488 0 00-5.982 2.975m11.963 0a9 9 0 10-11.963 0m11.963 0A8.966 8.966 0 0112 21a8.966 8.966 0 01-5.982-2.275M15 9.75a3 3 0 11-6 0 3 3 0 016 0z"
      />
    </svg>
  );
}
