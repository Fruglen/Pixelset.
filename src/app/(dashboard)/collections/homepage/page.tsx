import { db } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth";
import { getStudioProfile } from "@/lib/studio";
import { isExpired } from "@/lib/utils";
import { HOME_COLLECTION_SELECT, homeCollection } from "@/lib/gallery-home";
import HomepageClient from "./homepage-client";

export const dynamic = "force-dynamic";

// GLE-204 / GLE-214: Gallery Homepage editor (Pixieset §3f): Preview /
// Publish Changes, left panel Cover / Collections / About / Contact / Footer,
// live preview on the right rendered by the same view as the public /gh page.
export default async function HomepagePage() {
  const user = (await getCurrentUser())!;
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
      collections={collections.map((c) => ({
        ...homeCollection(c),
        status: c.status,
        expired: isExpired(c.expiresAt),
        show: c.showOnHomepage,
      }))}
    />
  );
}
