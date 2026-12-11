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
  tags?: string;
  photos: { id: string; url: string; watermarkMode: string }[];
};

export function homeCollection(c: CollectionRow): HomeCollection {
  const first = c.photos[0];
  // Watermarked galleries only ever expose the composited preview, never the clean file.
  const cover = c.coverImageUrl || (first ? (photoWatermarked(c.watermark, first.watermarkMode) ? `/api/wm/${first.id}?w=1024` : first.url) : "");
  return { id: c.id, slug: c.slug, name: c.name, dateLabel: c.eventDate ? formatDate(c.eventDate) : "", cover, tags: (c.tags || "").split(",").filter(Boolean) };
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
  tags: true,
  createdAt: true,
  folderId: true,
  photos: {
    take: 1,
    orderBy: { order: "asc" as const },
    where: { deletedAt: null, mediaType: { not: "VIDEO" } },
    select: { id: true, url: true, watermarkMode: true },
  },
};

export const HOME_SHOW_ALL = "about,email,phone,address,tags,folders";
/** The details to show. An account that never chose (the column default) shows everything. */
export function homeShowList(stored: string | undefined | null): string[] {
  if (stored === undefined || stored === null || stored === "about,email,phone,website,social") return HOME_SHOW_ALL.split(",");
  return stored.split(",").filter(Boolean);
}

export const HOME_SORTS = [
  { id: "newest", label: "Newest first" },
  { id: "oldest", label: "Oldest first" },
  { id: "event", label: "Event date" },
  { id: "name", label: "Name (A to Z)" },
] as const;

type Sortable = { name: string; eventDate: Date | null; createdAt: Date };
/** G99: the order collections appear in on the homepage. */
export function sortHome<T extends Sortable>(rows: T[], sort: string): T[] {
  const list = [...rows];
  const t = (d: Date | null) => (d ? d.getTime() : 0);
  if (sort === "name") list.sort((a, b) => a.name.localeCompare(b.name, "en", { numeric: true, sensitivity: "base" }));
  else if (sort === "oldest") list.sort((a, b) => t(a.createdAt) - t(b.createdAt));
  else if (sort === "event") list.sort((a, b) => t(b.eventDate) - t(a.eventDate) || t(b.createdAt) - t(a.createdAt));
  else list.sort((a, b) => t(b.createdAt) - t(a.createdAt));
  return list;
}

export async function homeViewData(
  user: { id: string; name: string; businessName: string; galleryHomeTitle: string; brandLogoUrl: string; galleryHomeSort?: string; galleryHomeShow?: string },
  opts: { tag?: string } = {}
): Promise<HomeViewData> {
  const show = new Set(homeShowList(user.galleryHomeShow));
  const [collections, profile, folders] = await Promise.all([
    db.collection.findMany({
      where: { userId: user.id, showOnHomepage: true, status: "PUBLISHED", deletedAt: null },
      select: HOME_COLLECTION_SELECT,
    }),
    getStudioProfile(user.id),
    show.has("folders")
      ? db.folder.findMany({ where: { userId: user.id, isPublic: true, showOnHomepage: true, slug: { not: null } }, orderBy: { name: "asc" }, select: { name: true, slug: true, password: true, _count: { select: { collections: true } } } })
      : Promise.resolve([]),
  ]);
  const live = sortHome(collections.filter((c) => !isExpired(c.expiresAt)), user.galleryHomeSort || "newest");
  const allTags = Array.from(new Set(live.flatMap((c) => c.tags.split(",").filter(Boolean)))).sort((a, b) => a.localeCompare(b));
  const tag = opts.tag && allTags.includes(opts.tag) ? opts.tag : "";
  return {
    businessName: user.businessName || user.name,
    title: user.galleryHomeTitle,
    logoUrl: user.brandLogoUrl,
    collections: live.filter((c) => !tag || c.tags.split(",").includes(tag)).map(homeCollection),
    // G10: the homepage About has its own field; fall back to the booking
    // page welcome text while it is still empty.
    about: show.has("about") ? profile.homepageAbout || profile.welcomeText : "",
    contact: { email: show.has("email") ? profile.businessEmail : "", phone: show.has("phone") ? profile.businessPhone : "", address: show.has("address") ? profile.businessAddress : "" },
    year: new Date().getFullYear(),
    tags: show.has("tags") ? allTags : [],
    activeTag: tag,
    folders: folders.map((f) => ({ name: f.name, slug: f.slug!, count: f._count.collections, locked: !!f.password })),
  };
}
