import { requirePageUser } from "@/lib/auth";
import { db } from "@/lib/db";
import CouponsClient from "./coupons-client";
import { DiscountsSubnav } from "../discounts-subnav";

export const dynamic = "force-dynamic";

export default async function CouponsPage() {
  const user = (await requirePageUser());
  const coupons = await db.coupon.findMany({ where: { userId: user.id }, orderBy: { createdAt: "desc" } });
  return (
    <>
      <DiscountsSubnav active="coupons" />
      <CouponsClient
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
        }))}
      />
    </>
  );
}
