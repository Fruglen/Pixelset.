import { db } from "./db";
import { draftSnapshot, loadSnapshotIntoDraft, parseSnapshot, publishSite } from "./site-publish";

// Website batch 2 (W15): named draft versions. The editable draft is what
// the editor changes; a named version is a saved copy of it. Switching saves
// the current work into the version you were on (or a new "Autosaved"
// version) before loading the other one, so nothing is lost. Publishing a
// version switches to it and publishes it.

export const MAX_DRAFTS = 12;

export function cleanDraftName(raw: unknown): string {
  return String(raw ?? "").replace(/\s+/g, " ").trim().slice(0, 60);
}

export async function listDrafts(websiteId: string) {
  const [website, drafts] = await Promise.all([
    db.website.findUniqueOrThrow({ where: { id: websiteId }, select: { activeDraftId: true } }),
    db.siteDraft.findMany({ where: { websiteId }, orderBy: { updatedAt: "desc" }, select: { id: true, name: true, createdAt: true, updatedAt: true, snapshot: true } }),
  ]);
  return {
    activeId: drafts.some((d) => d.id === website.activeDraftId) ? website.activeDraftId : "",
    drafts: drafts.map((d) => {
      const snap = parseSnapshot(d.snapshot);
      return { id: d.id, name: d.name, createdAt: d.createdAt, updatedAt: d.updatedAt, pages: snap?.pages.length ?? 0 };
    }),
  };
}

export class DraftError extends Error {}

export async function saveDraftAs(websiteId: string, name: string) {
  const clean = cleanDraftName(name);
  if (!clean) throw new DraftError("Give the version a name");
  const count = await db.siteDraft.count({ where: { websiteId } });
  if (count >= MAX_DRAFTS) throw new DraftError(`You can keep up to ${MAX_DRAFTS} versions. Delete one first.`);
  const snap = await draftSnapshot(websiteId);
  const d = await db.siteDraft.create({ data: { websiteId, name: clean, snapshot: JSON.stringify(snap) } });
  await db.website.update({ where: { id: websiteId }, data: { activeDraftId: d.id } });
  return d;
}

/** Save the current editable draft into the version it came from. */
export async function saveIntoActive(websiteId: string): Promise<string> {
  const w = await db.website.findUniqueOrThrow({ where: { id: websiteId }, select: { activeDraftId: true } });
  const active = w.activeDraftId ? await db.siteDraft.findFirst({ where: { id: w.activeDraftId, websiteId } }) : null;
  const snap = JSON.stringify(await draftSnapshot(websiteId));
  if (active) {
    await db.siteDraft.update({ where: { id: active.id }, data: { snapshot: snap } });
    return active.id;
  }
  const stamp = new Date().toISOString().slice(0, 16).replace("T", " ");
  const d = await db.siteDraft.create({ data: { websiteId, name: `Autosaved ${stamp}`, snapshot: snap } });
  return d.id;
}

export async function switchToDraft(websiteId: string, draftId: string) {
  const target = await db.siteDraft.findFirst({ where: { id: draftId, websiteId } });
  if (!target) throw new DraftError("That version no longer exists");
  const snap = parseSnapshot(target.snapshot);
  if (!snap) throw new DraftError("That version could not be read");
  const w = await db.website.findUniqueOrThrow({ where: { id: websiteId }, select: { activeDraftId: true } });
  if (w.activeDraftId !== draftId) await saveIntoActive(websiteId);
  await loadSnapshotIntoDraft(websiteId, snap);
  await db.website.update({ where: { id: websiteId }, data: { activeDraftId: draftId } });
  return target;
}

export async function publishDraft(websiteId: string, draftId: string) {
  await switchToDraft(websiteId, draftId);
  return publishSite(websiteId);
}

export async function renameDraft(websiteId: string, draftId: string, name: string) {
  const clean = cleanDraftName(name);
  if (!clean) throw new DraftError("Give the version a name");
  const r = await db.siteDraft.updateMany({ where: { id: draftId, websiteId }, data: { name: clean } });
  if (!r.count) throw new DraftError("That version no longer exists");
}

export async function deleteDraft(websiteId: string, draftId: string) {
  await db.siteDraft.deleteMany({ where: { id: draftId, websiteId } });
  await db.website.updateMany({ where: { id: websiteId, activeDraftId: draftId }, data: { activeDraftId: "" } });
}
