import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { db } from "@/lib/db";
import { GaTag } from "@/components/ga-tag";
import { FbPixelTag } from "@/components/fb-pixel-tag";
import { GalleryHomeView } from "@/components/gallery-home-view";
import { homeViewData } from "@/lib/gallery-home";

export const dynamic = "force-dynamic";

// Phase 5B platform / GLE-214: the photographer's public gallery homepage.
// Cover (latest featured collection), Recent Galleries (published, unexpired,
// Show on Homepage), About, Contact and footer, edited in Client Gallery >
// Homepage. Served at /gh/<slug>, and at the root of a verified gallery
// custom domain.
async function loadUser(slug: string) {
  return db.user.findUnique({
    where: { galleryHomeSlug: slug },
    select: { id: true, name: true, businessName: true, galleryHomeTitle: true, galleryGaId: true, galleryFbPixelId: true, brandLogoUrl: true, galleryFaviconUrl: true },
  });
}

export async function generateMetadata({ params }: { params: { slug: string } }): Promise<Metadata> {
  const user = await loadUser(params.slug);
  if (!user) return {};
  return {
    title: user.galleryHomeTitle || `${user.businessName || user.name}, Client Galleries`,
    ...(user.galleryFaviconUrl ? { icons: { icon: user.galleryFaviconUrl } } : {}),
  };
}

export default async function GalleryHomePage({ params }: { params: { slug: string } }) {
  const user = await loadUser(params.slug);
  if (!user) notFound();
  const data = await homeViewData(user);
  return (
    <div className="min-h-screen bg-white">
      <GalleryHomeView data={data} />
      {user.galleryGaId ? <GaTag id={user.galleryGaId} /> : null}
      {user.galleryFbPixelId ? <FbPixelTag id={user.galleryFbPixelId} /> : null}
    </div>
  );
}
