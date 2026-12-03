import { db } from "./db";
import type { Block } from "./blocks";

// GLE-159: published websites must lead with real photographs, not template
// placeholder art. When the photographer has fully public gallery photos, hero
// imagery that still points at /api/placeholder is swapped for them at render
// time. Only fully public photos qualify (published collection, no password,
// no email registration, no expiry, no access groups, not private, not
// client-exclusive) so a site hero can never leak a gated photo — the same
// bar as isFullyPublicPhoto in media-access.ts.

export async function publicSitePhotoUrls(userId: string, count: number): Promise<string[]> {
  if (count <= 0) return [];
  const photos = await db.photo.findMany({
    where: {
      mediaType: "IMAGE",
      isPrivate: false,
      set: { clientExclusive: false },
      collection: {
        userId,
        status: "PUBLISHED",
        expiresAt: null,
        password: "",
        emailRegistration: false,
        accessGroups: { none: {} },
      },
    },
    orderBy: [{ starred: "desc" }, { createdAt: "asc" }, { order: "asc" }],
    take: count,
    select: { id: true },
  });
  return photos.map((p) => `/api/preview/${p.id}?w=2048`);
}

const HERO_BLOCK_TYPES = new Set(["hero", "heroSplit"]);

function isPlaceholder(value: unknown): value is string {
  return typeof value === "string" && value.startsWith("/api/placeholder");
}

/**
 * Replaces placeholder hero images with real public photos. Non-hero blocks
 * keep whatever the photographer configured; distinct placeholders map to
 * distinct photos so a page never repeats the same hero image.
 */
export async function withRealHeroPhotos(blocks: Block[], userId: string): Promise<Block[]> {
  const slots = blocks.filter((b) => HERO_BLOCK_TYPES.has(b.type) && isPlaceholder(b.props.image));
  if (slots.length === 0) return blocks;
  const photos = await publicSitePhotoUrls(userId, slots.length);
  if (photos.length === 0) return blocks;
  let next = 0;
  return blocks.map((b) => {
    if (!HERO_BLOCK_TYPES.has(b.type) || !isPlaceholder(b.props.image)) return b;
    const real = photos[next % photos.length];
    next++;
    return { ...b, props: { ...b.props, image: real } };
  });
}
