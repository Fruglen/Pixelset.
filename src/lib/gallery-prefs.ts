// Run 3 wave C (C2): Client Gallery > Settings > Preferences defaults that are
// not per-collection fields. They live in the account default preset's settings
// JSON next to the Collection Defaults Wave A already stores there:
//   defaultStatus   DRAFT | PUBLISHED — status a new collection starts in
//   collectionSort  initial sort of the Collections list
//   photoSort       initial sort of the Library

export const COLLECTION_SORTS = [
  { id: "modified", label: "Recently Modified" },
  { id: "created-new", label: "Date Created: New → Old" },
  { id: "created-old", label: "Date Created: Old → New" },
  { id: "event-new", label: "Event Date: New → Old" },
  { id: "event-old", label: "Event Date: Old → New" },
  { id: "name", label: "Name: A → Z" },
] as const;
export type CollectionSort = (typeof COLLECTION_SORTS)[number]["id"];

export const PHOTO_SORTS = [
  { id: "modified", label: "Recently Modified" },
  { id: "uploaded-new", label: "Upload Date: New → Old" },
  { id: "uploaded-old", label: "Upload Date: Old → New" },
  { id: "name", label: "Name: A → Z" },
] as const;
export type PhotoSort = (typeof PHOTO_SORTS)[number]["id"];

export const DEFAULT_STATUSES = [
  { id: "DRAFT", label: "Draft" },
  { id: "PUBLISHED", label: "Published" },
] as const;
export type DefaultStatus = (typeof DEFAULT_STATUSES)[number]["id"];

export type GalleryDefaults = { defaultStatus: DefaultStatus; collectionSort: CollectionSort; photoSort: PhotoSort };

function pick<T extends string>(value: unknown, options: readonly { id: T }[], fallback: T): T {
  return typeof value === "string" && options.some((o) => o.id === value) ? (value as T) : fallback;
}

/** Reads the gallery defaults from a preset settings object or JSON string. */
export function readGalleryDefaults(raw: unknown): GalleryDefaults {
  let src: Record<string, unknown> = {};
  if (typeof raw === "string") {
    try {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === "object") src = parsed as Record<string, unknown>;
    } catch {}
  } else if (raw && typeof raw === "object") src = raw as Record<string, unknown>;
  return {
    defaultStatus: pick(src.defaultStatus, DEFAULT_STATUSES, "DRAFT"),
    collectionSort: pick(src.collectionSort, COLLECTION_SORTS, "modified"),
    photoSort: pick(src.photoSort, PHOTO_SORTS, "modified"),
  };
}

/** Sanitizes a client-supplied partial update; unknown keys/values are dropped. */
export function sanitizeGalleryDefaults(body: unknown): Partial<GalleryDefaults> {
  const b = body && typeof body === "object" ? (body as Record<string, unknown>) : {};
  const out: Partial<GalleryDefaults> = {};
  if (DEFAULT_STATUSES.some((o) => o.id === b.defaultStatus)) out.defaultStatus = b.defaultStatus as DefaultStatus;
  if (COLLECTION_SORTS.some((o) => o.id === b.collectionSort)) out.collectionSort = b.collectionSort as CollectionSort;
  if (PHOTO_SORTS.some((o) => o.id === b.photoSort)) out.photoSort = b.photoSort as PhotoSort;
  return out;
}
