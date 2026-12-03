import { db } from "@/lib/db";
import { readGalleryDefaults, type GalleryDefaults } from "@/lib/gallery-prefs";

/** The account default preset's gallery defaults (server only). */
export async function loadGalleryDefaults(user: { id: string; galleryDefaultPresetId: string }): Promise<GalleryDefaults> {
  if (!user.galleryDefaultPresetId) return readGalleryDefaults({});
  const p = await db.preset.findFirst({ where: { id: user.galleryDefaultPresetId, userId: user.id }, select: { settings: true } });
  return readGalleryDefaults(p?.settings);
}
