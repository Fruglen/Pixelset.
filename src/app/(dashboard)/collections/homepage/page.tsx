import { db } from "@/lib/db";
import { requirePageUser } from "@/lib/auth";
import { getStudioProfile } from "@/lib/studio";
import { isExpired } from "@/lib/utils";
import { HOME_COLLECTION_SELECT, homeCollection, homeShowList } from "@/lib/gallery-home";
import HomepageClient from "./homepage-client";
import HomeOptions from "./home-options";
import { openForOwner } from "@/lib/secret-vault";

export const dynamic = "force-dynamic";

// GLE-204 / GLE-214: Gallery Homepage editor: Preview /
// Publish Changes, left panel Cover / Collections / About / Contact / Footer,
// live preview on the right rendered by the same view as the public /gh page.
export default async function HomepagePage() {
  const user = (await requirePageUser());
  const [extra, folders] = await Promise.all([
    db.user.findUnique({ where: { id: user.id }, select: { galleryHomePassword: true, galleryHomeSort: true, galleryHomeShow: true } }),
    db.folder.findMany({ where: { userId: user.id, isPublic: true }, orderBy: { name: "asc" }, select: { id: true, name: true, showOnHomepage: true } }),
  ]);
  const [collections, profile] = await Promise.all([
    db.collection.findMany({
      where: { userId: user.id, deletedAt: null },
      orderBy: [{ eventDate: "desc" }, { createdAt: "desc" }],
      select: HOME_COLLECTION_SELECT,
    }),
    getStudioProfile(user.id),
  ]);

  return (
    <HomepageClient
      initial={{
        enabled: !!user.galleryHomeSlug,
        slug: user.galleryHomeSlug || "",
        title: user.galleryHomeTitle,
        businessName: user.businessName || user.name,
        about: profile.homepageAbout || profile.welcomeText,
        email: profile.businessEmail,
        phone: profile.businessPhone,
        address: profile.businessAddress,
      }}
      logoUrl={user.brandLogoUrl}
      options={
        <HomeOptions
          initial={{ password: openForOwner(extra?.galleryHomePassword || ""), sort: extra?.galleryHomeSort || "newest", show: homeShowList(extra?.galleryHomeShow).join(",") }}
          folders={folders.map((f) => ({ id: f.id, name: f.name, show: f.showOnHomepage }))}
        />
      }
      collections={collections.map((c) => ({
        ...homeCollection(c),
        status: c.status,
        expired: isExpired(c.expiresAt),
        show: c.showOnHomepage,
      }))}
    />
  );
}
