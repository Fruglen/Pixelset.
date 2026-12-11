import { requirePageUser } from "@/lib/auth";
import { db } from "@/lib/db";
import GiftCardsClient from "./gift-cards-client";
import { DiscountsSubnav } from "../discounts-subnav";

export const dynamic = "force-dynamic";

export default async function GiftCardsPage() {
  const user = (await requirePageUser());
  const cards = await db.giftCard.findMany({ where: { userId: user.id }, orderBy: { createdAt: "desc" } });
  return (
    <>
      <DiscountsSubnav active="gift-cards" />
      <GiftCardsClient
        cards={cards.map((g) => ({
          id: g.id,
          code: g.code,
          initialCents: g.initialCents,
          balanceCents: g.balanceCents,
          active: g.active,
          recipient: g.recipient,
          kind: g.kind,
          expiresAt: g.expiresAt ? g.expiresAt.toISOString().slice(0, 10) : "",
          expired: Boolean(g.expiresAt && g.expiresAt.getTime() < Date.now()),
        }))}
      />
    </>
  );
}
