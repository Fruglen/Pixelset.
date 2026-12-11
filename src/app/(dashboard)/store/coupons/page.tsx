import { requirePageUser } from "@/lib/auth";
import { db } from "@/lib/db";
import CouponsClient from "./coupons-client";
import { DiscountsSubnav } from "../discounts-subnav";

export const dynamic = "force-dynamic";

export default async function CouponsPage() {
  const user = (await requirePageUser());
  const [coupons, sheets] = await Promise.all([
    db.coupon.findMany({ where: { userId: user.id }, orderBy: { createdAt: "desc" } }),
    db.priceSheet.findMany({ where: { userId: user.id }, orderBy: { createdAt: "asc" }, select: { id: true, name: true, products: { select: { id: true, name: true, category: true }, orderBy: { order: "asc" } } } }),
  ]);
  return (
    <>
      <DiscountsSubnav active="coupons" />
      <CouponsClient
        sheets={sheets}
        coupons={coupons.map((c) => ({
          id: c.id,
          code: c.code,
          type: c.type,
          value: c.value,
          minSpendCents: c.minSpendCents,
          active: c.active,
          useLimit: c.useLimit,
          useCount: c.useCount,
          expiresAt: c.expiresAt ? c.expiresAt.toISOString().slice(0, 10) : null,
          showBanner: c.showBanner,
          bannerText: c.bannerText,
          startsAt: c.startsAt ? c.startsAt.toISOString().slice(0, 10) : null,
          scope: c.scope,
          productIds: c.productIds,
          categories: c.categories,
          priceSheetIds: c.priceSheetIds,
          perCollectionLimit: c.perCollectionLimit,
          buyProductId: c.buyProductId,
          buyQty: c.buyQty,
          getProductId: c.getProductId,
        }))}
      />
    </>
  );
}
