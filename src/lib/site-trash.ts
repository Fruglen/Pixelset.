import { db } from "./db";
import { parseBlocks, type Block } from "./blocks";
import { parsePageOptions } from "./site-options";
import { slugify } from "./utils";

// Website batch 2 (W65): the website trash bin. Deleted pages keep their row
// with SitePage.deletedAt set (their slug is parked so the address is free
// again); deleted blocks are copied into SiteTrashItem when a page is saved
// without them. Items older than TRASH_DAYS are removed for good.

export const TRASH_DAYS = 30;

export function trashedSlugFor(pageId: string): string {
  return `trash-${pageId}`.slice(0, 80);
}

export async function trashPage(websiteId: string, pageId: string) {
  const page = await db.sitePage.findFirst({ where: { id: pageId, websiteId, deletedAt: null } });
  if (!page) return null;
  const opts = { ...parsePageOptions(page.options), trashedSlug: page.slug };
  // Sub-pages of a trashed page move up to the top level so they stay reachable.
  await db.sitePage.updateMany({ where: { websiteId, parentId: page.id, deletedAt: null }, data: { parentId: "" } });
  return db.sitePage.update({
    where: { id: page.id },
    data: { deletedAt: new Date(), slug: trashedSlugFor(page.id), options: JSON.stringify(opts), visible: page.visible },
  });
}

export async function restorePage(websiteId: string, pageId: string) {
  const page = await db.sitePage.findFirst({ where: { id: pageId, websiteId, deletedAt: { not: null } } });
  if (!page) return { error: "That page is not in the trash" };
  const opts = parsePageOptions(page.options);
  const base = (page.type === "HOME" ? "" : slugify(opts.trashedSlug || page.title)) || "page";
  if (page.type === "HOME") {
    const home = await db.sitePage.findFirst({ where: { websiteId, deletedAt: null, type: "HOME" } });
    if (home) return { error: "Your site already has a home page. Delete or rename it first, or copy blocks across instead." };
  }
  let slug = base;
  let n = 1;
  while (await db.sitePage.findFirst({ where: { websiteId, slug, NOT: { id: page.id } } })) slug = `${base}-${++n}`;
  const max = await db.sitePage.aggregate({ where: { websiteId, deletedAt: null }, _max: { order: true } });
  const { trashedSlug: _t, ...rest } = opts;
  void _t;
  const restored = await db.sitePage.update({
    where: { id: page.id },
    data: { deletedAt: null, slug, order: (max._max.order ?? 0) + 1, options: JSON.stringify(rest) },
  });
  return { page: restored };
}

/** Blocks that were on the page before a save and are gone after it. */
export function removedBlocks(before: Block[], after: Block[]): { block: Block; index: number }[] {
  const keep = new Set(after.map((b) => b.id));
  return before.map((block, index) => ({ block, index })).filter((x) => !keep.has(x.block.id));
}

export async function trashBlocks(websiteId: string, page: { id: string; title: string }, removed: { block: Block; index: number }[]) {
  for (const r of removed.slice(0, 50)) {
    await db.siteTrashItem.create({
      data: { websiteId, kind: "BLOCK", pageId: page.id, pageTitle: page.title, data: JSON.stringify({ block: r.block, index: r.index }) },
    });
  }
}

export function readTrashBlock(data: string): { block: Block; index: number } | null {
  try {
    const v = JSON.parse(data);
    const blocks = parseBlocks(JSON.stringify([v.block]));
    if (!blocks.length) return null;
    return { block: blocks[0], index: Number.isFinite(v.index) ? Number(v.index) : 0 };
  } catch {
    return null;
  }
}

export async function restoreBlock(websiteId: string, itemId: string) {
  const item = await db.siteTrashItem.findFirst({ where: { id: itemId, websiteId } });
  if (!item) return { error: "That block is not in the trash" };
  const parsed = readTrashBlock(item.data);
  if (!parsed) return { error: "That block could not be read" };
  const page = await db.sitePage.findFirst({ where: { id: item.pageId, websiteId } });
  if (!page) return { error: "The page this block came from no longer exists" };
  if (page.deletedAt) return { error: `Restore the "${page.title}" page from the trash first` };
  const blocks = parseBlocks(page.blocks);
  const block = blocks.some((b) => b.id === parsed.block.id) ? { ...parsed.block, id: `${parsed.block.id}r${Date.now().toString(36)}` } : parsed.block;
  blocks.splice(Math.max(0, Math.min(parsed.index, blocks.length)), 0, block);
  await db.$transaction([
    db.sitePage.update({ where: { id: page.id }, data: { blocks: JSON.stringify(blocks) } }),
    db.siteTrashItem.delete({ where: { id: item.id } }),
  ]);
  return { pageId: page.id, pageTitle: page.title };
}

export async function purgeOldTrash(websiteId: string) {
  const cutoff = new Date(Date.now() - TRASH_DAYS * 86400_000);
  await db.siteTrashItem.deleteMany({ where: { websiteId, createdAt: { lt: cutoff } } });
  await db.sitePage.deleteMany({ where: { websiteId, deletedAt: { lt: cutoff } } });
}

export async function listTrash(websiteId: string) {
  await purgeOldTrash(websiteId);
  const pages = await db.sitePage.findMany({ where: { websiteId, deletedAt: { not: null } }, orderBy: { deletedAt: "desc" } });
  const items = await db.siteTrashItem.findMany({ where: { websiteId }, orderBy: { createdAt: "desc" }, take: 200 });
  return {
    pages: pages.map((p) => ({
      id: p.id,
      title: p.title,
      type: p.type,
      slug: parsePageOptions(p.options).trashedSlug ?? "",
      blockCount: parseBlocks(p.blocks).length,
      deletedAt: (p.deletedAt as Date).toISOString(),
    })),
    blocks: items.map((i) => {
      const parsed = readTrashBlock(i.data);
      return {
        id: i.id,
        pageId: i.pageId,
        pageTitle: i.pageTitle,
        type: parsed?.block.type ?? "unknown",
        deletedAt: i.createdAt.toISOString(),
      };
    }),
  };
}
