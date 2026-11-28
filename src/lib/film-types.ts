// GLE-143: film-type labels a photographer can put on a video.
// "" means no label. Display labels below are the English (dashboard) names;
// the public gallery translates them through gallery-i18n (FILM_TYPE_KEYS).

export const FILM_TYPES = ["TRAILER", "WEDDING_FILM", "CEREMONY", "HIGHLIGHTS", "VERTICAL_TRAILER"] as const;
export type FilmType = (typeof FILM_TYPES)[number];

export const FILM_TYPE_LABELS: Record<FilmType, string> = {
  TRAILER: "Trailer",
  WEDDING_FILM: "Wedding Film",
  CEREMONY: "Ceremony",
  HIGHLIGHTS: "Highlights",
  VERTICAL_TRAILER: "Vertical Trailer",
};

/** Gallery i18n key for each film type. */
export const FILM_TYPE_KEYS = {
  TRAILER: "filmTrailer",
  WEDDING_FILM: "filmWeddingFilm",
  CEREMONY: "filmCeremony",
  HIGHLIGHTS: "filmHighlights",
  VERTICAL_TRAILER: "filmVerticalTrailer",
} as const satisfies Record<FilmType, string>;

/** True for "" (no label) or one of FILM_TYPES. */
export function isFilmTypeValue(v: unknown): v is FilmType | "" {
  return v === "" || (typeof v === "string" && (FILM_TYPES as readonly string[]).includes(v));
}

export function isFilmType(v: unknown): v is FilmType {
  return typeof v === "string" && (FILM_TYPES as readonly string[]).includes(v);
}

/** English display label, "" when unset or unknown. */
export function filmTypeLabel(v: string | null | undefined): string {
  return isFilmType(v) ? FILM_TYPE_LABELS[v] : "";
}
