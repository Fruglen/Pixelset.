import Link from "next/link";
import { db } from "@/lib/db";
import { requirePageUser } from "@/lib/auth";
import QrMatchClient from "./qr-match-client";

export const dynamic = "force-dynamic";

// Gallery build 2026-12-11 (G95): match photos to collections with QR cards.
export default async function QrMatchPage() {
  const user = await requirePageUser();
  const collections = await db.collection.findMany({
    where: { userId: user.id, deletedAt: null },
    orderBy: { createdAt: "desc" },
    take: 300,
    select: { id: true, name: true, sets: { orderBy: { order: "asc" }, take: 1, select: { id: true } } },
  });
  return (
    <div className="max-w-3xl">
      <Link href="/collections/tools" className="text-xs text-neutral-500 underline">
        ‹ Tools
      </Link>
      <h1 className="font-display text-2xl mt-1 mb-1">Match photos with QR cards</h1>
      <p className="text-sm text-neutral-500 mb-6">
        Ideal for school days, teams and mini sessions. Print a card for each collection. At the shoot, photograph a client’s card first, then their photos, then the next card. Drop the whole
        shoot here and every photo goes to the right collection. The card photos themselves are left out.
      </p>
      <QrMatchClient collections={collections.filter((c) => c.sets[0]).map((c) => ({ id: c.id, name: c.name, setId: c.sets[0].id }))} />
    </div>
  );
}
