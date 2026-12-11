// Design vocabulary for client galleries (the Design tab:
// Cover / Typography / Color / Grid).

export const COVER_STYLES = [
  // GLE-223: the 13 cover styles, with
  // Pixora's own names. Ids are stable storage keys.
  { id: "banner", name: "Spotlight", desc: "Centered title over a full-height cover photo" },
  { id: "heading", name: "Headline", desc: "Title block on top, photo below" },
  { id: "album", name: "Side Panel", desc: "Title panel on the left, photo on the right" },
  { id: "novel", name: "Overlay", desc: "Centered title over the photo" },
  { id: "vintage", name: "Postcard", desc: "Framed photo card on the palette, title and date below" },
  { id: "frame", name: "Matted", desc: "Inset border around the cover" },
  { id: "stripe", name: "Split", desc: "Split panel, title beside the photo" },
  { id: "divider", name: "Ruled", desc: "Centered title with rule lines" },
  { id: "journal", name: "Caption", desc: "Photo on top, title block below" },
  { id: "studio", name: "Print", desc: "Photo card stamped on the palette, centered title above" },
  { id: "marco", name: "Keyline", desc: "Full-bleed with a thin inner outline, title bottom center" },
  { id: "classic", name: "Corner", desc: "Full-bleed cover, title bottom left" },
  { id: "none", name: "No cover", desc: "No cover, straight to the grid" },
] as const;

export const FONT_PAIRINGS = [
  {
    // The default pairing is Pixora's own Contact Sheet face (self-hosted).
    id: "modern",
    name: "Clean Sans",
    display: "'Inter Tight', 'Helvetica Neue', Helvetica, Arial, sans-serif",
    body: "'Inter Tight', 'Helvetica Neue', Helvetica, Arial, sans-serif",
  },
  {
    id: "editorial",
    name: "Book Serif",
    display: "'EB Garamond', Georgia, serif",
    body: "'Nunito Sans', 'Segoe UI', system-ui, sans-serif",
  },
  {
    id: "airy",
    name: "Light Sans",
    display: "'Nunito Sans', 'Segoe UI', system-ui, sans-serif",
    body: "'Nunito Sans', 'Segoe UI', system-ui, sans-serif",
  },
  {
    id: "elegant",
    name: "High Contrast",
    display: "'Bodoni Moda', 'EB Garamond', serif",
    body: "'Nunito Sans', 'Segoe UI', system-ui, sans-serif",
  },
  {
    id: "classicserif",
    name: "All Serif",
    display: "'EB Garamond', Georgia, serif",
    body: "'EB Garamond', Georgia, serif",
  },
  {
    id: "mono",
    name: "Typewriter",
    display: "'Courier New', Courier, monospace",
    body: "'Nunito Sans', 'Segoe UI', system-ui, sans-serif",
  },
] as const;

export const PALETTES = [
  { id: "paper", name: "Bright", bg: "#ffffff", text: "#111111", accent: "#111111", muted: "#f4f4f4" },
  { id: "ivory", name: "Champagne", bg: "#faf7f0", text: "#2b2620", accent: "#a08c5b", muted: "#f1ece1" },
  { id: "blush", name: "Petal", bg: "#fbf4f2", text: "#3a2e2c", accent: "#c08478", muted: "#f4e7e3" },
  { id: "dusk", name: "Sunbaked", bg: "#faf3ee", text: "#3a2a22", accent: "#c96f4a", muted: "#f1e2d8" },
  { id: "sand", name: "Dune", bg: "#f6f1e8", text: "#3d3528", accent: "#b5906b", muted: "#ede5d6" },
  { id: "sage", name: "Grove", bg: "#f3f5f1", text: "#2c332c", accent: "#71806a", muted: "#e6ebe3" },
  { id: "slate", name: "Stone", bg: "#eef0f2", text: "#272b30", accent: "#5a6672", muted: "#e2e5e9" },
  { id: "ocean", name: "Mist", bg: "#f2f5f7", text: "#243038", accent: "#4e7187", muted: "#e4ebef" },
  { id: "noir", name: "Night", bg: "#121212", text: "#f2f2f2", accent: "#c9a96a", muted: "#1f1f1f" },
] as const;

export const GRID_STYLES = [
  { id: "vertical", name: "Vertical", desc: "Column flow, flatters portrait photos" },
  { id: "horizontal", name: "Horizontal", desc: "Row flow, flatters landscape photos" },
] as const;

export const THUMB_SIZES = [
  { id: "regular", name: "Regular" },
  { id: "large", name: "Large" },
] as const;

export const GRID_SPACINGS = [
  { id: "regular", name: "Regular" },
  { id: "large", name: "Large" },
] as const;

// Download fix 2026-12-10: four distinct tiers (Original / High / Medium /
// Web) instead of three labels where two could serve the same file.
export const DOWNLOAD_SIZES = [
  { id: "original", label: "Original", px: null as number | null },
  { id: "high3600", label: "High Resolution (3600px)", px: 3600 },
  { id: "web2048", label: "Medium (2048px)", px: 2048 },
  { id: "web1024", label: "Web (1024px)", px: 1024 },
  { id: "web640", label: "Small (640px)", px: 640 },
] as const;

// Download fix 2026-12-10: output formats for resized image downloads (the
// sharp pipeline re-encodes resized sizes anyway; Original always keeps the
// untouched camera file).
export const DOWNLOAD_FORMATS = [
  { id: "jpg", label: "JPEG" },
  { id: "png", label: "PNG" },
  { id: "webp", label: "WebP" },
] as const;

export const COLLECTION_STATUSES = [
  { id: "DRAFT", name: "Draft", desc: "Only you can see this collection" },
  { id: "PRERELEASE", name: "Pre-release", desc: "Clients can register their email to be notified" },
  { id: "PUBLISHED", name: "Published", desc: "Live, anyone with the link (and password) can view" },
] as const;

export function paletteById(id: string) {
  return PALETTES.find((p) => p.id === id) ?? PALETTES[0];
}
export function fontById(id: string) {
  return FONT_PAIRINGS.find((f) => f.id === id) ?? FONT_PAIRINGS[0];
}

// Settings fields copied into / applied from a Collection Preset.
export const PRESET_FIELDS = [
  "coverStyle",
  "fontPairing",
  "palette",
  "gridStyle",
  "thumbSize",
  "gridSpacing",
  "emailRegistration",
  "watermark",
  "downloadEnabled",
  "pinEnabled",
  "pinUseLimit",
  "freeDownloadCap",
  "downloadSizes",
  "allowSingle",
  "allowZip",
  "videoDownloadEnabled",
  "expiryReminder",
  // GLE-211: Preferences > Collection Defaults
  "favoritesEnabled",
  "storeEnabled",
  "priceSheetId",
] as const;
