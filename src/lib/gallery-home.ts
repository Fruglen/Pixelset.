import { db } from "./db";
import { isExpired, formatDate } from "./utils";
import { photoWatermarked } from "./watermark";
import { getStudioProfile } from "./studio";
import type { HomeCollection, HomeViewData } from "@/components/gallery-home-view";

// GLE-214: data for the gallery homepage, shared by the public /gh page and
// the Homepage editor preview.

type CollectionRow = {
  id: string;
  slug: string;
  name: string;
  eventDate: Date | null;
  coverImageUrl: string;
  watermark: boolean;
  photos: { id: string; url: string; watermarkMode: string }[];
};

export function homeCollection(c: CollectionRow): HomeCollection {
  const first = c.photos[0];
  // Watermarked galleries only ever expose the composited preview, never the clean file.
  const cover = c.coverImageUrl || (first ? (photoWatermarked(c.watermark, first.watermarkMode) ? `/api/wm/${first.id}?w=1024` : first.url) : "");
  return { id: c.id, slug: c.slug, name: c.name, dateLabel: c.eventDate ? formatDate(c.eventDate) : "", cover };
}

export const HOME_COLLECTION_SELECT = {
  id: true,
  slug: true,
  name: true,
  eventDate: true,
  coverImageUrl: true,
  watermark: true,
  status: true,
  expiresAt: true,
  showOnHomepage: true,
  photos: {
    take: 1,
    orderBy: { order: "asc" as const },
    where: { deletedAt: null, mediaType: { not: "VIDEO" } },
    select: { id: true, url: true, watermarkMode: true },
  },
};

export async function homeViewData(user: { id: string; name: string; businessName: string; galleryHomeTitle: string; brandLogoUrl: string }): Promise<HomeViewData> {
  const [collections, profile] = await Promise.all([
    db.collection.findMany({
      where: { userId: user.id, showOnHomepage: true, status: "PUBLISHED", deletedAt: null },
      orderBy: [{ eventDate: "desc" }, { createdAt: "desc" }],
      select: HOME_COLLECTION_SELECT,
    }),
    getStudioProfile(user.id),
  ]);
  return {
    businessName: user.businessName || user.name,
    title: user.galleryHomeTitle,
    logoUrl: user.brandLogoUrl,
    collections: collections.filter((c) => !isExpired(c.expiresAt)).map(homeCollection),
    // G10: the homepage About has its own field; fall back to the booking
    // page welcome text while it is still empty.
    about: profile.homepageAbout || profile.welcomeText,
    contact: { email: profile.businessEmail, phone: profile.businessPhone, address: profile.businessAddress },
    year: new Date().getFullYear(),
  };
}
