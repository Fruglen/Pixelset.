import { db } from "@/lib/db";
import { GaTag } from "@/components/ga-tag";
import { FbPixelTag } from "@/components/fb-pixel-tag";

// Phase 5B platform: inject the account's gallery Google Analytics tag.
export default async function GalleryLayout(props: { children: React.ReactNode; params: Promise<{ slug: string }> }) {
  const params = await props.params;

  const {
    children
  } = props;

  const c = await db.collection.findUnique({ where: { slug: params.slug }, select: { user: { select: { galleryGaId: true, galleryFbPixelId: true } } } });
  return (
    <>
      {children}
      {c?.user.galleryGaId ? <GaTag id={c.user.galleryGaId} /> : null}
      {c?.user.galleryFbPixelId ? <FbPixelTag id={c.user.galleryFbPixelId} /> : null}
    </>
  );
}
