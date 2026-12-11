import { absoluteUrl } from "./mailer";

// S15: a print-ready order sheet for an approved album design. Any album lab
// can work from it: the cover choices, then every spread with a link to each
// full-size photo in order. The studio downloads it or emails it to its lab.

type Cover = { material?: string; color?: string; debossText?: string; photoUrl?: string; size?: string; paper?: string; corners?: string };
type Spread = { layout?: string; slots?: { photoUrl?: string; caption?: string }[] };

function parse<T>(raw: string, fallback: T): T {
  try {
    const v = JSON.parse(raw);
    return v ?? fallback;
  } catch {
    return fallback;
  }
}

export function albumOrderSheet(design: { id: string; title: string; clientName: string; coverJson: string; pagesJson: string }, studioName: string): string {
  const cover = parse<Cover>(design.coverJson, {});
  const pages = parse<Spread[]>(design.pagesJson, []);
  const spreads = Array.isArray(pages) ? pages : [];
  const lines = [
    `Album order ${design.id.slice(-8).toUpperCase()} from ${studioName}`,
    `Title: ${design.title || "Untitled album"}${design.clientName ? ` (for ${design.clientName})` : ""}`,
    "",
    "Book:",
    `Size: ${cover.size || "as agreed with the studio"}`,
    `Paper: ${cover.paper || "Lustre"}`,
    `Corners: ${cover.corners || "Square"}`,
    `Cover: ${cover.material || "Linen"} in ${cover.color || "Ivory"}`,
    ...(cover.debossText ? [`Deboss text: ${cover.debossText}`] : []),
    ...(cover.photoUrl ? [`Cover photo: ${absoluteUrl(cover.photoUrl)}`] : []),
    `Spreads: ${spreads.length}`,
    "",
    "Spreads (left to right, top to bottom):",
  ];
  spreads.forEach((s, n) => {
    const slots = (s.slots ?? []).filter((x) => x?.photoUrl);
    lines.push(`${n + 1}. Layout: ${s.layout || "FULL"}, ${slots.length} photo${slots.length === 1 ? "" : "s"}`);
    slots.forEach((slot, i) => lines.push(`   ${i + 1}) ${absoluteUrl(slot.photoUrl!)}${slot.caption ? `  Caption: ${slot.caption}` : ""}`));
  });
  return lines.join("\n");
}
