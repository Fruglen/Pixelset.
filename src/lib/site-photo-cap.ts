import { collectImages, parseBlocks, parseFreeElements, type Block } from "./blocks";

// Website batch 2 (W01): the Free website plan's 100 photo cap counts every
// distinct photo placed on the site's pages (block images, gallery images,
// list item images and Flex canvas images). Template placeholder art does
// not count. Uploads to the media library are capped separately in
// /api/website/media.

export function isPlaceholder(url: string): boolean {
  return url.startsWith("/api/placeholder");
}

export function photoUrlsInBlocks(blocks: Block[]): Set<string> {
  const out = new Set<string>();
  for (const img of collectImages(blocks)) if (img.url && !isPlaceholder(img.url)) out.add(img.url);
  for (const b of blocks) {
    if (b.type !== "freeform") continue;
    for (const el of parseFreeElements(b.props.elements)) {
      if (el.kind === "image" && el.url && !isPlaceholder(el.url)) out.add(el.url);
    }
  }
  return out;
}

export function sitePhotoCount(pages: { id: string; blocks: string }[], override?: { pageId: string; blocks: Block[] }): number {
  const all = new Set<string>();
  for (const p of pages) {
    const blocks = override && override.pageId === p.id ? override.blocks : parseBlocks(p.blocks);
    photoUrlsInBlocks(blocks).forEach((u) => all.add(u));
  }
  return all.size;
}

/** Saving is refused only when the save adds photos beyond the cap, so a
 *  site already over the cap (after a downgrade) can still edit and remove. */
export function photoCapExceeded(before: number, after: number, limit: number): boolean {
  return Number.isFinite(limit) && after > limit && after > before;
}
