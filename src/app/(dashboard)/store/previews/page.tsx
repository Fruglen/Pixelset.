import Link from "next/link";
import { requirePageUser } from "@/lib/auth";
import { db } from "@/lib/db";
import PreviewsClient from "./previews-client";

export const dynamic = "force-dynamic";

// Store build (S08): choose which photos show on products in a gallery's shop.
export default async function StorePreviewsPage(props: { searchParams: Promise<{ gallery?: string }> }) {
  const searchParams = await props.searchParams;
  const user = await requirePageUser();
  const galleries = await db.collection.findMany({
    where: { userId: user.id, storeEnabled: true, priceSheetId: { not: null } },
    orderBy: { createdAt: "desc" },
    select: { id: true, name: true, slug: true },
  });
  if (galleries.length === 0) {
    return (
      <div className="card p-6 max-w-xl">
        <h2 className="font-medium">Product previews</h2>
        <p className="text-sm text-neutral-600 mt-2">
          Your clients see every product with their own photos on it. Turn the store on for a gallery and give it a price sheet, then come back here to
          choose which photos are shown first.
        </p>
        <Link href="/store/price-sheets" className="btn-primary mt-4 inline-flex min-h-[44px] items-center">
          Open price sheets
        </Link>
      </div>
    );
  }
  const current = galleries.find((g) => g.id === searchParams.gallery) ?? galleries[0];
  const [photos, showcase] = await Promise.all([
    db.photo.findMany({
      where: { collectionId: current.id, isPrivate: false, mediaType: { not: "VIDEO" } },
      orderBy: { createdAt: "asc" },
      take: 300,
      select: { id: true, url: true, filename: true },
    }),
    db.storeShowcase.findUnique({ where: { collectionId: current.id } }),
  ]);
  return (
    <PreviewsClient
      key={current.id}
      galleries={galleries.map((g) => ({ id: g.id, name: g.name }))}
      galleryId={current.id}
      gallerySlug={current.slug}
      photos={photos}
      chosen={(showcase?.photoIds ?? "").split(",").filter(Boolean)}
    />
  );
}
