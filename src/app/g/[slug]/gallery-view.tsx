"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { formatTimecode } from "@/lib/utils";
import { galleryDateLocale, galleryT } from "@/lib/gallery-i18n";
import { FILM_TYPE_KEYS, isFilmType } from "@/lib/film-types";
import { ArrowLeftIcon, CartIcon, CreditCardIcon, DownloadIcon, HeartIcon, PlayIcon, ShareIcon } from "@/components/icons";
import { useRouter } from "next/navigation";
import { useGalleryStore, type StoreData } from "./store-client";
import Slideshow from "./slideshow";
import { EmbedFrame, PlayerControls, SignupPopup } from "./gallery-extras";

export type GalleryPhoto = {
  id: string;
  url: string;
  filename: string;
  width: number | null;
  height: number | null;
  isPrivate: boolean;
  mediaType: string; // IMAGE | VIDEO | RAW
  durationSec: number | null;
  posterUrl: string;
  fileSize: number | null;
  starred?: boolean;
  filmType?: string; // GLE-143: video film-type label ("" = none)
  // GLE-172: photographer-defined film chapters (videos only)
  chapters?: { id: string; title: string; startSeconds: number }[];
  // GLE-175: this film's downloads are turned off by the photographer
  downloadDisabled?: boolean;
  wm?: boolean; // Phase 5B: preview carries the watermark, rendered server side
  pv?: string; // Phase 5B platform: preview rendition version (size-quality)
  maxW?: number; // Phase 5B platform: longest preview edge chosen by the photographer
  qs?: string; // GLE-116: Quick Share token, required on rendition URLs
  capturedAt?: string | null; // G69: EXIF capture time
  embedUrl?: string; // G15: YouTube/Vimeo player URL (mediaType EMBED)
  sources?: { q: string; label: string; url: string }[]; // G12: film qualities, best first
  hidden?: boolean; // G32: hidden from guests by the client
};

/** Best displayable image source for a media item ("" = none, show a tile). */
function displaySrc(p: GalleryPhoto, width = 1600): string {
  const w = p.maxW ? Math.min(width, p.maxW) : width;
  if (p.wm && (p.mediaType === "IMAGE" || p.posterUrl)) return `/api/wm/${p.id}?w=${w}${p.pv ? `&v=${p.pv}` : ""}${p.qs ? `&qs=${encodeURIComponent(p.qs)}` : ""}`;
  // Phase 5B platform: sized, photographer controlled preview renditions (GIFs keep their animation).
  // GLE-115: a Quick Share rendition URL carries its token, keep it intact.
  if (p.mediaType === "IMAGE" && p.url.includes("qs=")) return p.url;
  if (p.mediaType === "IMAGE" && p.pv && p.url && !/\.gif$/i.test(p.url)) return `/api/preview/${p.id}?w=${w}&v=${p.pv}`;
  if (p.mediaType === "IMAGE") return p.url;
  return p.posterUrl;
}

// Phase 5B platform: device aware download help for clients on phones.
type Device = "ios" | "android" | "desktop";
function detectDevice(): Device {
  if (typeof navigator === "undefined") return "desktop";
  const ua = navigator.userAgent;
  if (/iPhone|iPad|iPod/i.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1)) return "ios";
  if (/Android/i.test(ua)) return "android";
  return "desktop";
}
function canShareFiles(): boolean {
  try {
    return typeof navigator !== "undefined" && !!navigator.canShare && navigator.canShare({ files: [new File([""], "x.jpg", { type: "image/jpeg" })] });
  } catch {
    return false;
  }
}

function formatBytes(bytes: number | null): string {
  if (!bytes || bytes <= 0) return "";
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function formatDuration(sec: number | null): string {
  if (!sec || sec <= 0) return "";
  const m = Math.floor(sec / 60);
  const s = Math.round(sec % 60);
  return `${m}:${String(s).padStart(2, "0")}`;
}
export type GalleryData = {
  id: string;
  slug: string;
  name: string;
  hideBranding?: boolean; // Night build (Pricing lane): remove branding plan unlock
  // Gallery build 2026-12-11
  showFilenames: boolean;
  clientCanHide: boolean;
  canHide: boolean;
  pinSingle: boolean;
  emailSingle: boolean;
  singleSize: string;
  downloadsLeft: number | null;
  downloadCapTotal: number | null;
  downloadedIds: string[];
  signupPopup: boolean;
  signupPopupDelay: number;
  assistCards: string[];
  favoriteLimit: number | null;
  presetLists: { id: string; name: string; instructions: string; selectionLimit: number | null }[];
  sharedList?: { name: string; by: string; photoIds: string[] } | null;
  eventDate: string | null;
  brand: string;
  brandLogoUrl?: string; // Phase 5B platform: account brand logo
  watermark: boolean;
  watermarkText: string;
  coverStyle: string;
  coverUrl: string;
  coverMediaType: string; // IMAGE | VIDEO, an uploaded video can be the cover
  coverVideoUrl: string;
  focalX: number;
  focalY: number;
  gridStyle: string;
  thumbSize: string;
  gridSpacing: string;
  downloadEnabled: boolean;
  videoDownloadEnabled: boolean;
  pinEnabled: boolean;
  freeDownloadCap: number | null;
  downloadSizes: string[];
  allowSingle: boolean;
  allowZip: boolean;
  isOwner: boolean;
  collectionId: string;
  campaignOptIn: boolean;
  // Final pass: gallery experience switches + coupon banners (Collection fields)
  banners: { id: string; code: string; text: string }[];
  favoritesEnabled: boolean;
  navStyle: string; // text | icons | iconsText
  socialSharing: boolean;
  galleryAssist: boolean;
  emailedDownloadAll: boolean;
  coverAnimation: boolean;
  language: string;
  isQuickShare: boolean;
  quickShareToken: string;
  store: StoreData | null;
  slideshowEnabled: boolean;
  slideshowMusicUrl: string;
  hasExclusiveSets: boolean;
  tvCode?: string; // GLE-145: Watch on TV pairing code ("" = off)
  accessGroup?: { name: string; canDownload: boolean } | null; // Phase 5B platform
  hasAccessGroups?: boolean;
  viewerEmail: string;
  needsVerification?: boolean; // GLE-122: typed email carries ownership not yet confirmed
  viewerName: string;
  sets: { id: string; name: string; clientExclusive: boolean; description?: string; downloadEnabled?: boolean; photos: GalleryPhoto[] }[];
  comments: { id: string; photoId: string; authorName: string; body: string; timecodeSec?: number | null; createdAt: string }[];
  lists: {
    id: string;
    name: string;
    selectionLimit: number | null;
    instructions?: string;
    shareToken?: string;
    submittedAt: string | null;
    favorites: { photoId: string; note: string }[];
  }[];
};

function sizeLabel(t: ReturnType<typeof galleryT>["t"], s: string): string {
  if (s === "original") return t("sizeOriginal");
  if (s === "high3600") return t("sizeHigh", { px: 3600 });
  // Download fix 2026-12-10: distinct tier names — 2048 is Medium, smaller
  // web sizes keep the Web label.
  if (s === "web2048") return t("sizeMedium", { px: 2048 });
  const m = s.match(/^web(\d+)$/);
  return m ? t("sizeWeb", { px: m[1] }) : s;
}

// Download fix 2026-12-10: output formats for resized image downloads.
const DOWNLOAD_FORMATS: { id: "jpg" | "png" | "webp"; label: string }[] = [
  { id: "jpg", label: "JPEG" },
  { id: "png", label: "PNG" },
  { id: "webp", label: "WebP" },
];

/** GLE-143: translated film-type label for a video, "" when it has none. */
function filmLabel(t: ReturnType<typeof galleryT>["t"], p: GalleryPhoto): string {
  return p.mediaType === "VIDEO" && isFilmType(p.filmType) ? t(FILM_TYPE_KEYS[p.filmType]) : "";
}

// GLE-144: how long the title card shows between Play All items.
const TITLE_CARD_MS = 1600;

function videoEmbedUrl(url: string): string {
  const yt = url.match(/(?:youtube\.com\/watch\?v=|youtu\.be\/)([\w-]{6,})/);
  if (yt) return `https://www.youtube.com/embed/${yt[1]}?autoplay=1&mute=1&loop=1&playlist=${yt[1]}&controls=0`;
  const vimeo = url.match(/vimeo\.com\/(\d+)/);
  if (vimeo) return `https://player.vimeo.com/video/${vimeo[1]}?autoplay=1&muted=1&loop=1&background=1`;
  return "";
}

export default function GalleryView({ data }: { data: GalleryData }) {
  const router = useRouter();
  // Fix batch 2026-11-20: interface strings follow the gallery language (user content is never translated)
  const { t, te } = useMemo(() => galleryT(data.language), [data.language]);
  const [lists, setLists] = useState(data.lists);
  const [comments, setComments] = useState(data.comments);
  const [activeSet, setActiveSet] = useState<string | "all">("all");
  const [lightboxIdx, setLightboxIdx] = useState<number | null>(null);
  const [showFavorites, setShowFavorites] = useState(false);
  const [activeListId, setActiveListId] = useState(lists[0]?.id ?? "");
  const [identify, setIdentify] = useState<{ open: boolean; then: (() => void) | null }>({
    open: false,
    then: null,
  });
  const [idEmail, setIdEmail] = useState("");
  const [idName, setIdName] = useState("");
  const [idOptIn, setIdOptIn] = useState(false);
  // GLE-122 (H7): one-time code for emails that carry ownership
  const [verifyOpen, setVerifyOpen] = useState(false);
  const [verifySent, setVerifySent] = useState(false);
  const [verifyCode, setVerifyCode] = useState("");
  const [verifyError, setVerifyError] = useState("");
  const [verifyBusy, setVerifyBusy] = useState(false);
  const [verifyDismissed, setVerifyDismissed] = useState(false);
  const [verifyEmail, setVerifyEmail] = useState(data.viewerEmail);
  const [download, setDownload] = useState<{ photoId: string | null; all: boolean; listId?: string } | null>(null);
  // GLE-175: per-film download variant (original file vs mobile-friendly MP4)
  const [dlVariant, setDlVariant] = useState<"original" | "mobile">("original");
  const [pin, setPin] = useState("");
  const [dlSize, setDlSize] = useState(data.downloadSizes[0] ?? "original");
  // Download fix 2026-12-10: format choice for resized image downloads.
  const [dlFmt, setDlFmt] = useState<"jpg" | "png" | "webp">("jpg");
  const [dlError, setDlError] = useState("");
  const [dlBusy, setDlBusy] = useState(false);
  const [exclusiveOpen, setExclusiveOpen] = useState(false);
  const [exEmail, setExEmail] = useState("");
  const [exPassword, setExPassword] = useState("");
  const [exError, setExError] = useState("");
  const [commentDraft, setCommentDraft] = useState("");
  // Fix batch 2026-11-20: video timecode comments
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const [videoTime, setVideoTime] = useState(0);
  // GLE-172: real duration from the loaded video (durationSec can be missing)
  const [videoDur, setVideoDur] = useState(0);
  // GLE-146: playback time captured by "Add note at…" (null = a plain comment)
  const [noteTime, setNoteTime] = useState<number | null>(null);
  const commentRef = useRef<HTMLTextAreaElement | null>(null);
  // GLE-144: Play All playlist mode inside the lightbox
  const [playAll, setPlayAll] = useState(false);
  // Index whose title card has finished; the card shows until this matches lightboxIdx.
  const [cardDoneIdx, setCardDoneIdx] = useState<number | null>(null);
  const titleCard = playAll && lightboxIdx !== null && cardDoneIdx !== lightboxIdx;
  const [noteDraftFor, setNoteDraftFor] = useState<string | null>(null);
  const [noteDraft, setNoteDraft] = useState("");
  const [slideshowOpen, setSlideshowOpen] = useState(false);
  const [ownerMsg, setOwnerMsg] = useState("");
  const [ownerBusy, setOwnerBusy] = useState(false);
  // Phase 5B platform: mobile downloads and access groups
  const [device, setDevice] = useState<Device>("desktop");
  const [prepared, setPrepared] = useState<{ file: File; url: string; share: boolean } | null>(null);
  const [dlEmail, setDlEmail] = useState(data.viewerEmail);
  const [dlNeedsEmail, setDlNeedsEmail] = useState(false);
  const [dlParts, setDlParts] = useState<{ part: number; files: number }[] | null>(null);
  const [dlQueued, setDlQueued] = useState("");
  const [groupOpen, setGroupOpen] = useState(false);
  const [groupCode, setGroupCode] = useState("");
  const [groupError, setGroupError] = useState("");
  // Final pass: Gallery Assist dismissal (per gallery, this browser) + share menu
  const [assistOff, setAssistOff] = useState(true);
  // G61: a shared favorite list narrows the grid to that list's photos.
  const [sharedOnly, setSharedOnly] = useState(!!data.sharedList);
  const [shareOpen, setShareOpen] = useState(false);
  const [shareCopied, setShareCopied] = useState(false);
  // GLE-227 batch (Part E): PRINT STORE header menu, lightbox comments
  // toggle (comments live behind it now, not a persistent sidebar), and the
  // download dialog's auth-first step (email + PIN before size choices).
  const [storeMenuOpen, setStoreMenuOpen] = useState(false);
  const [lbCommentsOpen, setLbCommentsOpen] = useState(false);
  const [dlAuthed, setDlAuthed] = useState(false);
  useEffect(() => {
    try {
      setAssistOff(localStorage.getItem(`px-assist-${data.id}`) === "1");
    } catch {
      setAssistOff(false);
    }
  }, [data.id]);
  const iconsOnly = data.navStyle === "icons";
  // Mobile fix 2026-12-10: the lightbox asks for a rendition sized to this
  // screen (width × devicePixelRatio, snapped up by the preview route)
  // instead of always 3200px — phones were downloading desktop-sized files.
  const [lbWidth, setLbWidth] = useState(2048);
  useEffect(() => {
    const px = Math.ceil(window.innerWidth * Math.min(3, window.devicePixelRatio || 1));
    setLbWidth(Math.max(1024, Math.min(3200, px)));
  }, []);
  // GLE-145: the host the TV should type, read in the browser so SSR never guesses it.
  const [tvHost, setTvHost] = useState("");
  useEffect(() => setTvHost(window.location.host), []);
  function dismissAssist() {
    setAssistOff(true);
    try {
      localStorage.setItem(`px-assist-${data.id}`, "1");
    } catch {}
  }
  useEffect(() => setDevice(detectDevice()), []);
  const storePhotos = useMemo(() => data.sets.flatMap((st) => st.photos), [data.sets]);
  const storeApi = useGalleryStore(data.slug, data.store, data.language, data.campaignOptIn ? t("optIn", { brand: data.brand }) : "", storePhotos);

  const viewerEmail = data.viewerEmail;

  // GLE-122: lists appear once the server confirms ownership after a refresh.
  useEffect(() => setLists(data.lists), [data.lists]);

  // Log a gallery view once per mount (skip owner preview)
  useEffect(() => {
    if (!data.isOwner) {
      fetch(`/api/gallery/${data.slug}/view`, { method: "POST" }).catch(() => {});
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const visibleSets = data.sets.filter((s) => s.photos.length > 0);
  const photos = useMemo(() => {
    const base = (activeSet === "all" ? visibleSets.flatMap((s) => s.photos) : visibleSets.find((s) => s.id === activeSet)?.photos) ?? [];
    if (sharedOnly && data.sharedList) {
      const ids = new Set(data.sharedList.photoIds);
      return base.filter((p) => ids.has(p.id));
    }
    return base;
  }, [activeSet, visibleSets, sharedOnly, data.sharedList]);

  const activeList = lists.find((l) => l.id === activeListId) ?? lists[0] ?? null;
  const favoritedIds = new Set(activeList?.favorites.map((f) => f.photoId) ?? []);

  const requireIdentity = useCallback(
    (then: () => void) => {
      if (viewerEmail) then();
      else setIdentify({ open: true, then });
    },
    [viewerEmail]
  );

  async function submitIdentify(e: React.FormEvent) {
    e.preventDefault();
    const res = await fetch(`/api/gallery/${data.slug}/unlock`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ mode: "identify", email: idEmail, name: idName, optIn: data.campaignOptIn && idOptIn }),
    });
    if (res.ok) {
      const result = await res.json().catch(() => ({}));
      setIdentify({ open: false, then: null });
      router.refresh();
      if (result.needsVerification) {
        setVerifyEmail(idEmail.toLowerCase().trim());
        setVerifyOpen(true);
        void requestVerifyCode();
      }
    }
  }

  async function requestVerifyCode() {
    setVerifyBusy(true);
    setVerifyError("");
    const res = await fetch(`/api/gallery/${data.slug}/unlock`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ mode: "verify-request" }),
    }).catch(() => null);
    setVerifyBusy(false);
    if (res?.ok) {
      const result = await res.json().catch(() => ({}));
      if (result.required === false) {
        // GLE-151: verification is not (or no longer) required — e.g. no email
        // service is configured, so the gate degrades instead of dead-ending.
        setVerifyOpen(false);
        setVerifySent(false);
        router.refresh();
        return;
      }
      setVerifySent(true);
      setVerifyCode("");
    } else {
      const err = res ? await res.json().catch(() => ({})) : {};
      setVerifyError(te(err.error, t("somethingWrong")));
    }
  }

  async function submitVerifyCode(e: React.FormEvent) {
    e.preventDefault();
    setVerifyBusy(true);
    setVerifyError("");
    const res = await fetch(`/api/gallery/${data.slug}/unlock`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ mode: "verify-confirm", code: verifyCode }),
    }).catch(() => null);
    setVerifyBusy(false);
    if (res?.ok) {
      setVerifyOpen(false);
      setVerifySent(false);
      setVerifyCode("");
      router.refresh();
    } else if (res?.status === 429) {
      const err = await res.json().catch(() => ({}));
      setVerifyError(te(err.error, t("somethingWrong")));
    } else {
      setVerifyError(t("verifyFailed"));
    }
  }

  function openVerify() {
    setVerifyEmail(viewerEmail);
    setVerifyError("");
    setVerifyOpen(true);
  }

  async function createList(name: string, limitStr: string, presetId = "") {
    const res = await fetch(`/api/gallery/${data.slug}/favorites`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name, selectionLimit: limitStr ? Number(limitStr) : null, ...(presetId ? { presetId } : {}) }),
    });
    if (res.ok) {
      const created = await res.json();
      if (created.existing) {
        router.refresh();
        setActiveListId(created.id);
        return;
      }
      setLists((prev) => [
        ...prev,
        { id: created.id, name: created.name ?? name, selectionLimit: created.selectionLimit ?? null, instructions: created.instructions ?? "", shareToken: "", submittedAt: null, favorites: [] },
      ]);
      setActiveListId(created.id);
    } else if (res.status === 403) {
      const err = await res.json().catch(() => ({}));
      if (err.needsVerification) openVerify();
    }
  }

  async function toggleFavorite(photoId: string) {
    requireIdentity(async () => {
      let listId = activeList?.id;
      if (!listId) {
        // Auto-create a first list
        const res = await fetch(`/api/gallery/${data.slug}/favorites`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ name: t("myFavorites"), selectionLimit: null }),
        });
        if (!res.ok) {
          const err = await res.json().catch(() => ({}));
          if (err.needsVerification) openVerify();
          return;
        }
        const created = await res.json();
        listId = created.id as string;
        setLists((prev) => [...prev, { id: listId!, name: t("myFavorites"), selectionLimit: null, submittedAt: null, favorites: [] }]);
        setActiveListId(listId);
      }
      const res = await fetch(`/api/gallery/lists/${listId}/toggle`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ photoId }),
      });
      if (res.ok) {
        const result = await res.json();
        const ln = lists.find((l) => l.id === listId)?.name || t("myFavorites");
        setFavToast({ text: result.favorited ? `Added to ${ln}` : `Removed from ${ln}`, at: Date.now() });
        setLists((prev) =>
          prev.map((l) =>
            l.id === listId
              ? {
                  ...l,
                  favorites: result.favorited
                    ? [...l.favorites, { photoId, note: "" }]
                    : l.favorites.filter((f) => f.photoId !== photoId),
                }
              : l
          )
        );
      } else {
        const err = await res.json().catch(() => ({}));
        if (err.needsVerification) openVerify();
        else if (err.error) alert(te(err.error));
      }
    });
  }

  // G56: rename a list. G61: make (or fetch) its share link.
  async function renameList(listId: string, name: string): Promise<string | null> {
    const res = await fetch(`/api/gallery/lists/${listId}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name }) });
    const d = await res.json().catch(() => ({}));
    if (!res.ok) return d.error || "Could not rename the list";
    setLists((prev) => prev.map((l) => (l.id === listId ? { ...l, name: d.name } : l)));
    return null;
  }
  async function shareList(listId: string): Promise<string> {
    const res = await fetch(`/api/gallery/lists/${listId}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ share: true }) });
    const d = await res.json().catch(() => ({}));
    if (!res.ok || !d.sharePath) return "";
    setLists((prev) => prev.map((l) => (l.id === listId ? { ...l, shareToken: d.shareToken } : l)));
    return `${window.location.origin}${d.sharePath}`;
  }
  // G69: a small pop-up after each pick, with one tap to open the list.
  const [favToast, setFavToast] = useState<{ text: string; at: number } | null>(null);
  useEffect(() => {
    if (!favToast) return;
    const id = setTimeout(() => setFavToast(null), 4000);
    return () => clearTimeout(id);
  }, [favToast]);

  async function saveNote(listId: string, photoId: string, note: string) {
    await fetch(`/api/gallery/lists/${listId}/note`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ photoId, note }),
    });
    setLists((prev) =>
      prev.map((l) =>
        l.id === listId
          ? { ...l, favorites: l.favorites.map((f) => (f.photoId === photoId ? { ...f, note } : f)) }
          : l
      )
    );
  }

  // Phase 5B: the client marks a list finished; the photographer is notified.
  async function submitList(listId: string, message: string): Promise<string | null> {
    const res = await fetch(`/api/gallery/lists/${listId}/submit`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ message }),
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      return te(err.error, t("sendListFailed"));
    }
    const at = new Date().toISOString();
    setLists((prev) => prev.map((l) => (l.id === listId ? { ...l, submittedAt: at } : l)));
    return null;
  }

  async function postComment(photoId: string, timecodeSec: number | null = null) {
    const body = commentDraft.trim();
    if (!body) return;
    requireIdentity(async () => {
      const res = await fetch(`/api/gallery/${data.slug}/comments`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ photoId, body, ...(timecodeSec !== null ? { timecodeSec } : {}) }),
      });
      if (res.ok) {
        const created = await res.json();
        setComments((prev) => [
          ...prev,
          {
            id: created.id,
            photoId,
            authorName: created.authorName,
            body,
            timecodeSec: created.timecodeSec ?? null,
            createdAt: new Date().toISOString(),
          },
        ]);
        setCommentDraft("");
        setNoteTime(null);
      }
    });
  }

  async function runDownload(opts: { part?: number; email?: boolean } = {}) {
    setDlBusy(true);
    setDlError("");
    const params = new URLSearchParams();
    params.set("slug", data.slug);
    params.set("size", dlSize);
    // Format applies to single-photo downloads only; ZIPs stay JPEG so a
    // Download All never asks the server to PNG-encode hundreds of files.
    if (download?.photoId && dlSize !== "original" && dlFmt !== "jpg") params.set("fmt", dlFmt);
    if (data.pinEnabled && pinNeeded) params.set("pin", pin);
    if (data.isQuickShare) params.set("qs", data.quickShareToken);
    if (download?.photoId) params.set("photo", download.photoId);
    if (download?.photoId && dlVariant === "mobile") params.set("variant", "mobile");
    if (download?.all) params.set("all", "1");
    if (download?.listId) params.set("list", download.listId);
    if (opts.part) params.set("part", String(opts.part));
    if (opts.email) {
      params.set("email", "1");
      if (dlEmail) params.set("to", dlEmail);
    }

    const res = await fetch(`/api/download?${params.toString()}`);
    setDlBusy(false);
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      // Phase 5B platform: phones get the emailed link instead of a ZIP they cannot open.
      if (err.needsVerification) {
        closeDownload();
        openVerify();
        return;
      }
      if (err.notClient) {
        setDlError(t("verifyNotClient"));
        return;
      }
      if (err.desktopOnly || err.needsEmail) setDlNeedsEmail(true);
      if (Array.isArray(err.parts)) setDlParts(err.parts);
      setDlError(te(err.error, t("downloadFailed")));
      return;
    }
    if (opts.email) {
      const d = await res.json().catch(() => ({}));
      setDlQueued(d.email || dlEmail);
      return;
    }
    const blob = await res.blob();
    const cd = res.headers.get("content-disposition") || "";
    const match = cd.match(/filename="?([^";]+)"?/);
    const name = match?.[1] || (download?.all ? `${data.slug}.zip` : "photo.jpg");
    // Phase 5B platform: on a phone, a single photo is handed to the system
    // share sheet (Save Image puts it in Photos on iOS, Gallery on Android).
    if (device !== "desktop" && !download?.all && (blob.type.startsWith("image/") || blob.type.startsWith("video/"))) {
      const file = new File([blob], name, { type: blob.type });
      setPrepared({ file, url: URL.createObjectURL(blob), share: canShareFiles() });
      return;
    }
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = name;
    a.click();
    URL.revokeObjectURL(a.href);
    // G48 / G49: keep the "already downloaded" marks and the count in step.
    if (download?.photoId && dlLeft !== null && !downloadedIds.has(download.photoId)) {
      setDownloadedIds((prev) => new Set(prev).add(download.photoId!));
      setDlLeft((n) => (n === null ? n : Math.max(0, n - 1)));
    } else if (download?.all) router.refresh();
    closeDownload();
  }

  // G43: the PIN can be limited to Download All.
  const pinNeeded = !!download && (download.all || data.pinSingle);
  // G51: sets whose downloads are turned off.
  const noDlPhotoIds = useMemo(
    () => new Set(data.sets.filter((st) => st.downloadEnabled === false).flatMap((st) => st.photos.map((p) => p.id))),
    [data.sets]
  );
  const [downloadedIds, setDownloadedIds] = useState<Set<string>>(() => new Set(data.downloadedIds));
  const [dlLeft, setDlLeft] = useState<number | null>(data.downloadsLeft);
  useEffect(() => {
    setDownloadedIds(new Set(data.downloadedIds));
    setDlLeft(data.downloadsLeft);
  }, [data.downloadedIds, data.downloadsLeft]);
  async function toggleHidden(p: GalleryPhoto) {
    const res = await fetch(`/api/gallery/${data.slug}/hide`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ photoId: p.id, hidden: !p.hidden }),
    });
    if (res.ok) router.refresh();
  }

  function closeDownload() {
    if (prepared) URL.revokeObjectURL(prepared.url);
    setPrepared(null);
    setDownload(null);
    setDlVariant("original");
    setDlFmt("jpg");
    setDlError("");
    setDlNeedsEmail(false);
    setDlParts(null);
    setDlQueued("");
    setPin("");
    setDlAuthed(false);
  }

  async function savePrepared() {
    if (!prepared) return;
    try {
      await navigator.share({ files: [prepared.file], title: prepared.file.name });
      closeDownload();
    } catch (e) {
      if ((e as Error)?.name !== "AbortError") setDlError(t("shareSheetFailed"));
    }
  }

  // Complaint fix 4: one big "Save to Photos" button on phones. It fetches the
  // photo at the gallery's first download size and hands it straight to the
  // phone's share sheet (Save Image puts it in Photos on iPhone, Gallery on
  // Android). If the gallery needs a PIN or email first, or the browser wants
  // a second tap, it falls back to the normal download sheet.
  const [quickSaving, setQuickSaving] = useState(false);
  async function quickSave(photo: GalleryPhoto) {
    const needsAuth = (data.pinEnabled && data.pinSingle) || data.emailSingle;
    if (needsAuth && !viewerEmail && !dlAuthed) {
      setDownload({ photoId: photo.id, all: false });
      return;
    }
    setQuickSaving(true);
    setDlError("");
    try {
      const params = new URLSearchParams({ slug: data.slug, photo: photo.id, size: data.downloadSizes[0] ?? "original" });
      if (data.isQuickShare) params.set("qs", data.quickShareToken);
      const res = await fetch(`/api/download?${params.toString()}`);
      if (!res.ok) {
        // Let the full download sheet explain what is needed (limits, PIN, email).
        setDownload({ photoId: photo.id, all: false });
        const err = await res.json().catch(() => ({}));
        if (err.needsVerification) {
          setDownload(null);
          openVerify();
          return;
        }
        setDlError(te(err.error, t("downloadFailed")));
        return;
      }
      const blob = await res.blob();
      const cd = res.headers.get("content-disposition") || "";
      const name = cd.match(/filename="?([^";]+)"?/)?.[1] || photo.filename || "photo.jpg";
      const file = new File([blob], name, { type: blob.type || "image/jpeg" });
      if (!downloadedIds.has(photo.id)) {
        setDownloadedIds((prev) => new Set(prev).add(photo.id));
        setDlLeft((n) => (n === null ? n : Math.max(0, n - 1)));
      }
      if (canShareFiles()) {
        try {
          await navigator.share({ files: [file], title: name });
          return;
        } catch (e) {
          if ((e as Error)?.name === "AbortError") return;
          // The browser wants a fresh tap: show the ready sheet with its own button.
          setPrepared({ file, url: URL.createObjectURL(blob), share: true });
          setDownload({ photoId: photo.id, all: false });
          return;
        }
      }
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = name;
      a.click();
      URL.revokeObjectURL(a.href);
    } finally {
      setQuickSaving(false);
    }
  }

  async function unlockGroup(e: React.FormEvent) {
    e.preventDefault();
    setGroupError("");
    const res = await fetch(`/api/gallery/${data.slug}/unlock`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ mode: "group", code: groupCode }),
    });
    if (res.ok) {
      setGroupOpen(false);
      router.refresh();
    } else {
      const err = await res.json().catch(() => ({}));
      setGroupError(te(err.error, t("groupError")));
    }
  }

  async function unlockExclusive(e: React.FormEvent) {
    e.preventDefault();
    setExError("");
    const res = await fetch(`/api/gallery/${data.slug}/unlock`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ mode: "exclusive", email: exEmail, password: exPassword }),
    });
    if (res.ok) {
      setExclusiveOpen(false);
      router.refresh();
    } else {
      const err = await res.json().catch(() => ({}));
      setExError(te(err.error, t("unlockFailed")));
    }
  }

  // Phase 5B: photographer preview mode actions inside the lightbox.
  async function ownerAction(photo: GalleryPhoto, action: string, extra: Record<string, unknown> = {}) {
    setOwnerBusy(true);
    setOwnerMsg("");
    try {
      let res: Response;
      if (action === "cover") {
        res = await fetch(`/api/collections/${data.collectionId}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ coverPhotoId: photo.id, coverImageUrl: "" }),
        });
      } else {
        res = await fetch(`/api/collections/${data.collectionId}/photos/bulk`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ photoIds: [photo.id], action, ...extra }),
        });
      }
      const out = await res.json().catch(() => ({}));
      if (!res.ok) {
        setOwnerMsg(out.error || "That action failed");
        return;
      }
      const labels: Record<string, string> = {
        cover: "Set as the collection cover",
        star: extra.value ? "Starred" : "Star removed",
        rename: "Renamed",
        move: "Moved",
        copy: "Copied",
      };
      setOwnerMsg(labels[action] ?? "Done");
      router.refresh();
    } finally {
      setOwnerBusy(false);
    }
  }

  // GLE-144: Play All runs through every video the visitor can play, in gallery
  // order (set order, then photo order), regardless of the set tab in view.
  const playlist = useMemo(
    () => data.sets.flatMap((s) => s.photos).filter((p) => p.mediaType === "VIDEO" && !!p.url),
    [data.sets]
  );
  // The lightbox shows either the grid's items or the Play All playlist.
  const lbItems = playAll ? playlist : photos;

  function startPlayAll() {
    if (playlist.length === 0) return;
    setCardDoneIdx(null);
    setPlayAll(true);
    setLightboxIdx(0);
  }

  /** Leave Play All. Back to the normal lightbox on the same video when it is in the grid, else the grid. */
  function exitPlayAll(toGrid = false) {
    const playing = playAll && lightboxIdx !== null ? playlist[lightboxIdx] : null;
    setPlayAll(false);
    setCardDoneIdx(null);
    const idx = playing && !toGrid ? photos.findIndex((p) => p.id === playing.id) : -1;
    setLightboxIdx(idx >= 0 ? idx : null);
  }

  function closeLightbox() {
    if (playAll) exitPlayAll(true);
    else setLightboxIdx(null);
  }

  // GLE-144: a short title card before each Play All item.
  useEffect(() => {
    if (!playAll || lightboxIdx === null) return;
    const idx = lightboxIdx;
    const timer = setTimeout(() => setCardDoneIdx(idx), TITLE_CARD_MS);
    return () => clearTimeout(timer);
  }, [playAll, lightboxIdx]);

  function onVideoEnded() {
    if (!playAll || lightboxIdx === null) return;
    if (lightboxIdx < playlist.length - 1) setLightboxIdx(lightboxIdx + 1);
    else exitPlayAll(true);
  }

  // Mobile fix 2026-12-10: preload the neighbouring renditions so Previous /
  // Next (and a swipe) shows instantly instead of waiting on the network.
  useEffect(() => {
    if (lightboxIdx === null) return;
    for (const j of [lightboxIdx + 1, lightboxIdx - 1]) {
      const p = lbItems[j];
      if (!p || p.mediaType === "VIDEO") continue;
      const src = displaySrc(p, lbWidth);
      if (src) {
        const img = new window.Image();
        img.src = src;
      }
    }
  }, [lightboxIdx, lbItems, lbWidth]);

  // Keyboard navigation in lightbox
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (lightboxIdx === null) return;
      // Typing a comment must not flip the lightbox.
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
      if (e.key === "Escape") {
        if (playAll) {
          setPlayAll(false);
          setCardDoneIdx(null);
        }
        setLightboxIdx(null);
      }
      if (e.key === "ArrowRight") setLightboxIdx((i) => (i === null ? null : Math.min(lbItems.length - 1, i + 1)));
      if (e.key === "ArrowLeft") setLightboxIdx((i) => (i === null ? null : Math.max(0, i - 1)));
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [lightboxIdx, lbItems.length, playAll]);

  // GLE-171: a hybrid collection (films and photos together) splits the home
  // into a Films card section above the photo grid.
  const gridFilms = useMemo(() => photos.filter((p) => p.mediaType === "VIDEO"), [photos]);
  const gridStills = useMemo(() => photos.filter((p) => p.mediaType !== "VIDEO"), [photos]);
  const hybridHome = gridFilms.length > 0 && gridStills.length > 0;

  const gapClass = data.gridSpacing === "large" ? "gap-6" : "gap-1";
  // GLE-149: both grid styles use column masonry so every tile keeps the
  // photo's original aspect ratio (portrait stays portrait, landscape stays landscape).
  // GLE-229 (E3): metrics — full-width grid, 5 columns on wide
  // screens, ~4px gutters at Regular spacing.
  // G116: tablets get their own steps. Portrait tablets show 3 columns (2 for
  // large thumbnails), landscape tablets 4 (3), and only wide screens go denser.
  // Launch polish (Dec 30): a small set never leaves empty columns on the
  // right. The column count stops at the number of tiles, so a 4-photo
  // gallery fills the width instead of sitting left with a blank fifth column.
  const colClassFor = (n: number) => {
    if (n <= 1) return "columns-1 max-w-3xl mx-auto";
    if (n === 2) return "columns-2";
    if (data.thumbSize === "large") return n === 3 ? "columns-2 lg:columns-3" : "columns-2 lg:columns-3 xl:columns-4";
    if (n === 3) return "columns-2 md:columns-3";
    if (n === 4) return "columns-2 md:columns-3 lg:columns-4";
    return "columns-2 md:columns-3 lg:columns-4 xl:columns-5";
  };
  // G116: swipe left or right in the photo viewer on touch screens.
  const swipeStart = useRef<{ x: number; y: number } | null>(null);
  const onSwipeStart = (e: React.TouchEvent) => {
    const tch = e.touches.length === 1 ? e.touches[0] : null;
    swipeStart.current = tch ? { x: tch.clientX, y: tch.clientY } : null;
  };
  const onSwipeEnd = (e: React.TouchEvent) => {
    const from = swipeStart.current;
    swipeStart.current = null;
    const tch = e.changedTouches[0];
    if (!from || !tch) return;
    const dx = tch.clientX - from.x;
    const dy = tch.clientY - from.y;
    if (Math.abs(dx) < 60 || Math.abs(dx) < Math.abs(dy) * 1.5) return;
    // films keep their own touch controls (seek bar)
    if ((e.target as HTMLElement).closest("video, iframe, input, [role=slider]")) return;
    setLightboxIdx((i) => (i === null ? null : dx < 0 ? Math.min(lbItems.length - 1, i + 1) : Math.max(0, i - 1)));
  };
  const embedUrl = data.coverVideoUrl ? videoEmbedUrl(data.coverVideoUrl) : "";
  const current = lightboxIdx !== null ? lbItems[lightboxIdx] ?? null : null;
  const currentFilm = current ? filmLabel(t, current) : "";
  const currentComments = current
    ? comments
        .filter((cm) => cm.photoId === current.id)
        .sort((a, b) => (a.timecodeSec ?? -1) - (b.timecodeSec ?? -1) || a.createdAt.localeCompare(b.createdAt))
    : [];
  // Visitors see a poster, so there is no playhead to pin a comment to (GLE-115).
  const currentIsVideo = current?.mediaType === "VIDEO" && !!current.url;
  function seekTo(sec: number) {
    const v = videoRef.current;
    if (!v) return;
    v.currentTime = sec;
    v.play().catch(() => {});
  }
  // GLE-172: chapters for the current film, in playback order.
  const currentChapters = useMemo(
    () =>
      currentIsVideo && current?.chapters?.length
        ? [...current.chapters].sort((a, b) => a.startSeconds - b.startSeconds)
        : [],
    [currentIsVideo, current]
  );
  const chapterDuration = current?.durationSec || videoDur || 0;
  // GLE-146: a captured note time belongs to one video.
  const currentId = current?.id ?? null;
  useEffect(() => {
    setNoteTime(null);
    setVideoDur(0);
  }, [currentId]);
  function captureNoteTime() {
    const v = videoRef.current;
    const at = Math.round((v ? v.currentTime : videoTime) * 10) / 10;
    v?.pause();
    setNoteTime(at);
    commentRef.current?.focus();
  }
  const currentFav = current ? favoritedIds.has(current.id) : false;
  const currentNote = current ? activeList?.favorites.find((f) => f.photoId === current.id)?.note ?? "" : "";

  return (
    <div>
      {data.isOwner && !data.isQuickShare && (
        <div className="bg-black/80 text-white text-xs text-center py-1.5">
          Owner preview, you always see this gallery, including private photos and draft status.
        </div>
      )}
      {data.isQuickShare && (
        <div className="text-xs text-center py-1.5" style={{ background: "var(--g-muted)" }}>
          {t("curatedBy", { brand: data.brand })}
        </div>
      )}

      {/* ---------- COUPON BANNERS ---------- */}
      {data.banners.map((b) => (
        <div key={b.id} className="text-center text-sm py-2 px-4 text-white" style={{ background: "var(--g-accent)" }}>
          {b.text}
        </div>
      ))}

      {/* ---------- COVER ---------- */}
      {/* overflow-hidden: the entrance zoom (scale 1.015) no longer pushes the
          page sideways and flashes a horizontal scrollbar while it plays. */}
      <div className="overflow-hidden">
        <div className={data.coverAnimation ? "gallery-cover-anim" : undefined}>
          <Cover data={data} embedUrl={embedUrl} />
        </div>
      </div>

      {/* ---------- NAV ---------- */}
      {/* GLE-228 (E2): sticky header — collection title in bold black
          caps over the studio name in small grey caps; right side, in order:
          PRINT STORE menu, cart with count badge, heart, download, share,
          play. Icons only. Set tabs move to a slim row under the header. */}
      <div className="sticky top-0 z-30 border-b bg-white" style={{ borderColor: "var(--g-muted)" }}>
        {/* Mobile fix 2026-12-10: tighter icon gaps on phones so the gallery
            title keeps readable width next to the header actions. */}
        <div className="px-4 md:px-8 flex items-center gap-3 md:gap-5 h-16">
          <div className="min-w-0">
            <p className="font-extrabold tracking-[-0.01em] text-[16px] leading-tight truncate text-ink">{data.name}</p>
            {/* Contact sheet meta line: studio, frame count, and the picks in red */}
            <p className="font-mono text-[11px] uppercase tracking-frame text-neutral-500 leading-tight truncate mt-0.5" data-testid="sheet-meta">
              {data.brand} · {photos.length} {photos.length === 1 ? "frame" : "frames"}
              {favoritedIds.size > 0 ? <span className="text-brand-500"> · {favoritedIds.size} picked</span> : null}
            </p>
          </div>
          <span className="flex-1" />
          {storeApi.enabled && data.store && (
            <span className="relative shrink-0">
              <button
                onClick={() => setStoreMenuOpen((v) => !v)}
                className="text-xs font-medium uppercase tracking-widest text-neutral-800 hover:text-black"
                data-testid="print-store-menu"
              >
                {t("printStore")}
              </button>
              {storeMenuOpen && (
                <span className="absolute right-0 top-full mt-2 block w-52 rounded border border-neutral-200 bg-white py-1 text-left shadow-lg z-40 normal-case tracking-normal">
                  {Array.from(new Set(data.store.products.map((p) => p.category))).map((cat) => (
                    <button
                      key={cat}
                      className="block w-full px-3 py-1.5 text-sm text-neutral-800 hover:bg-neutral-100 text-left"
                      onClick={() => {
                        setStoreMenuOpen(false);
                        // Store build (S08): the shop shows each product with this gallery's own photos.
                        storeApi.shop(cat);
                      }}
                    >
                      {cat.charAt(0) + cat.slice(1).toLowerCase().replace(/_/g, " ")}
                    </button>
                  ))}
                </span>
              )}
            </span>
          )}
          {storeApi.enabled && (
            <button onClick={storeApi.openCart} className="relative shrink-0 text-neutral-700 hover:text-black" title={t("cart")} data-testid="header-cart">
              <CartIcon className="h-5 w-5" />
              {storeApi.cartCount > 0 && (
                <span className="absolute -top-1.5 -right-2 min-w-4 h-4 px-0.5 rounded-full bg-black text-white text-[10px] leading-4 text-center">
                  {storeApi.cartCount}
                </span>
              )}
            </button>
          )}
          {!data.isQuickShare && data.favoritesEnabled && (
            <button
              onClick={() => setShowFavorites(true)}
              className="shrink-0 text-neutral-700 hover:text-black"
              title={t("favorites")}
              data-testid="header-favorites"
            >
              <HeartIcon className="h-5 w-5" />
            </button>
          )}
          {data.downloadEnabled && data.allowZip && (
            <button
              onClick={() => window.open(`/g/${data.slug}/download`, "_blank")}
              className="shrink-0 text-neutral-700 hover:text-black"
              title={t("downloadAll")}
              data-testid="header-download"
            >
              <DownloadIcon className="h-5 w-5" />
            </button>
          )}
          {data.socialSharing && !data.isQuickShare && (
            <button onClick={() => setShareOpen(true)} className="shrink-0 text-neutral-700 hover:text-black" title={t("share")} data-testid="header-share">
              <ShareIcon className="h-5 w-5" />
            </button>
          )}
          {data.slideshowEnabled && photos.length > 0 && (
            <button onClick={() => setSlideshowOpen(true)} className="shrink-0 text-neutral-700 hover:text-black" title={t("slideshow")} data-testid="header-play">
              <PlayIcon className="h-5 w-5" />
            </button>
          )}
          {playlist.length > 0 && (
            <button onClick={startPlayAll} className="shrink-0 text-neutral-700 hover:text-black text-sm" title={t("playAll")} data-testid="play-all">
              ⏵⏵
            </button>
          )}
        </div>
        {(visibleSets.length > 1 || data.hasExclusiveSets || data.hasAccessGroups) && (
          <div className="px-4 md:px-8 flex items-center gap-5 h-10 overflow-x-auto border-t border-neutral-100">
            <button
              onClick={() => setActiveSet("all")}
              className={`text-sm shrink-0 ${activeSet === "all" ? "underline underline-offset-4" : "opacity-60 hover:opacity-100"}`}
            >
              {t("all")}
            </button>
            {visibleSets.map((s) => (
              <button
                key={s.id}
                onClick={() => setActiveSet(s.id)}
                className={`text-sm shrink-0 ${activeSet === s.id ? "underline underline-offset-4" : "opacity-60 hover:opacity-100"}`}
              >
                {s.name}
                {s.clientExclusive ? " ✦" : ""}
              </button>
            ))}
            <span className="flex-1" />
            {data.hasExclusiveSets && !data.isOwner && !data.isQuickShare && (
              <button onClick={() => setExclusiveOpen(true)} className="text-sm shrink-0 opacity-70 hover:opacity-100">
                ✦ {t("clientAccess")}
              </button>
            )}
            {data.hasAccessGroups && !data.isOwner && !data.isQuickShare && (
              <button onClick={() => setGroupOpen(true)} className="text-sm shrink-0 opacity-70 hover:opacity-100">
                ⚿ {data.accessGroup ? t("viewingAs", { name: data.accessGroup.name }) : t("accessCode")}
              </button>
            )}
          </div>
        )}
      </div>

      {data.signupPopup && <SignupPopup slug={data.slug} galleryId={data.id} brand={data.brand} delaySec={data.signupPopupDelay} hasEmail={!!viewerEmail} />}
      {/* ---------- GRID ---------- */}
      <div className="px-1 py-6" id="grid">
        {data.sharedList && (
          <div className="mx-auto mb-6 flex max-w-2xl flex-wrap items-center justify-center gap-3 px-4 text-center text-sm" data-testid="shared-list-banner">
            <span>
              {sharedOnly ? `Showing “${data.sharedList.name}”, a list of ${data.sharedList.photoIds.length} favorites${data.sharedList.by ? ` from ${data.sharedList.by}` : ""}.` : "Showing the whole gallery."}
            </span>
            <button className="underline underline-offset-4 min-h-[44px]" onClick={() => setSharedOnly((v) => !v)}>
              {sharedOnly ? "See the whole gallery" : "Back to the shared list"}
            </button>
          </div>
        )}
        {activeSet !== "all" && visibleSets.find((st) => st.id === activeSet)?.description ? (
          <p className="mx-auto mb-6 max-w-2xl whitespace-pre-line px-4 text-center text-sm leading-relaxed opacity-80" data-testid="set-description">
            {visibleSets.find((st) => st.id === activeSet)!.description}
          </p>
        ) : null}
        {data.galleryAssist && !data.isOwner && !data.isQuickShare && !assistOff && (
          <div className="mb-8 max-w-6xl mx-auto px-4">
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {data.assistCards.includes("fullscreen") && (
              <div className="rounded border p-4" style={{ borderColor: "var(--g-muted)" }}>
                <p className="gallery-display text-base mb-1">⤢ {t("assistFullTitle")}</p>
                <p className="text-sm opacity-70">{t("assistFullBody")}</p>
              </div>
              )}
              {storeApi.enabled && data.assistCards.includes("store") && (
                <div className="rounded border p-4" style={{ borderColor: "var(--g-muted)" }} data-testid="assist-store">
                  <p className="gallery-display text-base mb-1"><CartIcon className="inline-block h-4 w-4 align-[-0.125em]" /> Order prints and more</p>
                  <p className="text-sm opacity-70">Open any photo and tap the cart to order prints and keepsakes made from it.</p>
                </div>
              )}
              {data.socialSharing && data.assistCards.includes("share") && (
                <div className="rounded border p-4" style={{ borderColor: "var(--g-muted)" }} data-testid="assist-share">
                  <p className="gallery-display text-base mb-1"><ShareIcon className="inline-block h-4 w-4 align-[-0.125em]" /> Share with family and friends</p>
                  <p className="text-sm opacity-70">Use the share button to send this gallery, or one photo, by message, email or social media.</p>
                </div>
              )}
              {data.favoritesEnabled && data.assistCards.includes("favorites") && (
                <div className="rounded border p-4" style={{ borderColor: "var(--g-muted)" }}>
                  <p className="gallery-display text-base mb-1"><HeartIcon className="inline-block h-4 w-4 align-[-0.125em]" /> {t("assistFavTitle")}</p>
                  <p className="text-sm opacity-70">{t("assistFavBody", { brand: data.brand })}</p>
                </div>
              )}
              {data.downloadEnabled && data.assistCards.includes("downloads") && (
                <div className="rounded border p-4" style={{ borderColor: "var(--g-muted)" }}>
                  <p className="gallery-display text-base mb-1"><DownloadIcon className="inline-block h-4 w-4 align-[-0.125em]" /> {t("assistDlTitle")}</p>
                  <p className="text-sm opacity-70">{data.allowZip ? t("assistDlZip") : t("assistDlSingle")}</p>
                </div>
              )}
            </div>
            <div className="text-right mt-2">
              <button onClick={dismissAssist} className="text-xs opacity-60 hover:opacity-100 underline underline-offset-2">
                {t("assistHide")}
              </button>
            </div>
          </div>
        )}
        {photos.length === 0 ? (
          <p className="text-center text-sm opacity-60 py-20">{t("noPhotos")}</p>
        ) : hybridHome ? (
          // GLE-171: hybrid collections (films + photos) split the home into a
          // Films section of film cards above the photo grid.
          <>
            <section className="mb-14 max-w-6xl mx-auto px-4" data-testid="films-home">
              <p className="text-[11px] tracking-[0.3em] uppercase opacity-60 mb-4">{t("films")}</p>
              <div className="grid gap-6 sm:grid-cols-2">
                {gridFilms.map((p) => (
                  <FilmCard
                    key={p.id}
                    photo={p}
                    label={filmLabel(t, p)}
                    videoWord={t("video")}
                    onOpen={() => setLightboxIdx(photos.findIndex((x) => x.id === p.id))}
                  />
                ))}
              </div>
            </section>
            <p className="text-[11px] tracking-[0.3em] uppercase opacity-60 mb-4">{t("photos")}</p>
            <div className={`${colClassFor(gridStills.length)} ${gapClass} [column-fill:_balance]`} data-grid-style={data.gridStyle}>
              {gridStills.map((p) => (
                <GridItem
                  key={p.id}
                  photo={p}
                  data={data}
                  favorited={favoritedIds.has(p.id)}
                  frame={photos.findIndex((x) => x.id === p.id) + 1}
                  onOpen={() => setLightboxIdx(photos.findIndex((x) => x.id === p.id))}
                  onFavorite={() => toggleFavorite(p.id)}
                  onDownload={() => setDownload({ photoId: p.id, all: false })}
                  onBuy={storeApi.enabled ? () => storeApi.buy({ ...p, url: displaySrc(p) || p.url }) : null}
                  onShare={() => setShareOpen(true)}
                  spacing={data.gridSpacing}
                  downloaded={dlLeft !== null && downloadedIds.has(p.id)}
                  noDownload={noDlPhotoIds.has(p.id)}
                />
              ))}
            </div>
          </>
        ) : (
          <div className={`${colClassFor(photos.length)} ${gapClass} [column-fill:_balance]`} data-grid-style={data.gridStyle}>
            {photos.map((p, i) => (
              <GridItem
                key={p.id}
                photo={p}
                data={data}
                favorited={favoritedIds.has(p.id)}
                frame={i + 1}
                onOpen={() => setLightboxIdx(i)}
                onFavorite={() => toggleFavorite(p.id)}
                onDownload={() => setDownload({ photoId: p.id, all: false })}
                onBuy={storeApi.enabled ? () => storeApi.buy({ ...p, url: displaySrc(p) || p.url }) : null}
                onShare={() => setShareOpen(true)}
                spacing={data.gridSpacing}
                downloaded={dlLeft !== null && downloadedIds.has(p.id)}
                noDownload={noDlPhotoIds.has(p.id)}
              />
            ))}
          </div>
        )}
      </div>

      {/* GLE-145: Watch on TV hint, only when the collection has films to play */}
      {data.tvCode && (playlist.length > 0 || photos.length > 0) && (
        <p className="text-center text-xs opacity-60 px-4 pb-4" data-testid="tv-hint">
          <span className="uppercase tracking-widest text-[10px] mr-2">{t("watchOnTv")}</span>
          {t("watchOnTvHint", { url: `${tvHost || ""}/tv`, code: data.tvCode })}
        </p>
      )}
      <footer className="text-center text-xs opacity-50 pb-10">
        {data.brand}
        {!data.hideBranding && ` · ${t("poweredBy")}`}
      </footer>

      {/* ---------- LIGHTBOX ---------- */}
      {/* GLE-227 (E5): lightbox — WHITE background, photo centred,
          filename centred below in small grey, back arrow top-left, controls
          top-right in order heart / download / share / play, then a solid
          black BUY PHOTO button. Thin grey edge chevrons. Pixora extras with
          no counterpart (comments, Play All, owner tools) stay but
          move out of the chrome: comments behind a toggle under the photo,
          owner tools as a compact row beside the back arrow. */}
      {current && (
        <div className="fixed inset-0 z-50 bg-white flex flex-col text-neutral-900" data-testid="lightbox">
          {/* Mobile fix 2026-12-10: the chrome row wraps on narrow screens
              (owner tools plus the client icons do not fit one 390px row;
              the fixed h-14 clipped them). Desktop still renders one row. */}
          <div className="flex flex-wrap items-center gap-1.5 px-3 min-h-14 py-1 shrink-0">
            <button onClick={closeLightbox} className="p-2 text-neutral-700 hover:text-black" data-testid="lightbox-close" title={t("close")}>
              <ArrowLeftIcon className="h-5 w-5" />
            </button>
            {data.isOwner && !data.isQuickShare && (
              <div className="flex flex-wrap items-center gap-1.5 text-xs text-neutral-700 ml-1">
                <button
                  className="border border-neutral-300 rounded px-2 py-1 hover:bg-neutral-100"
                  disabled={ownerBusy}
                  onClick={() => ownerAction(current, "star", { value: !current.starred })}
                >
                  {current.starred ? "★ Starred" : "☆ Star"}
                </button>
                <button className="border border-neutral-300 rounded px-2 py-1 hover:bg-neutral-100" disabled={ownerBusy} onClick={() => ownerAction(current, "cover")}>
                  Set as cover
                </button>
                <button
                  className="border border-neutral-300 rounded px-2 py-1 hover:bg-neutral-100"
                  disabled={ownerBusy}
                  onClick={() => {
                    const base = current.filename.replace(/\.[^.]+$/, "");
                    const next = prompt("New file name (the extension is kept):", base);
                    if (next && next.trim() && next.trim() !== base) ownerAction(current, "rename", { pattern: next.trim() });
                  }}
                >
                  Rename
                </button>
                <select
                  className="bg-white border border-neutral-300 rounded px-1 py-1"
                  value=""
                  disabled={ownerBusy}
                  onChange={(e) => e.target.value && ownerAction(current, "move", { setId: e.target.value })}
                  title="Move to another set"
                >
                  <option value="">Move to…</option>
                  {data.sets.map((st) => (
                    <option key={st.id} value={st.id}>
                      {st.name}
                    </option>
                  ))}
                </select>
                <select
                  className="bg-white border border-neutral-300 rounded px-1 py-1"
                  value=""
                  disabled={ownerBusy}
                  onChange={(e) => e.target.value && ownerAction(current, "copy", { setId: e.target.value })}
                  title="Copy into a set"
                >
                  <option value="">Copy to…</option>
                  {data.sets.map((st) => (
                    <option key={st.id} value={st.id}>
                      {st.name}
                    </option>
                  ))}
                </select>
                <a
                  className="border border-neutral-300 rounded px-2 py-1 hover:bg-neutral-100"
                  href={`/api/download?slug=${encodeURIComponent(data.slug)}&photo=${current.id}&size=original`}
                >
                  Download original
                </a>
                {ownerMsg && <span className="text-ok-600">{ownerMsg}</span>}
              </div>
            )}
            <span className="flex-1" />
            {playAll && (
              <button onClick={() => exitPlayAll()} className="border border-neutral-300 rounded px-2 py-1 text-xs hover:bg-neutral-100 mr-1" data-testid="exit-play-all">
                {t("exitPlayAll")}
              </button>
            )}
            {currentFilm && (
              <span className="text-[10px] tracking-wide uppercase border border-neutral-300 text-neutral-500 px-1.5 py-0.5 rounded mr-1" data-testid="lightbox-film-type">
                {currentFilm}
              </span>
            )}
            {!data.isQuickShare && data.favoritesEnabled && (
              <button onClick={() => toggleFavorite(current.id)} className="p-2 text-neutral-700 hover:text-black" title={t("favorite")} data-testid="lightbox-favorite">
                {currentFav ? <HeartIcon className="h-5 w-5 fill-current" /> : <HeartIcon className="h-5 w-5" />}
              </button>
            )}
            {data.downloadEnabled &&
              data.allowSingle &&
              current.mediaType !== "EMBED" &&
              !noDlPhotoIds.has(current.id) &&
              (current.mediaType !== "VIDEO" || (data.videoDownloadEnabled && !current.downloadDisabled)) && (
                <button onClick={() => setDownload({ photoId: current.id, all: false })} className="p-2 text-neutral-700 hover:text-black" title={t("download")} data-testid="lightbox-download">
                  <DownloadIcon className="h-5 w-5" />
                </button>
              )}
            {!data.isQuickShare && data.socialSharing && (
              <button onClick={() => setShareOpen(true)} className="p-2 text-neutral-700 hover:text-black" title={t("share")} data-testid="lightbox-share">
                <ShareIcon className="h-5 w-5" />
              </button>
            )}
            {data.slideshowEnabled && (
              <button onClick={() => setSlideshowOpen(true)} className="p-2 text-neutral-700 hover:text-black" title={t("slideshow")} data-testid="lightbox-play">
                <PlayIcon className="h-5 w-5" />
              </button>
            )}
            {storeApi.enabled && (
              <button
                onClick={() => storeApi.buy({ ...current, url: displaySrc(current) || current.url })}
                className="ml-1 bg-black text-white text-xs font-medium uppercase tracking-widest px-4 py-2.5 flex items-center gap-2 hover:bg-neutral-800"
                data-testid="lightbox-buy"
              >
                <CartIcon className="h-4 w-4" /> {t("buyPhotoShort")}
              </button>
            )}
          </div>

          <div className="flex-1 relative flex items-center justify-center min-h-0 px-2 sm:px-12 pb-2" onTouchStart={onSwipeStart} onTouchEnd={onSwipeEnd}>
            {current.mediaType === "VIDEO" && !current.url ? (
              current.posterUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={current.posterUrl} alt={current.filename} className="max-h-full max-w-full object-contain" data-testid="lightbox-video-poster" />
              ) : (
                <span className="inline-block text-xs tracking-widest uppercase border border-neutral-300 text-neutral-500 px-3 py-1 rounded">{t("video")}</span>
              )
            ) : playAll && titleCard ? (
              <div className="text-center space-y-3 px-6" data-testid="play-all-title-card">
                <p className="text-xs tracking-[0.3em] uppercase text-neutral-400">{currentFilm || t("video")}</p>
                <p className="gallery-display text-2xl md:text-4xl break-all">{current.filename.replace(/\.[^.]+$/, "")}</p>
                <p className="text-xs text-neutral-400">{t("playAllOf", { n: (lightboxIdx ?? 0) + 1, total: playlist.length })}</p>
              </div>
            ) : current.mediaType === "EMBED" ? (
              <EmbedFrame src={current.embedUrl || ""} title={current.filename} />
            ) : current.mediaType === "VIDEO" ? (
              <div className="w-full h-full min-h-0 flex flex-col items-center justify-center gap-2">
                <div className="flex-1 min-h-0 w-full flex items-center justify-center">
                  <video
                    key={current.id}
                    ref={videoRef}
                    src={current.url}
                    poster={current.posterUrl || undefined}
                    controls
                    autoPlay
                    playsInline
                    onTimeUpdate={(e) => setVideoTime(e.currentTarget.currentTime)}
                    onLoadedMetadata={(e) => {
                      setVideoTime(0);
                      setVideoDur(Number.isFinite(e.currentTarget.duration) ? e.currentTarget.duration : 0);
                    }}
                    onEnded={onVideoEnded}
                    className="max-h-full max-w-full object-contain"
                    data-testid="lightbox-video"
                  />
                </div>
                <PlayerControls videoRef={videoRef} mediaKey={current.id} sources={current.sources} />
                {currentChapters.length > 0 && chapterDuration > 0 && (
                  <ChapterNav chapters={currentChapters} duration={chapterDuration} time={videoTime} onSeek={seekTo} />
                )}
              </div>
            ) : current.mediaType === "RAW" && !current.posterUrl ? (
              <div className="text-center text-neutral-500 space-y-2">
                <span className="inline-block text-xs tracking-widest uppercase border border-neutral-300 px-3 py-1 rounded">
                  {t("rawFile")}
                </span>
                <p className="text-sm break-all">{current.filename}</p>
                {current.fileSize ? <p className="text-xs text-neutral-400">{formatBytes(current.fileSize)}</p> : null}
                <p className="text-xs text-neutral-400">{t("rawNoPreview")}</p>
              </div>
            ) : (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={displaySrc(current, lbWidth)} alt={current.filename} decoding="async" className="max-h-full max-w-full object-contain" />
            )}
            {data.watermark && current.mediaType === "VIDEO" && (
              <div className="watermark-overlay">
                <span>{data.watermarkText}</span>
              </div>
            )}
            {lightboxIdx !== null && lightboxIdx > 0 && (
              <button
                className="absolute left-0 top-1/2 -translate-y-1/2 text-neutral-400 hover:text-neutral-900 text-4xl font-light min-h-[44px] min-w-[44px] px-2"
                onClick={() => setLightboxIdx(lightboxIdx - 1)}
                data-testid="lightbox-prev"
              >
                ‹
              </button>
            )}
            {lightboxIdx !== null && lightboxIdx < lbItems.length - 1 && (
              <button
                className="absolute right-0 top-1/2 -translate-y-1/2 text-neutral-400 hover:text-neutral-900 text-4xl font-light min-h-[44px] min-w-[44px] px-2"
                onClick={() => setLightboxIdx(lightboxIdx + 1)}
                data-testid="lightbox-next"
              >
                ›
              </button>
            )}
          </div>

          {/* Complaint fix 4: a big Save to Photos button on phones. */}
          {device !== "desktop" &&
            data.downloadEnabled &&
            data.allowSingle &&
            current.mediaType === "IMAGE" &&
            !noDlPhotoIds.has(current.id) && (
              <div className="shrink-0 px-4 pt-2" data-testid="lightbox-save-phone-wrap">
                <button
                  onClick={() => quickSave(current)}
                  disabled={quickSaving}
                  className="w-full min-h-[52px] bg-black text-white text-base font-semibold flex items-center justify-center gap-2 disabled:opacity-60"
                  data-testid="lightbox-save-phone"
                >
                  <DownloadIcon className="h-5 w-5" />
                  {quickSaving ? t("savingToPhone") : device === "ios" ? t("saveToPhotos") : t("saveToGallery")}
                </button>
              </div>
            )}

          <div className="shrink-0 pb-3 pt-1 px-4 flex items-baseline justify-center gap-4">
            {(data.showFilenames || data.isOwner) && <p className="text-sm text-neutral-500 text-center" data-testid="lightbox-filename">{current.filename}</p>}
            {data.canHide && (
              <button onClick={() => toggleHidden(current)} className="text-xs text-neutral-500 hover:text-neutral-800 underline underline-offset-2 min-h-[32px]" data-testid="lightbox-hide">
                {current.hidden ? "Show to guests again" : "Hide from guests"}
              </button>
            )}
            {!data.isQuickShare && (
              <button onClick={() => setLbCommentsOpen((v) => !v)} className="text-xs text-neutral-400 hover:text-neutral-700 underline underline-offset-2" data-testid="lightbox-comments-toggle">
                {t("comments", { n: currentComments.length })}
              </button>
            )}
            <p className="text-xs text-neutral-300">
              {playAll
                ? t("playAllOf", { n: (lightboxIdx ?? 0) + 1, total: lbItems.length })
                : `${(lightboxIdx ?? 0) + 1} / ${lbItems.length}`}
            </p>
          </div>

          {lbCommentsOpen && !data.isQuickShare && (
            <div className="shrink-0 border-t border-neutral-200 max-h-[45vh] flex flex-col bg-white" data-testid="lightbox-comments">
              {currentFav && activeList && (
                <div className="px-4 pt-3">
                  <p className="label">{t("noteFor", { list: activeList.name })}</p>
                  {noteDraftFor === current.id ? (
                    <div className="flex gap-1">
                      <input
                        className="input !py-1 text-xs"
                        value={noteDraft}
                        onChange={(e) => setNoteDraft(e.target.value)}
                        placeholder={t("notePlaceholder")}
                        autoFocus
                      />
                      <button
                        className="btn-primary !py-1 !px-2 text-xs"
                        onClick={() => {
                          saveNote(activeList.id, current.id, noteDraft);
                          setNoteDraftFor(null);
                        }}
                      >
                        {t("save")}
                      </button>
                    </div>
                  ) : (
                    <button
                      className="text-xs text-neutral-600 underline"
                      onClick={() => {
                        setNoteDraft(currentNote);
                        setNoteDraftFor(current.id);
                      }}
                    >
                      {currentNote ? t("editNote", { note: currentNote }) : t("addNote")}
                    </button>
                  )}
                </div>
              )}
              <div className="flex-1 overflow-y-auto px-4 py-3 space-y-3">
                {currentComments.map((cm) => (
                  <div key={cm.id} className="text-sm" data-testid="lightbox-comment">
                    <p className="font-medium text-xs">
                      {typeof cm.timecodeSec === "number" ? (
                        <button
                          className="mr-1.5 font-mono text-[11px] px-1.5 py-0.5 rounded bg-neutral-900 text-white hover:bg-neutral-700"
                          onClick={() => seekTo(cm.timecodeSec as number)}
                          title={t("playFrom")}
                          data-testid="comment-timecode"
                        >
                          {formatTimecode(cm.timecodeSec)}
                        </button>
                      ) : null}
                      {cm.authorName}
                    </p>
                    <p className="text-neutral-700">{cm.body}</p>
                  </div>
                ))}
                {currentComments.length === 0 && <p className="text-xs text-neutral-400">{t("noComments")}</p>}
              </div>
              <div className="px-4 pb-4 pt-1">
                {currentIsVideo && !titleCard ? (
                  noteTime === null ? (
                    <button
                      type="button"
                      className="mb-2 text-xs font-mono px-2 py-1 rounded border border-neutral-300 text-neutral-700 hover:bg-neutral-100"
                      onClick={captureNoteTime}
                      data-testid="add-note-at"
                    >
                      ⏱ {t("addNoteAt", { time: formatTimecode(videoTime) })}
                    </button>
                  ) : (
                    <div className="mb-2 flex items-center gap-2 text-xs" data-testid="note-time">
                      <span className="font-mono px-1.5 py-0.5 rounded bg-neutral-900 text-white">{t("noteAt", { time: formatTimecode(noteTime) })}</span>
                      <button type="button" className="text-neutral-500 underline" onClick={() => setNoteTime(null)}>
                        {t("removeTime")}
                      </button>
                    </div>
                  )
                ) : null}
                <div className="flex gap-2 items-start">
                  <textarea
                    ref={commentRef}
                    className="input h-12 text-sm flex-1"
                    placeholder={t("commentPlaceholder")}
                    value={commentDraft}
                    onChange={(e) => setCommentDraft(e.target.value)}
                  />
                  <button className="btn-primary !py-2" onClick={() => postComment(current.id, currentIsVideo ? noteTime : null)}>
                    {t("postComment")}
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* ---------- SHARE MODAL ---------- */}
      {/* GLE-230 (E7): share — centred modal, read-only link field,
          black COPY button, grey circular channel buttons in two rows:
          Messenger, WhatsApp, Facebook, Email / X, Pinterest, Threads. */}
      {shareOpen && (
        <div className="fixed inset-0 z-[65] bg-black/50 flex items-center justify-center p-4" onClick={() => setShareOpen(false)}>
          <div className="bg-white rounded-lg w-full max-w-md text-ink p-6" onClick={(e) => e.stopPropagation()} data-testid="share-modal">
            <div className="flex items-start justify-between mb-4">
              <h3 className="text-sm font-semibold tracking-[0.2em] uppercase">{t("share")}</h3>
              <button onClick={() => setShareOpen(false)} className="text-neutral-400 hover:text-neutral-900">✕</button>
            </div>
            {(() => {
              const url = typeof window !== "undefined" ? window.location.href : "";
              const enc = encodeURIComponent(url);
              const channels: { name: string; href: string; glyph: string }[] = [
                { name: "Messenger", href: `https://www.facebook.com/dialog/send?link=${enc}&app_id=966242223397117`, glyph: "M" },
                { name: "WhatsApp", href: `https://wa.me/?text=${enc}`, glyph: "W" },
                { name: "Facebook", href: `https://www.facebook.com/sharer/sharer.php?u=${enc}`, glyph: "f" },
                { name: "Email", href: `mailto:?subject=${encodeURIComponent(data.name)}&body=${enc}`, glyph: "✉" },
                { name: "X (Twitter)", href: `https://twitter.com/intent/tweet?url=${enc}&text=${encodeURIComponent(data.name)}`, glyph: "𝕏" },
                { name: "Pinterest", href: `https://pinterest.com/pin/create/button/?url=${enc}&description=${encodeURIComponent(data.name)}`, glyph: "P" },
                { name: "Threads", href: `https://www.threads.net/intent/post?text=${enc}`, glyph: "@" },
              ];
              return (
                <>
                  <div className="flex gap-2 mb-5">
                    <input className="input flex-1" readOnly value={url} onFocus={(e) => e.target.select()} />
                    <button
                      className="bg-black text-white text-xs font-medium uppercase tracking-widest px-4 shrink-0 hover:bg-neutral-800"
                      onClick={async () => {
                        try {
                          await navigator.clipboard.writeText(url);
                          setShareCopied(true);
                        } catch {}
                      }}
                    >
                      {shareCopied ? `✓ ${t("linkCopied")}` : "Copy"}
                    </button>
                  </div>
                  <div className="flex flex-wrap justify-center gap-3">
                    {channels.map((c) => (
                      <a
                        key={c.name}
                        href={c.href}
                        target="_blank"
                        rel="noreferrer"
                        className="flex flex-col items-center gap-1.5 w-16"
                        title={c.name}
                      >
                        <span className="h-11 w-11 rounded-full bg-neutral-200 hover:bg-neutral-300 flex items-center justify-center text-neutral-700 text-base font-semibold">
                          {c.glyph}
                        </span>
                        <span className="text-[11px] text-neutral-500">{c.name}</span>
                      </a>
                    ))}
                  </div>
                </>
              );
            })()}
          </div>
        </div>
      )}

      {/* ---------- FAVORITES DRAWER ---------- */}
      {showFavorites && (
        <FavoritesDrawer
          lists={lists}
          activeListId={activeList?.id ?? ""}
          setActiveListId={setActiveListId}
          allPhotos={visibleSets.flatMap((s) => s.photos)}
          onClose={() => setShowFavorites(false)}
          onCreate={(name, limit) => requireIdentity(() => createList(name, limit))}
          onStartPreset={(id) => requireIdentity(() => createList("", "", id))}
          onRename={renameList}
          onShare={shareList}
          presetLists={data.presetLists}
          fixedLimit={data.favoriteLimit}
          onToggle={toggleFavorite}
          onSaveNote={saveNote}
          onSubmit={submitList}
          onDownloadList={(id) => {
            setShowFavorites(false);
            setDownload({ photoId: null, all: true, listId: id });
          }}
          viewerEmail={viewerEmail}
          brand={data.brand}
          lang={data.language}
        />
      )}

      {favToast && !showFavorites && (
        <div className="fixed inset-x-0 bottom-4 z-[55] flex justify-center px-4 pointer-events-none" data-testid="fav-toast">
          <div className="pointer-events-auto flex items-center gap-3 rounded-full bg-neutral-900 py-1.5 pl-4 pr-1.5 text-sm text-white shadow-lg">
            <span className="truncate max-w-[55vw]">{favToast.text}</span>
            <button
              className="min-h-[36px] rounded bg-white px-3 text-xs font-medium text-neutral-900"
              onClick={() => {
                setFavToast(null);
                setShowFavorites(true);
              }}
            >
              View favorites
            </button>
          </div>
        </div>
      )}

      {/* ---------- DOWNLOAD DIALOG ---------- */}
      {download && (
        <div className="fixed inset-0 z-[60] bg-black/50 flex items-end sm:items-center justify-center p-0 sm:p-4">
          <div className="bg-white rounded-t-lg sm:rounded-lg p-6 w-full sm:max-w-sm text-ink max-h-[90vh] overflow-y-auto">
            <h3 className="font-display text-lg mb-3">
              {download.all ? t("dlAllTitle") : t("dlOneTitle")}
            </h3>
            {prepared ? (
              // Phase 5B platform: the photo is ready on the phone, hand it to the system.
              <div className="space-y-3">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                {prepared.file.type.startsWith("image/") && <img src={prepared.url} alt="" className="w-full max-h-60 object-contain rounded bg-neutral-50" />}
                {prepared.share ? (
                  <button className="btn-primary w-full" onClick={savePrepared}>
                    {device === "ios" ? t("saveToPhotos") : t("saveToGallery")}
                  </button>
                ) : null}
                <a className="btn-secondary w-full text-center block" href={prepared.url} target="_blank" rel="noreferrer" download={device === "ios" ? undefined : prepared.file.name}>
                  {t("openPhoto")}
                </a>
                <MobileSaveSteps device={device} all={false} stage={prepared.share ? "ready-share" : "ready"} lang={data.language} />
                {dlError && <p className="text-sm text-red-600">{dlError}</p>}
                <div className="flex justify-end">
                  <button className="btn-secondary" onClick={closeDownload}>
                    {t("done")}
                  </button>
                </div>
              </div>
            ) : dlQueued ? (
              <div className="space-y-3">
                <p className="text-sm text-neutral-700">{t("zipPreparing", { email: dlQueued })}</p>
                <div className="flex justify-end">
                  <button className="btn-secondary" onClick={closeDownload}>
                    {t("close")}
                  </button>
                </div>
              </div>
            ) : ((data.pinEnabled && pinNeeded) || (data.emailSingle && !download.all)) && !viewerEmail && !dlAuthed ? (
              // GLE-232 (E9): single download is auth-first — a
              // DOWNLOAD PHOTO sign-in (email + PIN) before any size choice.
              // The PIN is still validated server-side by /api/download.
              <form
                className="space-y-3"
                data-testid="download-auth"
                onSubmit={async (e) => {
                  e.preventDefault();
                  // G44: the email is registered with the gallery so the download is tracked to it.
                  if (dlEmail && !viewerEmail) {
                    await fetch(`/api/gallery/${data.slug}/unlock`, {
                      method: "POST",
                      headers: { "Content-Type": "application/json" },
                      body: JSON.stringify({ mode: "identify", email: dlEmail, name: "", optIn: data.campaignOptIn && idOptIn, source: "DOWNLOAD" }),
                    }).catch(() => {});
                  }
                  setDlAuthed(true);
                }}
              >
                <h3 className="text-sm font-semibold tracking-[0.2em] uppercase">{t("dlOneTitle")}</h3>
                <p className="text-sm text-neutral-600">{t("dlAuthBody", { brand: data.brand })}</p>
                <div>
                  <label className="label">{t("yourEmail")}</label>
                  <input className="input" type="email" required value={dlEmail} onChange={(e) => setDlEmail(e.target.value)} placeholder="you@example.com" autoFocus />
                </div>
                {data.pinEnabled && pinNeeded && (
                <div>
                  <label className="label">{t("pinLabel")}</label>
                  <input className="input" inputMode="numeric" value={pin} onChange={(e) => setPin(e.target.value)} placeholder="••••" />
                </div>
                )}
                {data.campaignOptIn && (
                  <label className="flex items-start gap-2 text-xs text-neutral-600">
                    <input type="checkbox" className="mt-0.5 h-4 w-4" checked={idOptIn} onChange={(e) => setIdOptIn(e.target.checked)} />
                    <span>Send me news and offers from {data.brand}</span>
                  </label>
                )}
                <div className="flex justify-end gap-2">
                  <button type="button" className="btn-secondary" onClick={closeDownload}>
                    {t("cancel")}
                  </button>
                  <button className="bg-black text-white text-xs font-medium uppercase tracking-widest px-5 py-2.5 hover:bg-neutral-800">{t("signInBtn")}</button>
                </div>
              </form>
            ) : !data.downloadEnabled ? (
              <p className="text-sm text-neutral-600">
                {data.accessGroup ? t("downloadsNotIncluded", { group: data.accessGroup.name }) : t("downloadsDisabled")}
              </p>
            ) : (
              <div className="space-y-3">
                {(() => {
                  const target = download.photoId
                    ? visibleSets.flatMap((s) => s.photos).find((p) => p.id === download.photoId)
                    : null;
                  if (target && target.mediaType === "VIDEO") {
                    // GLE-175: per-film downloads modal — Original vs Mobile-Friendly
                    return (
                      <div className="space-y-2" data-testid="film-download-options">
                        {([
                          { id: "original" as const, label: t("videoOriginalOption"), hint: formatBytes(target.fileSize) },
                          { id: "mobile" as const, label: t("videoMobileOption"), hint: "" },
                        ]).map((opt) => (
                          <label
                            key={opt.id}
                            className={`flex items-center gap-2 rounded border p-2.5 text-sm cursor-pointer ${
                              dlVariant === opt.id ? "border-neutral-900 ring-1 ring-neutral-900" : "border-neutral-200 hover:border-neutral-400"
                            }`}
                          >
                            <input
                              type="radio"
                              name="film-variant"
                              checked={dlVariant === opt.id}
                              onChange={() => setDlVariant(opt.id)}
                            />
                            <span className="flex-1">{opt.label}</span>
                            {opt.hint ? <span className="text-xs text-neutral-400">{opt.hint}</span> : null}
                          </label>
                        ))}
                      </div>
                    );
                  }
                  if (target && target.mediaType !== "IMAGE") {
                    return <p className="text-xs text-neutral-500">{t("rawsOriginal")}</p>;
                  }
                  if (target && data.singleSize && !data.isOwner) {
                    // G46: single photos come in one size chosen by the photographer.
                    return <p className="text-xs text-neutral-500">Size: {sizeLabel(t, data.singleSize)}</p>;
                  }
                  return (
                    <div className="space-y-3">
                      <div>
                        <label className="label">{t("size")}</label>
                        <select className="input" value={dlSize} onChange={(e) => setDlSize(e.target.value)}>
                          {data.downloadSizes.map((s) => (
                            <option key={s} value={s}>
                              {sizeLabel(t, s)}
                            </option>
                          ))}
                        </select>
                      </div>
                      {/* Download fix 2026-12-10: format choice for resized
                          single-photo downloads; Original always keeps the
                          untouched file and ZIPs stay JPEG. */}
                      {dlSize !== "original" && !download.all && (
                        <div data-testid="download-format">
                          <label className="label">{t("formatLabel")}</label>
                          <select className="input" value={dlFmt} onChange={(e) => setDlFmt(e.target.value as "jpg" | "png" | "webp")}>
                            {DOWNLOAD_FORMATS.map((f) => (
                              <option key={f.id} value={f.id}>
                                {f.label}
                              </option>
                            ))}
                          </select>
                        </div>
                      )}
                    </div>
                  );
                })()}
                {data.pinEnabled && pinNeeded && (
                  <div>
                    <label className="label">{t("pinLabel")}</label>
                    <input
                      className="input tracking-[0.5em] text-center"
                      maxLength={4}
                      inputMode="numeric"
                      value={pin}
                      onChange={(e) => setPin(e.target.value.replace(/\D/g, ""))}
                      placeholder="••••"
                    />
                  </div>
                )}
                {dlLeft !== null && !data.isOwner ? (
                  <p className="text-xs text-neutral-600" data-testid="downloads-left">
                    {dlLeft === 0 ? "You have used all the downloads for this gallery." : `You have ${dlLeft} download${dlLeft === 1 ? "" : "s"} left in this gallery.`}
                    {download.photoId && downloadedIds.has(download.photoId) ? " You already downloaded this one, so it will not count again." : ""}
                  </p>
                ) : (
                  data.freeDownloadCap !== null &&
                  !data.isOwner && (
                    <p className="text-xs text-neutral-500">
                      {download.all ? t("freeCapZip", { n: data.freeDownloadCap }) : t("freeCap", { n: data.freeDownloadCap })}
                    </p>
                  )
                )}
                <MobileSaveSteps device={device} all={download.all} stage="before" lang={data.language} />
                {dlParts && (
                  <div className="space-y-1">
                    <p className="text-xs text-neutral-500">{t("chooseParts")}</p>
                    {dlParts.map((pt) => (
                      <button key={pt.part} className="btn-secondary w-full" disabled={dlBusy} onClick={() => runDownload({ part: pt.part })}>
                        {t("part", { n: pt.part, files: pt.files })}
                      </button>
                    ))}
                  </div>
                )}
                {download.all && (dlNeedsEmail || device !== "desktop" || data.emailedDownloadAll) && (
                  <div className="space-y-2">
                    <label className="label">{t("emailMeLink")}</label>
                    <input className="input" type="email" placeholder="you@example.com" value={dlEmail} onChange={(e) => setDlEmail(e.target.value)} />
                    <button className="btn-secondary w-full" disabled={dlBusy || !dlEmail.includes("@")} onClick={() => runDownload({ email: true })}>
                      {t("sendLink")}
                    </button>
                  </div>
                )}
                {dlError && <p className="text-sm text-red-600">{dlError}</p>}
                <div className="flex justify-end gap-2">
                  <button className="btn-secondary" onClick={closeDownload}>
                    {t("cancel")}
                  </button>
                  <button className="btn-primary" onClick={() => runDownload()} disabled={dlBusy}>
                    {dlBusy ? t("preparing") : t("download")}
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* ---------- ACCESS GROUP CODE (Phase 5B platform) ---------- */}
      {groupOpen && (
        <div className="fixed inset-0 z-[60] bg-black/50 flex items-center justify-center p-4">
          <form onSubmit={unlockGroup} className="bg-white rounded-lg p-6 w-full max-w-sm text-ink space-y-3">
            <h3 className="font-display text-lg">{t("accessCode")}</h3>
            <p className="text-xs text-neutral-500">{t("groupBody", { brand: data.brand })}</p>
            <input className="input font-mono" placeholder={t("accessCode")} value={groupCode} onChange={(e) => setGroupCode(e.target.value)} required />
            {groupError && <p className="text-sm text-red-600">{groupError}</p>}
            <div className="flex justify-end gap-2">
              <button type="button" className="btn-secondary" onClick={() => setGroupOpen(false)}>
                {t("cancel")}
              </button>
              <button className="btn-primary">{t("continue")}</button>
            </div>
          </form>
        </div>
      )}

      {/* ---------- IDENTIFY DIALOG ---------- */}
      {/* GLE-231 (E8): FAVORITES dialog — fixed copy, email ONLY,
          black SIGN IN button. This is the gallery email-registration wall
          for favorites, comments and downloads alike. */}
      {identify.open && (
        <div className="fixed inset-0 z-[60] bg-black/50 flex items-center justify-center p-4">
          <form onSubmit={submitIdentify} className="bg-white rounded-lg p-6 w-full max-w-sm text-ink space-y-3" data-testid="favorites-dialog">
            <h3 className="text-sm font-semibold tracking-[0.2em] uppercase">{t("favorites")}</h3>
            <p className="text-sm text-neutral-600">{t("favDialogBody")}</p>
            <div>
              <label className="label">{t("yourEmail")}</label>
              <input
                className="input"
                type="email"
                placeholder="you@example.com"
                value={idEmail}
                onChange={(e) => setIdEmail(e.target.value)}
                required
                autoFocus
              />
            </div>
            {data.campaignOptIn && (
              <label className="flex items-start gap-2 text-xs text-neutral-600">
                <input type="checkbox" className="mt-0.5 accent-neutral-900" checked={idOptIn} onChange={(e) => setIdOptIn(e.target.checked)} />
                <span>{t("optIn", { brand: data.brand })}</span>
              </label>
            )}
            <div className="flex justify-end gap-2">
              <button type="button" className="btn-secondary" onClick={() => setIdentify({ open: false, then: null })}>
                {t("cancel")}
              </button>
              <button className="bg-black text-white text-xs font-medium uppercase tracking-widest px-5 py-2.5 hover:bg-neutral-800">{t("signInBtn")}</button>
            </div>
          </form>
        </div>
      )}

      {/* ---------- CONFIRM EMAIL (GLE-122) ---------- */}
      {data.needsVerification && !verifyOpen && !verifyDismissed && (
        <div className="fixed bottom-4 left-4 right-4 sm:left-auto sm:max-w-sm z-50 bg-white text-ink rounded-lg shadow-lg p-4 space-y-2">
          <p className="text-xs text-neutral-600">{t("verifyIntro", { email: viewerEmail })}</p>
          <div className="flex justify-end gap-2">
            <button type="button" className="btn-secondary" onClick={() => setVerifyDismissed(true)}>
              {t("verifyLater")}
            </button>
            <button type="button" className="btn-primary" onClick={openVerify}>
              {t("verifyTitle")}
            </button>
          </div>
        </div>
      )}
      {verifyOpen && (
        <div className="fixed inset-0 z-[70] bg-black/50 flex items-center justify-center p-4">
          <form onSubmit={submitVerifyCode} className="bg-white rounded-lg p-6 w-full max-w-sm text-ink space-y-3">
            <h3 className="font-display text-lg">{t("verifyTitle")}</h3>
            <p className="text-xs text-neutral-500">
              {verifySent ? t("verifyBody", { email: verifyEmail }) : t("verifyIntro", { email: verifyEmail })}
            </p>
            {verifySent && (
              <input
                className="input text-center tracking-widest uppercase"
                value={verifyCode}
                onChange={(e) => setVerifyCode(e.target.value)}
                autoComplete="one-time-code"
                maxLength={12}
                required
                autoFocus
              />
            )}
            {verifyError && <p className="text-sm text-red-600">{verifyError}</p>}
            <div className="flex flex-wrap justify-end gap-2">
              <button type="button" className="btn-secondary" onClick={() => setVerifyOpen(false)}>
                {t("verifyLater")}
              </button>
              {verifySent ? (
                <>
                  <button type="button" className="btn-secondary" disabled={verifyBusy} onClick={requestVerifyCode}>
                    {t("verifyResend")}
                  </button>
                  <button className="btn-primary" disabled={verifyBusy}>
                    {t("verifyConfirm")}
                  </button>
                </>
              ) : (
                <button type="button" className="btn-primary" disabled={verifyBusy} onClick={requestVerifyCode}>
                  {t("verifySend")}
                </button>
              )}
            </div>
          </form>
        </div>
      )}

      {/* ---------- SLIDESHOW (image items; videos and bare RAW files are skipped) ---------- */}
      {slideshowOpen && (
        <Slideshow
          photos={photos
            .filter((p) => displaySrc(p))
            .map((p) => ({ ...p, url: displaySrc(p, 2048) }))}
          musicUrl={data.slideshowMusicUrl}
          title={data.name}
          onClose={() => setSlideshowOpen(false)}
        />
      )}

      {/* ---------- STORE (buy dialog / cart / checkout) ---------- */}
      {storeApi.element}

      {/* ---------- CLIENT EXCLUSIVE UNLOCK ---------- */}
      {exclusiveOpen && (
        <div className="fixed inset-0 z-[60] bg-black/50 flex items-center justify-center p-4">
          <form onSubmit={unlockExclusive} className="bg-white rounded-lg p-6 w-full max-w-sm text-ink space-y-3">
            <h3 className="font-display text-lg">{t("exTitle")}</h3>
            <p className="text-xs text-neutral-500">{t("exBody", { brand: data.brand })}</p>
            <input
              className="input"
              type="email"
              placeholder="you@example.com"
              value={exEmail}
              onChange={(e) => setExEmail(e.target.value)}
              required
            />
            <input
              className="input"
              type="password"
              placeholder={t("accessPassword")}
              value={exPassword}
              onChange={(e) => setExPassword(e.target.value)}
              required
            />
            {exError && <p className="text-sm text-red-600">{exError}</p>}
            <div className="flex justify-end gap-2">
              <button type="button" className="btn-secondary" onClick={() => setExclusiveOpen(false)}>
                {t("cancel")}
              </button>
              <button className="btn-primary">{t("unlock")}</button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}

// GLE-171: one film in the hybrid home's Films section — a wide card with the
// poster, a play glyph, and the film's title, type and duration.
function FilmCard({
  photo,
  label,
  videoWord,
  onOpen,
}: {
  photo: GalleryPhoto;
  label: string;
  videoWord: string;
  onOpen: () => void;
}) {
  const title = photo.filename.replace(/\.[^.]+$/, "");
  return (
    <button type="button" onClick={onOpen} className="group relative block text-left w-full overflow-hidden rounded" data-testid="film-card">
      <div className="relative aspect-video w-full bg-neutral-900">
        {photo.posterUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={photo.posterUrl} alt={title} className="absolute inset-0 w-full h-full object-cover transition-transform duration-500 group-hover:scale-[1.03]" loading="lazy" />
        ) : null}
        <div className="absolute inset-0 bg-gradient-to-t from-black/70 via-black/10 to-transparent" />
        <span className="absolute inset-0 flex items-center justify-center">
          <span className="h-14 w-14 rounded-full border border-white/70 bg-black/30 flex items-center justify-center text-white text-xl transition-transform group-hover:scale-110">
            ▶
          </span>
        </span>
        <span className="absolute left-4 right-4 bottom-3 text-white">
          <span className="gallery-display block text-lg truncate">{title}</span>
          <span className="block text-[11px] tracking-widest uppercase text-white/70">
            {label || videoWord}
            {photo.durationSec ? ` · ${formatDuration(photo.durationSec)}` : ""}
          </span>
        </span>
      </div>
    </button>
  );
}

// GLE-172: chapter navigation under the film — a slim seek bar with one marker
// per chapter plus a scrollable chapter list. Clicking either seeks the player.
function ChapterNav({
  chapters,
  duration,
  time,
  onSeek,
}: {
  chapters: { id: string; title: string; startSeconds: number }[];
  duration: number;
  time: number;
  onSeek: (sec: number) => void;
}) {
  const active = chapters.reduce<{ id: string } | null>(
    (acc, c) => (c.startSeconds <= time + 0.25 ? { id: c.id } : acc),
    null
  );
  return (
    <div className="w-full max-w-3xl px-2 pb-1 select-none" data-testid="chapter-nav">
      <div
        className="relative h-6 cursor-pointer group"
        data-testid="chapter-seekbar"
        onClick={(e) => {
          const r = e.currentTarget.getBoundingClientRect();
          if (r.width <= 0) return;
          onSeek(Math.max(0, Math.min(duration, ((e.clientX - r.left) / r.width) * duration)));
        }}
      >
        <div className="absolute left-0 right-0 top-1/2 -translate-y-1/2 h-1 rounded bg-neutral-300 transition-all group-hover:h-1.5" />
        <div
          className="absolute left-0 top-1/2 -translate-y-1/2 h-1 rounded bg-neutral-800 transition-all group-hover:h-1.5"
          style={{ width: `${Math.max(0, Math.min(100, (time / duration) * 100))}%` }}
        />
        {chapters.map((c) => (
          <button
            key={c.id}
            type="button"
            className="absolute top-1/2 -translate-y-1/2 -translate-x-1/2 h-3.5 w-[3px] rounded-sm bg-neutral-800 hover:scale-y-125"
            style={{ left: `${Math.max(0.5, Math.min(99.5, (c.startSeconds / duration) * 100))}%` }}
            title={`${formatTimecode(c.startSeconds)} · ${c.title}`}
            aria-label={`${c.title} (${formatTimecode(c.startSeconds)})`}
            data-testid="chapter-marker"
            onClick={(e) => {
              e.stopPropagation();
              onSeek(c.startSeconds);
            }}
          />
        ))}
      </div>
      <div className="flex gap-1.5 overflow-x-auto pb-1" data-testid="chapter-list">
        {chapters.map((c) => (
          <button
            key={c.id}
            type="button"
            onClick={() => onSeek(c.startSeconds)}
            className={`shrink-0 text-[11px] px-2 py-1 rounded border transition-colors ${
              active?.id === c.id
                ? "bg-neutral-900 text-white border-neutral-900"
                : "text-neutral-600 border-neutral-300 hover:bg-neutral-100"
            }`}
            data-testid="chapter-item"
          >
            <span className="font-mono mr-1 opacity-70">{formatTimecode(c.startSeconds)}</span>
            {c.title}
          </button>
        ))}
      </div>
    </div>
  );
}

function Cover({ data, embedUrl }: { data: GalleryData; embedUrl: string }) {
  const { t } = galleryT(data.language);
  const dateLocale = galleryDateLocale(data.language);
  if (data.coverStyle === "none") {
    return (
      <div className="max-w-6xl mx-auto px-4 pt-12 pb-4">
        <h1 className="gallery-display text-4xl">{data.name}</h1>
        {data.eventDate && (
          <p className="text-sm opacity-60 mt-1">{new Date(data.eventDate).toLocaleDateString(dateLocale, { year: "numeric", month: "long", day: "numeric" })}</p>
        )}
      </div>
    );
  }

  const focal = { objectPosition: `${data.focalX * 100}% ${data.focalY * 100}%` };
  const dateStr = data.eventDate
    ? new Date(data.eventDate).toLocaleDateString(dateLocale, { year: "numeric", month: "long", day: "numeric" })
    : "";

  const media = embedUrl ? (
    <iframe
      src={embedUrl}
      className="absolute inset-0 w-full h-full pointer-events-none"
      style={{ transform: "scale(1.4)" }}
      allow="autoplay; fullscreen"
      title="Cover video"
    />
  ) : data.coverMediaType === "VIDEO" && data.coverUrl ? (
    <video
      src={data.coverUrl}
      className="absolute inset-0 w-full h-full object-cover"
      style={focal}
      autoPlay
      muted
      loop
      playsInline
    />
  ) : data.coverUrl ? (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={data.coverUrl} alt={data.name} className="absolute inset-0 w-full h-full object-cover" style={focal} />
  ) : (
    <div className="absolute inset-0" style={{ background: "var(--g-muted)" }} />
  );

  const titleBlock = (dark: boolean) => (
    <div className={dark ? "text-white" : ""}>
      {/* GLE-227 (E1): cover titles are uppercase sans, and the title
          fades in shortly after load. */}
      <h1 className="gallery-display uppercase text-4xl md:text-6xl leading-tight gallery-title-anim">{data.name}</h1>
      {dateStr && <p className="text-sm tracking-widest uppercase mt-3 opacity-80">{dateStr}</p>}
      <a
        href="#grid"
        onClick={(e) => {
          e.preventDefault();
          window.scrollTo({ top: window.innerHeight * 0.8, behavior: "smooth" });
        }}
        className={`inline-block mt-6 border px-5 py-2 text-xs tracking-widest uppercase hover:opacity-70 ${
          dark ? "border-white/70" : ""
        }`}
        style={dark ? {} : { borderColor: "var(--g-text)" }}
      >
        {t("viewGallery")}
      </a>
    </div>
  );

  switch (data.coverStyle) {
    case "novel":
      return (
        <div className="relative h-[85vh] overflow-hidden flex items-center justify-center text-center">
          {media}
          <div className="absolute inset-0 bg-black/30" />
          <div className="relative z-10">{titleBlock(true)}</div>
        </div>
      );
    case "frame":
      return (
        <div className="p-6 md:p-10">
          <div className="relative h-[75vh] overflow-hidden flex items-center justify-center text-center border-8" style={{ borderColor: "var(--g-muted)" }}>
            {media}
            <div className="absolute inset-0 bg-black/25" />
            <div className="relative z-10">{titleBlock(true)}</div>
          </div>
        </div>
      );
    case "stripe":
      return (
        <div className="grid md:grid-cols-2 min-h-[70vh]">
          <div className="flex items-center justify-center p-10 order-2 md:order-1">{titleBlock(false)}</div>
          <div className="relative h-[40vh] md:h-auto overflow-hidden order-1 md:order-2">{media}</div>
        </div>
      );
    case "journal":
      return (
        <div>
          <div className="relative h-[60vh] overflow-hidden">{media}</div>
          <div className="text-center py-12 px-4">{titleBlock(false)}</div>
        </div>
      );
    case "divider":
      return (
        <div className="relative h-[85vh] overflow-hidden flex items-center justify-center text-center">
          {media}
          <div className="absolute inset-0 bg-black/30" />
          <div className="relative z-10 text-white">
            <div className="w-24 h-px bg-white/70 mx-auto mb-6" />
            {titleBlock(true)}
            <div className="w-24 h-px bg-white/70 mx-auto mt-6" />
          </div>
        </div>
      );
    case "vintage":
      return (
        <div className="px-6 pt-14 pb-10 md:pt-20 text-center" style={{ background: "var(--g-muted)" }}>
          <div className="mx-auto max-w-3xl bg-white p-3 md:p-4 shadow-sm">
            <div className="relative h-[55vh] overflow-hidden">{media}</div>
          </div>
          <div className="mt-10">
            <p className="text-[11px] tracking-[0.4em] uppercase opacity-60 mb-3">{data.brand}</p>
            {titleBlock(false)}
          </div>
        </div>
      );
    // GLE-166: five additional curated cover designs (13 total with the originals).
    case "marco":
      return (
        <div className="relative h-[85vh] overflow-hidden flex items-end justify-center text-center">
          {media}
          <div className="absolute inset-0 bg-black/25" />
          <div className="absolute inset-4 md:inset-6 border border-white/70 pointer-events-none" />
          <div className="relative z-10 pb-14 px-6">{titleBlock(true)}</div>
        </div>
      );
    case "banner": // GLE-223: "Spotlight": full-bleed full screen, title centered over the photo.
      return (
        <div className="relative h-screen overflow-hidden flex items-center justify-center text-center">
          {media}
          <div className="absolute inset-0 bg-black/30" />
          <div className="relative z-10">{titleBlock(true)}</div>
          {/* GLE-227 (E1): studio name in small caps at bottom centre over a foot gradient. */}
          <div className="absolute inset-x-0 bottom-0 h-28 bg-gradient-to-t from-black/50 to-transparent pointer-events-none" />
          <p className="absolute bottom-5 inset-x-0 z-10 text-white/90 text-xs tracking-[0.3em] uppercase">{data.brand}</p>
        </div>
      );
    case "album": // GLE-223: "Side Panel": title panel left, photo right.
      return (
        <div className="grid md:grid-cols-2 min-h-[70vh]">
          <div className="flex items-center justify-center p-10 order-2 md:order-1">{titleBlock(false)}</div>
          <div className="relative h-[40vh] md:h-auto overflow-hidden order-1 md:order-2">{media}</div>
        </div>
      );
    case "heading":
      return (
        <div>
          <div className="text-center py-12 px-4">{titleBlock(false)}</div>
          <div className="relative h-[60vh] overflow-hidden">{media}</div>
        </div>
      );
    case "studio":
      return (
        <div className="px-6 pt-14 pb-10 md:pt-20 text-center">
          <div className="mb-10">{titleBlock(false)}</div>
          <div className="mx-auto max-w-5xl">
            <div className="relative h-[60vh] overflow-hidden">{media}</div>
          </div>
        </div>
      );
    default: // classic
      return (
        <div className="relative h-[85vh] overflow-hidden flex items-end">
          {media}
          <div className="absolute inset-0 bg-gradient-to-t from-black/60 via-transparent to-transparent" />
          <div className="relative z-10 p-10">{titleBlock(true)}</div>
        </div>
      );
  }
}

function GridItem({
  photo,
  data,
  favorited,
  frame,
  onOpen,
  onFavorite,
  onDownload,
  onBuy,
  onShare,
  spacing,
  downloaded = false,
  noDownload = false,
}: {
  /** Contact sheet frame number: the photo's place in the gallery, from 1. */
  frame?: number;
  downloaded?: boolean;
  noDownload?: boolean;
  photo: GalleryPhoto;
  data: GalleryData;
  favorited: boolean;
  onOpen: () => void;
  onFavorite: () => void;
  onDownload: () => void;
  onBuy: (() => void) | null;
  onShare: () => void;
  spacing: string;
}) {
  const { t } = galleryT(data.language);
  // GLE-149: tiles take the media's own stored shape. object-cover is only used
  // inside that true ratio, so it crops nothing. Unknown size: natural intrinsic ratio.
  const ratio =
    photo.width && photo.height && photo.width > 0 && photo.height > 0 ? photo.width / photo.height : null;
  const ratioStyle = ratio ? { aspectRatio: ratio } : undefined;
  const fillClass = ratio ? "h-full object-cover" : "";
  // Width-parameterised rendition URLs (identical URLs mean the source cannot
  // be resized, e.g. a Quick Share direct URL — then srcset is pointless).
  const src640 = displaySrc(photo, 640);
  const src1024 = displaySrc(photo, 1024);
  const hasSrcSet = !!src640 && src640 !== src1024;
  return (
    // Contact sheet: every frame carries its number underneath in mono; a
    // favorite gets the red pencil ring and a red number with a heart.
    <div className={`break-inside-avoid ${spacing === "large" ? "mb-6" : "mb-2"}`} data-frame={frame}>
    <div
      className={`relative group cursor-pointer overflow-hidden ${favorited ? "pick-ring-inset" : ""}`}
      onClick={onOpen}
    >
      {photo.mediaType === "EMBED" ? (
        <div className="relative w-full aspect-video flex items-center justify-center" style={{ background: "var(--g-muted)" }} data-testid="embed-tile">
          {photo.posterUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={photo.posterUrl} alt={photo.filename} loading="lazy" className="absolute inset-0 h-full w-full object-cover" />
          ) : null}
          <span className="relative inline-flex h-14 w-14 items-center justify-center rounded-full bg-black/60 text-white">
            <PlayIcon className="h-6 w-6" />
          </span>
          <span className="absolute top-2 left-2 text-[10px] tracking-wide uppercase bg-black/60 text-white px-1.5 py-0.5 rounded pointer-events-none">{t("video")}</span>
        </div>
      ) : photo.mediaType === "VIDEO" ? (
        <div className="w-full" style={ratioStyle}>
          {photo.url ? (
            <video
              src={photo.url}
              poster={photo.posterUrl || undefined}
              controls
              preload="metadata"
              playsInline
              className={`w-full block ${fillClass}`}
              onClick={(e) => e.stopPropagation()}
            />
          ) : photo.posterUrl ? (
            // GLE-115: visitors get the poster, the original video URL is owner only.
            // eslint-disable-next-line @next/next/no-img-element
            <img src={photo.posterUrl} alt={photo.filename} loading="lazy" className={`w-full block ${fillClass}`} />
          ) : (
            <div className="w-full h-full min-h-32" style={{ background: "var(--g-muted)" }} />
          )}
          <span className="absolute top-2 left-2 flex flex-col items-start gap-1 pointer-events-none">
            <span className="text-[10px] tracking-wide uppercase bg-black/60 text-white px-1.5 py-0.5 rounded">
              {t("video")}{photo.durationSec ? ` · ${formatDuration(photo.durationSec)}` : ""}
            </span>
            {filmLabel(t, photo) && (
              <span className="text-[10px] tracking-wide uppercase bg-white/90 text-neutral-900 px-1.5 py-0.5 rounded" data-testid="film-type-badge">
                {filmLabel(t, photo)}
              </span>
            )}
          </span>
        </div>
      ) : photo.mediaType === "RAW" && !photo.posterUrl ? (
        <div
          className={`w-full ${ratio ? "" : "aspect-[3/2]"} flex flex-col items-center justify-center gap-1 text-center px-3`}
          style={{ background: "var(--g-muted)", ...ratioStyle }}
        >
          <span className="text-[10px] tracking-widest uppercase border px-2 py-0.5 rounded" style={{ borderColor: "var(--g-text)" }}>
            RAW
          </span>
          {(data.showFilenames || data.isOwner) && <span className="text-xs opacity-80 break-all">{photo.filename}</span>}
          {photo.fileSize ? <span className="text-[10px] opacity-50">{formatBytes(photo.fileSize)}</span> : null}
        </div>
      ) : (
        <>
          {/* Mobile fix 2026-12-10: srcset lets the browser pick the rendition
              for its own column width and pixel density; decoding=async keeps
              scrolling smooth while tiles decode. */}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={displaySrc(photo, data.thumbSize === "large" ? 1024 : 640)}
            srcSet={hasSrcSet ? `${src640} 640w, ${src1024} 1024w, ${displaySrc(photo, 2048)} 2048w` : undefined}
            sizes={
              hasSrcSet
                ? data.thumbSize === "large"
                  ? "(max-width: 768px) 50vw, (max-width: 1280px) 34vw, 25vw"
                  : "(max-width: 768px) 50vw, (max-width: 1280px) 25vw, 20vw"
                : undefined
            }
            alt={photo.filename}
            loading="lazy"
            decoding="async"
            className={`w-full block ${ratio ? "object-cover" : ""}`}
            style={ratioStyle}
          />
          {photo.mediaType === "RAW" && (
            <span className="absolute top-2 left-2 text-[10px] tracking-wide uppercase bg-black/60 text-white px-1.5 py-0.5 rounded pointer-events-none">
              RAW
            </span>
          )}
        </>
      )}
      {data.watermark && photo.mediaType === "VIDEO" && (
        <div className="watermark-overlay">
          <span>{data.watermarkText}</span>
        </div>
      )}
      {/* GLE-229 (E4): hover — dark gradient at the foot with 4
          CENTRED icons: cart, heart, download, share. */}
      <div
        className={`absolute inset-x-0 ${
          photo.mediaType === "VIDEO"
            ? "top-0 bg-gradient-to-b" // keep the native video controls at the bottom usable
            : "bottom-0 bg-gradient-to-t"
        } from-black/50 to-transparent opacity-0 group-hover:opacity-100 transition-opacity flex justify-center gap-5 p-3 text-white text-lg gal-thumb-actions`}
      >
        {onBuy && (
          <button
            onClick={(e) => {
              e.stopPropagation();
              onBuy();
            }}
            title={t("buyPhoto")}
            className="transition-opacity hover:opacity-70"
          >
            <CartIcon className="h-5 w-5" />
          </button>
        )}
        {!data.isQuickShare && data.favoritesEnabled && (
          <button
            onClick={(e) => {
              e.stopPropagation();
              onFavorite();
            }}
            title={t("favorite")}
            className="transition-opacity hover:opacity-70"
          >
            {favorited ? <HeartIcon className="h-5 w-5 fill-current" /> : <HeartIcon className="h-5 w-5" />}
          </button>
        )}
        {data.downloadEnabled &&
          data.allowSingle &&
          photo.mediaType !== "EMBED" &&
          !noDownload &&
          (photo.mediaType !== "VIDEO" || (data.videoDownloadEnabled && !photo.downloadDisabled)) && (
            <button
              onClick={(e) => {
                e.stopPropagation();
                onDownload();
              }}
              title={t("download")}
              className="transition-opacity hover:opacity-70"
            >
              <DownloadIcon className="h-5 w-5" />
            </button>
          )}
        {!data.isQuickShare && data.socialSharing && (
          <button
            onClick={(e) => {
              e.stopPropagation();
              onShare();
            }}
            title={t("share")}
            className="transition-opacity hover:opacity-70"
          >
            <ShareIcon className="h-5 w-5" />
          </button>
        )}
      </div>
      {favorited && (
        <span className="absolute top-2 right-2 frame-tag is-picked !p-1" data-testid="pick-mark">
          <HeartIcon className="h-3.5 w-3.5 fill-current" />
        </span>
      )}
      {(downloaded || photo.hidden) && (
        <span className="absolute bottom-2 left-2 flex gap-1 pointer-events-none">
          {downloaded && (
            <span className="inline-flex items-center gap-1 rounded bg-black/65 px-1.5 py-0.5 text-[10px] uppercase tracking-wide text-white" title="You already downloaded this photo" data-testid="downloaded-badge">
              <DownloadIcon className="h-3 w-3" /> ✓
            </span>
          )}
          {photo.hidden && <span className="rounded bg-black/65 px-1.5 py-0.5 text-[10px] uppercase tracking-wide text-white">Hidden from guests</span>}
        </span>
      )}
    </div>
    {frame ? (
      <p className={`gal-frame-no ${favorited ? "is-picked" : ""}`} aria-hidden="true">
        {String(frame).padStart(3, "0")}
        {favorited ? " \u2665" : ""}
      </p>
    ) : null}
    </div>
  );
}

function FavoritesDrawer({
  lists,
  activeListId,
  setActiveListId,
  allPhotos,
  onClose,
  onCreate,
  onToggle,
  onSaveNote,
  onSubmit,
  onDownloadList,
  viewerEmail,
  brand,
  lang,
  onStartPreset,
  onRename,
  onShare,
  presetLists,
  fixedLimit,
}: {
  onStartPreset: (presetId: string) => void;
  onRename: (listId: string, name: string) => Promise<string | null>;
  onShare: (listId: string) => Promise<string>;
  presetLists: GalleryData["presetLists"];
  fixedLimit: number | null;
  lists: GalleryData["lists"];
  activeListId: string;
  setActiveListId: (id: string) => void;
  allPhotos: GalleryPhoto[];
  onClose: () => void;
  onCreate: (name: string, limit: string) => void;
  onToggle: (photoId: string) => void;
  onSaveNote: (listId: string, photoId: string, note: string) => void;
  onSubmit: (listId: string, message: string) => Promise<string | null>;
  onDownloadList: (listId: string) => void;
  viewerEmail: string;
  brand: string;
  lang: string;
}) {
  const { t } = galleryT(lang);
  const [submitOpen, setSubmitOpen] = useState(false);
  const [submitMsg, setSubmitMsg] = useState("");
  const [submitErr, setSubmitErr] = useState("");
  const [submitBusy, setSubmitBusy] = useState(false);
  const [newName, setNewName] = useState("");
  const [newLimit, setNewLimit] = useState("");
  const [creating, setCreating] = useState(false);
  const active = lists.find((l) => l.id === activeListId) ?? lists[0] ?? null;
  const photoById = new Map(allPhotos.map((p) => [p.id, p]));
  // G69: picks are shown in the order the photos were taken (gallery order when no capture time).
  const orderOf = new Map(allPhotos.map((p, i) => [p.id, i]));
  const sortedFavorites = active
    ? [...active.favorites].sort((a, b) => {
        const pa = photoById.get(a.photoId);
        const pb = photoById.get(b.photoId);
        const ta = pa?.capturedAt ? Date.parse(pa.capturedAt) : NaN;
        const tb = pb?.capturedAt ? Date.parse(pb.capturedAt) : NaN;
        if (!Number.isNaN(ta) && !Number.isNaN(tb) && ta !== tb) return ta - tb;
        return (orderOf.get(a.photoId) ?? 0) - (orderOf.get(b.photoId) ?? 0);
      })
    : [];
  const [renaming, setRenaming] = useState(false);
  const [renameVal, setRenameVal] = useState("");
  const [renameErr, setRenameErr] = useState("");
  const [shareLink, setShareLink] = useState("");
  const [shareNote, setShareNote] = useState("");
  useEffect(() => {
    setRenaming(false);
    setShareLink("");
    setShareNote("");
  }, [activeListId]);
  const openPresets = presetLists.filter((p) => !lists.some((l) => l.name === p.name));

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/40" onClick={onClose}>
      <aside
        className="w-full max-w-md bg-white h-full overflow-y-auto text-ink p-5"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between mb-4">
          <h2 className="font-display text-xl">{t("favLists")}</h2>
          <button onClick={onClose} className="text-neutral-400 hover:text-neutral-900">
            ✕
          </button>
        </div>

        {!viewerEmail && lists.length === 0 && (
          <p className="text-xs text-neutral-500 mb-3">{t("favIntro")}</p>
        )}

        <div className="flex flex-wrap gap-2 mb-4">
          {lists.map((l) => (
            <button
              key={l.id}
              onClick={() => setActiveListId(l.id)}
              className={`text-xs px-3 py-1.5 rounded border ${
                active?.id === l.id
                  ? "bg-neutral-900 text-white border-neutral-900"
                  : "border-neutral-300 text-neutral-600"
              }`}
            >
              {l.name} ({l.favorites.length}
              {l.selectionLimit ? `/${l.selectionLimit}` : ""}){l.submittedAt ? " ✓" : ""}
            </button>
          ))}
          <button
            onClick={() => setCreating((v) => !v)}
            className="text-xs px-3 py-1.5 rounded border border-dashed border-neutral-400 text-neutral-500"
          >
            {t("newList")}
          </button>
        </div>

        {openPresets.length > 0 && (
          <div className="mb-4 space-y-2" data-testid="preset-lists">
            <p className="text-xs uppercase tracking-wide text-neutral-500">From {brand}</p>
            {openPresets.map((p) => (
              <div key={p.id} className="rounded-lg border border-neutral-200 p-3">
                <div className="flex items-center gap-2">
                  <p className="text-sm font-medium flex-1">
                    {p.name}
                    {p.selectionLimit ? <span className="text-neutral-500 font-normal"> · pick up to {p.selectionLimit}</span> : null}
                  </p>
                  <button className="btn-secondary !py-1.5 text-xs min-h-[36px]" onClick={() => onStartPreset(p.id)}>
                    Start
                  </button>
                </div>
                {p.instructions && <p className="text-xs text-neutral-600 mt-1 whitespace-pre-line">{p.instructions}</p>}
              </div>
            ))}
          </div>
        )}

        {creating && (
          <form
            className="card p-3 mb-4 space-y-2"
            onSubmit={(e) => {
              e.preventDefault();
              if (!newName.trim()) return;
              onCreate(newName.trim(), newLimit);
              setNewName("");
              setNewLimit("");
              setCreating(false);
            }}
          >
            <input
              className="input"
              placeholder={t("listName")}
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              autoFocus
            />
            {fixedLimit ? (
              <p className="text-xs text-neutral-500">You can pick up to {fixedLimit} photos in a list.</p>
            ) : (
              <input
                className="input"
                type="number"
                min={1}
                placeholder={t("selectionLimit")}
                value={newLimit}
                onChange={(e) => setNewLimit(e.target.value)}
              />
            )}
            <button className="btn-primary w-full !py-1.5">{t("createList")}</button>
          </form>
        )}

        {active ? (
          <>
            {active.instructions ? (
              <p className="text-xs bg-neutral-50 border border-neutral-200 text-neutral-700 rounded p-2 mb-3 whitespace-pre-line" data-testid="list-instructions">
                {active.instructions}
              </p>
            ) : null}
            {renaming ? (
              <form
                className="flex gap-2 mb-3"
                onSubmit={async (e) => {
                  e.preventDefault();
                  const err = await onRename(active.id, renameVal);
                  if (err) setRenameErr(err);
                  else setRenaming(false);
                }}
              >
                <input className="input flex-1" value={renameVal} onChange={(e) => setRenameVal(e.target.value)} maxLength={80} autoFocus aria-label="List name" />
                <button className="btn-primary !py-1.5 text-xs">Save</button>
                <button type="button" className="btn-secondary !py-1.5 text-xs" onClick={() => setRenaming(false)}>
                  {t("cancel")}
                </button>
              </form>
            ) : (
              <div className="flex flex-wrap gap-x-4 gap-y-1 mb-3 text-xs">
                <button
                  className="underline underline-offset-2 text-neutral-600 min-h-[32px]"
                  onClick={() => {
                    setRenameVal(active.name);
                    setRenameErr("");
                    setRenaming(true);
                  }}
                  data-testid="list-rename"
                >
                  Rename list
                </button>
                {active.favorites.length > 0 && (
                  <button
                    className="underline underline-offset-2 text-neutral-600 min-h-[32px]"
                    data-testid="list-share"
                    onClick={async () => {
                      const link = await onShare(active.id);
                      if (!link) return setShareNote("Could not make a link. Please try again.");
                      setShareLink(link);
                      try {
                        if (navigator.share) await navigator.share({ title: active.name, url: link });
                        else {
                          await navigator.clipboard.writeText(link);
                          setShareNote("Link copied.");
                        }
                      } catch {
                        setShareNote("");
                      }
                    }}
                  >
                    Share list
                  </button>
                )}
              </div>
            )}
            {renameErr && <p className="text-xs text-red-600 mb-2">{renameErr}</p>}
            {shareLink && (
              <div className="mb-3">
                <input className="input text-xs" readOnly value={shareLink} onFocus={(e) => e.currentTarget.select()} aria-label="Share link" />
                <p className="text-[11px] text-neutral-500 mt-1">{shareNote || "Anyone who can open this gallery can see this list with the link."}</p>
              </div>
            )}
            {active.submittedAt ? (
              <p className="text-xs bg-ok-50 text-ok-700 rounded p-2 mb-3">
                {t("sentOn", { brand, date: new Date(active.submittedAt).toLocaleDateString(galleryDateLocale(lang), { month: "long", day: "numeric" }) })}
              </p>
            ) : active.favorites.length > 0 ? (
              submitOpen ? (
                <div className="card p-3 mb-3 space-y-2">
                  <p className="text-xs text-neutral-600">{t("sendIntro", { list: active.name, n: active.favorites.length, brand })}</p>
                  <textarea
                    className="input h-16 text-xs"
                    placeholder={t("messagePlaceholder")}
                    value={submitMsg}
                    onChange={(e) => setSubmitMsg(e.target.value)}
                  />
                  {submitErr && <p className="text-xs text-red-600">{submitErr}</p>}
                  <div className="flex gap-2 justify-end">
                    <button className="btn-secondary !py-1 text-xs" onClick={() => setSubmitOpen(false)}>
                      {t("cancel")}
                    </button>
                    <button
                      className="btn-primary !py-1 text-xs"
                      disabled={submitBusy}
                      onClick={async () => {
                        setSubmitBusy(true);
                        setSubmitErr("");
                        const e = await onSubmit(active.id, submitMsg.trim());
                        setSubmitBusy(false);
                        if (e) setSubmitErr(e);
                        else {
                          setSubmitOpen(false);
                          setSubmitMsg("");
                        }
                      }}
                    >
                      {submitBusy ? t("sending") : t("sendToPhotographer")}
                    </button>
                  </div>
                </div>
              ) : (
                <button className="btn-primary w-full !py-1.5 text-xs mb-3" onClick={() => setSubmitOpen(true)}>
                  {t("imDone", { brand })}
                </button>
              )
            ) : null}
            {active.favorites.length > 0 && (
              <button className="btn-secondary w-full !py-1.5 text-xs mb-3" onClick={() => onDownloadList(active.id)}>
                <DownloadIcon className="inline-block h-4 w-4 align-[-0.125em]" /> {t("downloadList", { n: active.favorites.length })}
              </button>
            )}
            {active.selectionLimit && (
              <p className="text-xs text-neutral-500 mb-2">
                {t("selectionsUsed", { n: active.favorites.length, limit: active.selectionLimit })}
              </p>
            )}
            {active.favorites.length === 0 ? (
              <p className="text-sm text-neutral-400">{t("noFavorites")}</p>
            ) : (
              <div className="space-y-3">
                {sortedFavorites.map((f) => {
                  const p = photoById.get(f.photoId);
                  if (!p) return null;
                  return (
                    <div key={f.photoId} className="flex gap-3 items-start">
                      {displaySrc(p) ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={displaySrc(p, 640)} alt="" className="h-16 w-16 object-cover rounded" />
                      ) : (
                        <div className="h-16 w-16 rounded bg-neutral-100 flex items-center justify-center text-[9px] tracking-widest text-neutral-500">
                          {p.mediaType}
                        </div>
                      )}
                      <div className="flex-1 min-w-0">
                        <p className="text-xs font-medium truncate">{p.filename}</p>
                        {active.submittedAt ? (
                          f.note ? <p className="text-xs text-neutral-500">“{f.note}”</p> : null
                        ) : (
                          <NoteEditor note={f.note} onSave={(note) => onSaveNote(active.id, f.photoId, note)} lang={lang} />
                        )}
                      </div>
                      {!active.submittedAt && (
                        <button className="text-xs text-red-500 hover:underline shrink-0" onClick={() => onToggle(f.photoId)}>
                          {t("remove")}
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </>
        ) : (
          <p className="text-sm text-neutral-400">{t("createToStart")}</p>
        )}
      </aside>
    </div>
  );
}

function NoteEditor({ note, onSave, lang }: { note: string; onSave: (note: string) => void; lang: string }) {
  const { t } = galleryT(lang);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(note);
  if (!editing) {
    return (
      <button className="text-xs text-neutral-500 underline text-left" onClick={() => setEditing(true)}>
        {note ? `“${note}”` : t("addNoteShort")}
      </button>
    );
  }
  return (
    <div className="flex gap-1 mt-1">
      <input className="input !py-1 text-xs" value={draft} onChange={(e) => setDraft(e.target.value)} autoFocus />
      <button
        className="btn-primary !py-1 !px-2 text-xs"
        onClick={() => {
          onSave(draft);
          setEditing(false);
        }}
      >
        {t("save")}
      </button>
    </div>
  );
}

// Fix batch 2026-11-20 (client complaint 5): device aware, step by step
// save instructions in the download dialog. iPhone (Safari) and Android
// (Chrome) get their own steps; the other device's steps stay one tap away,
// and desktop visitors can open them too when sending the link to a phone.
function MobileSaveSteps({ device, all, stage, lang }: { device: Device; all: boolean; stage: "before" | "ready" | "ready-share"; lang: string }) {
  const { t, steps } = galleryT(lang);
  const [shown, setShown] = useState<Device>(device);
  useEffect(() => setShown(device), [device]);
  const os: "ios" | "android" = shown === "android" ? "android" : "ios";
  const key = (`${os}_${all ? "all" : stage === "ready-share" ? "share" : stage === "ready" ? "ready" : "before"}`) as
    | "ios_all" | "ios_share" | "ios_ready" | "ios_before" | "android_all" | "android_share" | "android_ready" | "android_before";
  const deviceName = os === "android" ? t("deviceAndroid") : t("deviceIos");
  const body = (
    <div className="text-xs text-neutral-600 bg-neutral-50 rounded p-3 space-y-2" data-testid="mobile-save-steps" data-device={os}>
      <p className="font-medium text-neutral-800">{all ? t("saveTitleAll", { device: deviceName }) : t("saveTitleOne", { device: deviceName })}</p>
      <ol className="list-decimal pl-4 space-y-1">
        {steps(key).map((st, i) => (
          <li key={i}>{st}</li>
        ))}
      </ol>
      <button type="button" className="underline text-neutral-500" onClick={() => setShown(os === "android" ? "ios" : "android")}>
        {os === "android" ? t("switchToIos") : t("switchToAndroid")}
      </button>
    </div>
  );
  if (device === "desktop") {
    return (
      <details className="text-xs text-neutral-500">
        <summary className="cursor-pointer">{t("phoneStepsSummary")}</summary>
        <div className="mt-2">{body}</div>
      </details>
    );
  }
  return body;
}
