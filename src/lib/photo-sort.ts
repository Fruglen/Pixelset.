// Gallery build 2026-12-11 (G85): sort orders for the photos of a set.

export const SORT_MODES = [
  { id: "name", label: "File name (A to Z)" },
  { id: "nameDesc", label: "File name (Z to A)" },
  { id: "captured", label: "Date taken (oldest first)" },
  { id: "capturedDesc", label: "Date taken (newest first)" },
  { id: "uploaded", label: "Upload date (oldest first)" },
  { id: "uploadedDesc", label: "Upload date (newest first)" },
  { id: "random", label: "Shuffle" },
] as const;
export type SortMode = (typeof SORT_MODES)[number]["id"];

type Row = { id: string; filename: string; capturedAt: Date | null; createdAt: Date; order: number };

const natural = new Intl.Collator("en", { numeric: true, sensitivity: "base" });

export function sortPhotoIds(rows: Row[], by: SortMode, rand: () => number = Math.random): string[] {
  const list = [...rows];
  const name = (a: Row, b: Row) => natural.compare(a.filename, b.filename) || a.order - b.order;
  // Photos without a capture time keep their place after the dated ones.
  const taken = (a: Row, b: Row) => {
    if (a.capturedAt && b.capturedAt) return a.capturedAt.getTime() - b.capturedAt.getTime() || name(a, b);
    if (a.capturedAt) return -1;
    if (b.capturedAt) return 1;
    return name(a, b);
  };
  const uploaded = (a: Row, b: Row) => a.createdAt.getTime() - b.createdAt.getTime() || a.order - b.order;
  if (by === "name") list.sort(name);
  else if (by === "nameDesc") list.sort((a, b) => name(b, a));
  else if (by === "captured") list.sort(taken);
  else if (by === "capturedDesc")
    list.sort((a, b) => {
      if (a.capturedAt && b.capturedAt) return b.capturedAt.getTime() - a.capturedAt.getTime() || name(a, b);
      return taken(a, b);
    });
  else if (by === "uploaded") list.sort(uploaded);
  else if (by === "uploadedDesc") list.sort((a, b) => uploaded(b, a));
  else if (by === "random") {
    for (let i = list.length - 1; i > 0; i--) {
      const j = Math.floor(rand() * (i + 1));
      [list[i], list[j]] = [list[j], list[i]];
    }
  }
  return list.map((r) => r.id);
}
