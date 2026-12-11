import { requirePageUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { getStoreProfile } from "@/lib/store";
import { formatStoreMoney } from "@/lib/store-rates";
import { cancelAtCostOrder } from "@/lib/store-at-cost";
import AtCostClient from "./at-cost-client";

export const dynamic = "force-dynamic";

// Store build (S25): order prints for the studio at the lab's own price.
export default async function AtCostPage(props: { searchParams: Promise<{ gallery?: string; cancelled?: string }> }) {
  const searchParams = await props.searchParams;
  const user = await requirePageUser();
  // Came back from the card page without paying: the unpaid order is cancelled, nothing is printed.
  const cancelled = searchParams.cancelled ? await cancelAtCostOrder(user.id, searchParams.cancelled) : false;
  const [galleries, store, products] = await Promise.all([
    db.collection.findMany({ where: { userId: user.id }, orderBy: { createdAt: "desc" }, take: 200, select: { id: true, name: true } }),
    getStoreProfile(user.id),
    db.product.findMany({
      where: { priceSheet: { userId: user.id }, selfFulfilled: false, category: { not: "DIGITAL" } },
      include: { variants: { orderBy: { order: "asc" } }, priceSheet: { select: { name: true } } },
      orderBy: { name: "asc" },
    }),
  ]);
  const current = galleries.find((g) => g.id === searchParams.gallery) ?? galleries[0];
  const photos = current
    ? await db.photo.findMany({ where: { collectionId: current.id, mediaType: { not: "VIDEO" } }, orderBy: { createdAt: "asc" }, take: 300, select: { id: true, url: true, filename: true } })
    : [];
  return (
    <AtCostClient
      key={current?.id ?? "none"}
      cancelled={cancelled}
      galleries={galleries}
      galleryId={current?.id ?? ""}
      photos={photos}
      products={products
        .filter((p) => p.category !== "PACKAGE")
        .map((p) => ({
          id: p.id,
          name: `${p.name} (${p.priceSheet.name})`,
          sizes: p.variants.map((v) => ({ id: v.id, name: v.name, cost: v.labCostCents, costLabel: v.labCostCents > 0 ? formatStoreMoney(v.labCostCents, store.currency) : "", priceLabel: formatStoreMoney(v.priceCents, store.currency) })),
        }))}
    />
  );
}
