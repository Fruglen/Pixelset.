"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import InstallPrompt from "./install-prompt";
import {
  FONT_TOKENS,
  THEME_TOKENS,
  type AppCoverStyle,
  type AppFontStyle,
  type AppLayout,
  type AppTheme,
  type SocialKey,
  SOCIAL_LABELS,
} from "@/lib/mobile-app-design";

export type AppPhoto = { id: string; url: string; filename: string; width?: number | null; height?: number | null };
export type AppSocial = { key: SocialKey; url: string };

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
  layout?: AppLayout;
  theme?: AppTheme;
  fontStyle?: AppFontStyle;
  coverStyle?: AppCoverStyle;
  cta?: { label: string; url: string } | null;
  social?: AppSocial[];
  logoUrl?: string;
};

// Mobile Gallery App guest experience (spec E12 / capture §S4):
// in-app flow — cover -> photos -> lightbox, with a 4-icon bottom tab bar
// (home, favorites, share, account). The photographer's stored design drives
// it: cover style (Full / Split / Framed / Minimal), photo layout (Grid /
// Collage / Story), colour theme (Light / Dark / Warm) and font style.
// There are no download, buy or play controls. The only ways out of the app
// are the photographer's own call-to-action button (A09, set in App Settings),
// their contact buttons and social links (A10), and "Open full gallery".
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
  layout = "GRID",
  theme = "LIGHT",
  fontStyle = "CLASSIC",
  coverStyle = "FULL",
  cta = null,
  social = [],
  logoUrl = "",
}: Props) {
  const [screen, setScreen] = useState<"cover" | "app">("cover");
  const [tab, setTab] = useState<"home" | "favorites" | "account">("home");
  const [favorites, setFavorites] = useState<string[]>([]);
  const [lightbox, setLightbox] = useState<{ list: AppPhoto[]; index: number } | null>(null);
  const [copied, setCopied] = useState(false);
  const t = THEME_TOKENS[theme];
  const f = FONT_TOKENS[fontStyle];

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
        const next = prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id];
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

  const favoritePhotos = useMemo(() => photos.filter((p) => favorites.includes(p.id)), [photos, favorites]);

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
    ? new Date(eventDate).toLocaleDateString("en-US", { year: "numeric", month: "long", day: "numeric" })
    : null;

  const gridPhotos = tab === "favorites" ? favoritePhotos : photos;
  const openApp = () => {
    setTab("home");
    setScreen("app");
  };

  return (
    <div className="min-h-screen" style={{ background: t.bg, color: t.text }} data-layout={layout} data-theme={theme} data-font={fontStyle} data-cover={coverStyle}>
      <div className="max-w-md mx-auto">
        {screen === "cover" ? (
          <Cover
            coverStyle={coverStyle}
            coverUrl={coverUrl}
            logoUrl={logoUrl}
            title={collectionName}
            brand={brand}
            dateLabel={dateLabel}
            accentColor={accentColor}
            fontTitle={f.title}
            fontSmall={f.small}
            tokens={t}
            cta={cta}
            onOpen={openApp}
          />
        ) : (
          <div className="pb-28">
            {tab === "account" ? (
              <div className="px-6 pt-10 space-y-6">
                <div className="text-center space-y-1">
                  {logoUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={logoUrl} alt={brand} className="mx-auto max-h-14 max-w-[200px] object-contain mb-3" />
                  ) : (
                    <p className={`text-xs ${f.small}`} style={{ color: t.muted }}>
                      {brand}
                    </p>
                  )}
                  <h2 className={`text-2xl ${f.title}`}>{appName}</h2>
                  {greeting && (
                    <p className="text-sm pt-1" style={{ color: t.muted }}>
                      {greeting}
                    </p>
                  )}
                </div>

                {cta && <CtaButton cta={cta} accentColor={accentColor} />}

                <div className="space-y-3">
                  {contactEmail && (
                    <a
                      href={`mailto:${contactEmail}`}
                      className="flex min-h-[44px] items-center justify-center rounded px-4 text-sm border"
                      style={{ borderColor: t.line }}
                    >
                      ✉ {contactEmail}
                    </a>
                  )}
                  {contactPhone && (
                    <a
                      href={`tel:${contactPhone}`}
                      className="flex min-h-[44px] items-center justify-center rounded px-4 text-sm border"
                      style={{ borderColor: t.line }}
                    >
                      ✆ {contactPhone}
                    </a>
                  )}
                  <a
                    href={`/g/${gallerySlug}`}
                    className="flex min-h-[44px] items-center justify-center rounded px-4 text-sm font-medium border"
                    style={{ borderColor: t.line }}
                  >
                    Open full gallery
                  </a>
                </div>

                <SocialRow social={social} tokens={t} />

                <InstallPrompt appName={appName} />

                {!hideBranding && <MadeWith tokens={t} />}
              </div>
            ) : (
              <>
                <div className="px-4 pt-6 pb-4 flex items-center gap-3">
                  <div className="min-w-0 flex-1">
                    <h2 className={`text-lg leading-tight truncate ${f.title}`}>{collectionName}</h2>
                    <p className={`text-[11px] mt-1 ${f.small}`} style={{ color: t.muted }}>
                      {tab === "favorites" ? `${favoritePhotos.length} favorite${favoritePhotos.length === 1 ? "" : "s"}` : brand}
                    </p>
                  </div>
                  {logoUrl && (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={logoUrl} alt={brand} className="max-h-9 max-w-[96px] object-contain" />
                  )}
                </div>
                {tab === "favorites" && gridPhotos.length === 0 ? (
                  <p className="text-center text-sm py-16" style={{ color: t.muted }}>
                    No favorites yet. Tap the heart on any photo.
                  </p>
                ) : (
                  <PhotoLayout
                    layout={layout}
                    photos={gridPhotos}
                    favorites={favorites}
                    surface={t.surface}
                    onOpen={(i) => setLightbox({ list: gridPhotos, index: i })}
                    onToggleFavorite={toggleFavorite}
                  />
                )}
                {tab === "home" && (cta || social.length > 0 || !hideBranding) && (
                  <div className="px-6 pt-10 pb-4 space-y-5 text-center">
                    {cta && <CtaButton cta={cta} accentColor={accentColor} />}
                    <SocialRow social={social} tokens={t} />
                    {!hideBranding && <MadeWith tokens={t} />}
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
          <span className="bg-neutral-900 text-white text-xs px-4 py-2 rounded shadow">Link copied</span>
        </div>
      )}

      {/* ---------- Bottom tab bar ---------- */}
      <nav className="fixed bottom-0 inset-x-0 border-t z-40" style={{ background: t.bar, borderColor: t.line }}>
        <div className="max-w-md mx-auto grid grid-cols-4 pb-[env(safe-area-inset-bottom)]">
          <TabButton label="Home" active={screen === "cover" || (screen === "app" && tab === "home")} accentColor={accentColor} idle={t.muted} onClick={() => goTab("home")}>
            <HomeIcon className="h-6 w-6" />
          </TabButton>
          <TabButton label="Favorites" active={screen === "app" && tab === "favorites"} accentColor={accentColor} idle={t.muted} onClick={() => goTab("favorites")}>
            <HeartIcon filled={screen === "app" && tab === "favorites"} className="h-6 w-6" />
          </TabButton>
          <TabButton label="Share" active={false} accentColor={accentColor} idle={t.muted} onClick={share}>
            <SendIcon className="h-6 w-6" />
          </TabButton>
          <TabButton label="Account" active={screen === "app" && tab === "account"} accentColor={accentColor} idle={t.muted} onClick={() => goTab("account")}>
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
          tokens={t}
          onToggleFavorite={toggleFavorite}
          onShare={share}
          onClose={() => setLightbox(null)}
          onNavigate={(index) => setLightbox((lb) => (lb ? { ...lb, index } : lb))}
        />
      )}
    </div>
  );
}

type Tokens = (typeof THEME_TOKENS)[AppTheme];

// ------------------------------------------------------------------ cover (A06)

function Cover({
  coverStyle,
  coverUrl,
  logoUrl,
  title,
  brand,
  dateLabel,
  accentColor,
  fontTitle,
  fontSmall,
  tokens,
  cta,
  onOpen,
}: {
  coverStyle: AppCoverStyle;
  coverUrl: string;
  logoUrl: string;
  title: string;
  brand: string;
  dateLabel: string | null;
  accentColor: string;
  fontTitle: string;
  fontSmall: string;
  tokens: Tokens;
  cta: { label: string; url: string } | null;
  onOpen: () => void;
}) {
  const photo = (cls: string) =>
    coverUrl ? (
      // eslint-disable-next-line @next/next/no-img-element
      <img src={coverUrl} alt={title} className={`${cls} object-cover`} />
    ) : (
      <div className={cls} style={{ background: accentColor }} />
    );

  if (coverStyle === "FULL") {
    return (
      <div className="relative h-[100dvh] overflow-hidden bg-neutral-900" data-cover-style="FULL">
        {photo("absolute inset-0 w-full h-full")}
        <div className="absolute inset-0 bg-gradient-to-t from-black/65 via-black/10 to-black/35" />
        {logoUrl && (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={logoUrl} alt={brand} className="absolute top-8 left-1/2 -translate-x-1/2 max-h-12 max-w-[180px] object-contain drop-shadow" />
        )}
        <div className="absolute inset-0 flex flex-col items-center justify-center text-center px-6 pb-20 text-white">
          {dateLabel && <p className={`text-[11px] text-white/85 mb-3 ${fontSmall}`}>{dateLabel}</p>}
          <h1 className={`text-3xl leading-snug ${fontTitle}`}>{title}</h1>
          <CoverButtons onOpen={onOpen} cta={cta} light fontSmall={fontSmall} accentColor={accentColor} />
        </div>
        {!logoUrl && <p className={`absolute bottom-20 inset-x-0 text-center text-[11px] text-white/80 ${fontSmall}`}>{brand}</p>}
      </div>
    );
  }

  const textBlock = (
    <div className="text-center px-6">
      {logoUrl ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={logoUrl} alt={brand} className="mx-auto max-h-12 max-w-[180px] object-contain mb-4" />
      ) : (
        <p className={`text-[11px] mb-3 ${fontSmall}`} style={{ color: tokens.muted }}>
          {brand}
        </p>
      )}
      <h1 className={`text-3xl leading-snug ${fontTitle}`}>{title}</h1>
      {dateLabel && (
        <p className={`text-[11px] mt-3 ${fontSmall}`} style={{ color: tokens.muted }}>
          {dateLabel}
        </p>
      )}
      <CoverButtons onOpen={onOpen} cta={cta} fontSmall={fontSmall} accentColor={accentColor} />
    </div>
  );

  if (coverStyle === "SPLIT") {
    return (
      <div className="h-[100dvh] flex flex-col" data-cover-style="SPLIT">
        <div className="relative h-[58dvh] shrink-0 overflow-hidden">{photo("absolute inset-0 w-full h-full")}</div>
        <div className="flex-1 flex items-center justify-center pb-16">{textBlock}</div>
      </div>
    );
  }

  if (coverStyle === "FRAMED") {
    return (
      <div className="min-h-[100dvh] flex flex-col items-center justify-center gap-8 px-8 pt-10 pb-24" data-cover-style="FRAMED">
        <div className="w-full p-2 border shadow-sm" style={{ borderColor: tokens.line, background: tokens.surface }}>
          {photo("w-full aspect-[4/5]")}
        </div>
        {textBlock}
      </div>
    );
  }

  // MINIMAL: no photo, type only
  return (
    <div className="min-h-[100dvh] flex flex-col items-center justify-center pb-20" data-cover-style="MINIMAL">
      <div className="h-px w-10 mb-8" style={{ background: accentColor }} />
      {textBlock}
    </div>
  );
}

function CoverButtons({
  onOpen,
  cta,
  light,
  fontSmall,
  accentColor,
}: {
  onOpen: () => void;
  cta: { label: string; url: string } | null;
  light?: boolean;
  fontSmall: string;
  accentColor: string;
}) {
  return (
    <div className="mt-8 flex flex-col items-center gap-3">
      <button
        onClick={onOpen}
        className={`min-h-[44px] border text-xs px-8 transition-colors ${fontSmall} ${light ? "border-white text-white hover:bg-white/10" : "hover:opacity-80"}`}
        style={light ? undefined : { borderColor: accentColor, color: accentColor }}
      >
        View Photos
      </button>
      {cta && (
        <a
          href={cta.url}
          target={cta.url.startsWith("https:") ? "_blank" : undefined}
          rel="noopener noreferrer"
          className={`min-h-[44px] inline-flex items-center px-4 text-xs underline underline-offset-4 ${light ? "text-white/90" : ""}`}
        >
          {cta.label}
        </a>
      )}
    </div>
  );
}

// ------------------------------------------------------------------ photos (A05)

function PhotoLayout({
  layout,
  photos,
  favorites,
  surface,
  onOpen,
  onToggleFavorite,
}: {
  layout: AppLayout;
  photos: AppPhoto[];
  favorites: string[];
  surface: string;
  onOpen: (index: number) => void;
  onToggleFavorite: (id: string) => void;
}) {
  const tile = (photo: AppPhoto, i: number, imgClass: string) => {
    const isFav = favorites.includes(photo.id);
    const ratio = photo.width && photo.height ? `${photo.width} / ${photo.height}` : undefined;
    return (
      <div key={photo.id} className={`relative ${isFav ? "pick-ring-inset" : ""}`} style={{ background: surface }}>
        {/* Contact sheet: frame number on each photo, red once it is a favorite */}
        <span className={`frame-tag absolute top-1 left-1 z-[1] pointer-events-none ${isFav ? "is-picked" : ""}`} aria-hidden="true">
          {String(i + 1).padStart(3, "0")}
        </span>
        <button onClick={() => onOpen(i)} className="block w-full" aria-label={photo.filename}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={photo.url}
            alt={photo.filename}
            loading={i < 6 ? "eager" : "lazy"}
            className={imgClass}
            style={layout === "GRID" ? undefined : { aspectRatio: ratio }}
          />
        </button>
        <button
          onClick={() => onToggleFavorite(photo.id)}
          aria-label={isFav ? "Remove from favorites" : "Add to favorites"}
          className="absolute bottom-0 right-0 h-11 w-11 flex items-center justify-center"
        >
          <span className={`h-8 w-8 rounded-full flex items-center justify-center ${isFav ? "bg-brand-500 text-white" : "bg-white/90 text-neutral-900"}`}>
            <HeartIcon filled={isFav} className="h-4 w-4" />
          </span>
        </button>
      </div>
    );
  };

  if (layout === "STORY") {
    return (
      <div className="space-y-3 px-3" data-photo-layout="STORY">
        {photos.map((p, i) => tile(p, i, "w-full h-auto object-cover"))}
      </div>
    );
  }

  if (layout === "MASONRY") {
    // Two columns; each photo goes to the shorter column so reading order stays close to the chosen order.
    const cols: { items: { p: AppPhoto; i: number }[]; h: number }[] = [
      { items: [], h: 0 },
      { items: [], h: 0 },
    ];
    photos.forEach((p, i) => {
      const r = p.width && p.height ? p.height / p.width : 1;
      const col = cols[0].h <= cols[1].h ? cols[0] : cols[1];
      col.items.push({ p, i });
      col.h += r;
    });
    return (
      <div className="grid grid-cols-2 gap-1 px-1" data-photo-layout="MASONRY">
        {cols.map((c, ci) => (
          <div key={ci} className="space-y-1">
            {c.items.map(({ p, i }) => tile(p, i, "w-full h-auto object-cover"))}
          </div>
        ))}
      </div>
    );
  }

  return (
    <div className="grid grid-cols-2 gap-0.5 px-0.5" data-photo-layout="GRID">
      {photos.map((p, i) => tile(p, i, "aspect-square w-full object-cover"))}
    </div>
  );
}

// ------------------------------------------------------------------ CTA, links, branding (A09-A11)

function CtaButton({ cta, accentColor }: { cta: { label: string; url: string }; accentColor: string }) {
  return (
    <a
      href={cta.url}
      target={cta.url.startsWith("https:") ? "_blank" : undefined}
      rel="noopener noreferrer"
      data-app-cta
      className="flex min-h-[48px] w-full items-center justify-center rounded px-5 text-sm font-medium text-white shadow-sm"
      style={{ background: accentColor }}
    >
      {cta.label}
    </a>
  );
}

function SocialRow({ social, tokens }: { social: AppSocial[]; tokens: Tokens }) {
  if (!social.length) return null;
  return (
    <div className="flex flex-wrap justify-center gap-2" data-app-social>
      {social.map((s) => (
        <a
          key={s.key}
          href={s.url}
          target="_blank"
          rel="noopener noreferrer"
          aria-label={SOCIAL_LABELS[s.key]}
          title={SOCIAL_LABELS[s.key]}
          className="h-11 w-11 rounded-full border flex items-center justify-center"
          style={{ borderColor: tokens.line }}
        >
          <SocialIcon name={s.key} className="h-5 w-5" />
        </a>
      ))}
    </div>
  );
}

function MadeWith({ tokens }: { tokens: Tokens }) {
  return (
    <p className="text-center text-xs pt-2" style={{ color: tokens.muted }} data-made-with>
      Made with Pixora
    </p>
  );
}

export function SocialIcon({ name, className }: { name: SocialKey; className?: string }) {
  const common = {
    viewBox: "0 0 24 24",
    fill: "none",
    stroke: "currentColor",
    strokeWidth: 1.7,
    strokeLinecap: "round" as const,
    strokeLinejoin: "round" as const,
    className,
    "aria-hidden": true,
  };
  switch (name) {
    case "instagram":
      return (
        <svg {...common}>
          <rect x="3.5" y="3.5" width="17" height="17" rx="5" />
          <circle cx="12" cy="12" r="4" />
          <circle cx="17.2" cy="6.8" r="0.9" fill="currentColor" stroke="none" />
        </svg>
      );
    case "facebook":
      return (
        <svg {...common}>
          <path d="M14.5 8H16V4.5h-2.2C11.6 4.5 10.5 6 10.5 8v2.5H8V14h2.5v6.5H14V14h2.3l.5-3.5H14V8.6c0-.4.2-.6.5-.6z" />
        </svg>
      );
    case "tiktok":
      return (
        <svg {...common}>
          <path d="M14 3.5v11.2a3.3 3.3 0 1 1-3.3-3.3" />
          <path d="M14 3.5c.4 2.6 2.1 4.2 4.8 4.4" />
        </svg>
      );
    case "pinterest":
      return (
        <svg {...common}>
          <circle cx="12" cy="12" r="8.5" />
          <path d="M11 9.5c.9-1.6 4.6-1.3 4.6 1.6 0 2.2-1.5 3.6-3 3.6-.9 0-1.6-.6-1.4-1.5M11.6 11 9.5 20" />
        </svg>
      );
    case "youtube":
      return (
        <svg {...common}>
          <rect x="2.5" y="5.5" width="19" height="13" rx="3.5" />
          <path d="M10.3 9.2v5.6l4.6-2.8z" fill="currentColor" stroke="none" />
        </svg>
      );
    default:
      return (
        <svg {...common}>
          <circle cx="12" cy="12" r="8.5" />
          <path d="M3.5 12h17M12 3.5c2.4 2.4 3.4 5.3 3.4 8.5s-1 6.1-3.4 8.5c-2.4-2.4-3.4-5.3-3.4-8.5s1-6.1 3.4-8.5z" />
        </svg>
      );
  }
}

// ------------------------------------------------------------------ chrome

function TabButton({
  children,
  label,
  active,
  accentColor,
  idle,
  onClick,
}: {
  children: React.ReactNode;
  label: string;
  active: boolean;
  accentColor: string;
  idle: string;
  onClick: () => void;
}) {
  return (
    <button
      onClick={onClick}
      aria-label={label}
      className="flex min-h-[48px] flex-col items-center justify-center py-2.5"
      style={{ color: active ? accentColor : idle }}
    >
      {children}
    </button>
  );
}

function Lightbox({
  list,
  index,
  favorites,
  tokens,
  onToggleFavorite,
  onShare,
  onClose,
  onNavigate,
}: {
  list: AppPhoto[];
  index: number;
  favorites: string[];
  tokens: Tokens;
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
    <div className="fixed inset-0 z-50 flex flex-col" style={{ background: tokens.bg, color: tokens.text }}>
      <div className="max-w-md mx-auto w-full flex flex-col flex-1 min-h-0">
        {/* Top bar: counter left; heart / Share / × right. No download/buy/play. */}
        <div className="flex items-center justify-between px-2">
          <span className="text-sm px-2" style={{ color: tokens.muted }}>
            {index + 1} / {list.length}
          </span>
          <div className="flex items-center">
            <button onClick={() => onToggleFavorite(photo.id)} aria-label="Toggle favorite" className="h-11 w-11 flex items-center justify-center">
              <HeartIcon filled={isFav} className="h-6 w-6" />
            </button>
            <button onClick={onShare} className="min-h-[44px] px-3 text-sm">
              Share
            </button>
            <button onClick={onClose} aria-label="Close" className="h-11 w-11 text-2xl leading-none">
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
                className="absolute left-0 top-0 h-full w-1/4 flex items-center justify-start pl-1"
                style={{ color: tokens.muted }}
              >
                <span className="text-4xl font-light">‹</span>
              </button>
              <button
                onClick={next}
                aria-label="Next photo"
                className="absolute right-0 top-0 h-full w-1/4 flex items-center justify-end pr-1"
                style={{ color: tokens.muted }}
              >
                <span className="text-4xl font-light">›</span>
              </button>
            </>
          )}
        </div>

        <p className="text-center text-xs py-3" style={{ color: tokens.muted }}>
          {photo.filename}
        </p>
      </div>
    </div>
  );
}

function HeartIcon({ filled, className }: { filled?: boolean; className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill={filled ? "currentColor" : "none"} stroke="currentColor" strokeWidth="1.8" className={className} aria-hidden="true">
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
        d="M3.75 6A2.25 2.25 0 016 3.75h2.25A2.25 2.25 0 0110.5 6v2.25a2.25 2.25 0 01-2.25 2.25H6a2.25 2.25 0 01-2.25-2.25V6zM3.75 15.75A2.25 2.25 0 016 13.5h2.25a2.25 2.25 0 012.25 2.25V18a2.25 2.25 0 01-2.25 2.25H6A2.25 2.25 0 013.75 18v-2.25zM13.5 6a2.25 2.25 0 012.25-2.25H18A2.25 2.25 0 0120.25 6v2.25A2.25 2.25 0 0118 10.5h-2.25a2.25 2.25 0 01-2.25-2.25V6zM13.5 15.75a2.25 2.25 0 012.25-2.25H18a2.25 2.25 0 012.25 2.25V18A2.25 2.25 0 0118 20.25h-2.25a2.25 2.25 0 01-2.25-2.25v-2.25z"
      />
    </svg>
  );
}

function SendIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className={className} aria-hidden="true">
      <path strokeLinecap="round" strokeLinejoin="round" d="M6 12L3.269 3.126A59.768 59.768 0 0121.485 12 59.77 59.77 0 013.27 20.876L5.999 12zm0 0h7.5" />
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
