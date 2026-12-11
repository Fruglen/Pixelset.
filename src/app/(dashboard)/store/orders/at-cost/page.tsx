import Link from "next/link";
import { requirePageUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { getStoreProfile } from "@/lib/store";
import { formatStoreMoney } from "@/lib/store-rates";
import { atCostCatalog } from "@/lib/labs/at-cost";
import { readLabAccounts } from "@/lib/labs/accounts";
import { labIdFrom } from "@/lib/labs/catalog";
import { getAdapter } from "@/lib/labs/index";
import { parseAddress } from "@/lib/labs/plan";
import AtCostClient from "./at-cost-client";

export const dynamic = "force-dynamic";

// Store build (labs builder), Dec 11 (S25): buy prints of your own gallery
// photos at lab cost. No markup, no commission, no card payment in Pixora:
// the lab bills your own lab account.
export default async function AtCostPage({ searchParams }: { searchParams: { collection?: string } }) {
  const user = await requirePageUser();
  const [profile, collections, catalog, studio] = await Promise.all([
    getStoreProfile(user.id),
    db.collection.findMany({ where: { userId: user.id, deletedAt: null }, orderBy: { createdAt: "desc" }, select: { id: true, name: true }, take: 300 }),
    atCostCatalog(user.id),
    db.studioProfile.findUnique({ where: { userId: user.id } }).catch(() => null),
  ]);
  const accounts = readLabAccounts(profile.labAccounts);
  const sheets = catalog.map((s) => {
    const labId = labIdFrom(s.lab || profile.labName);
    const ready = getAdapter(labId).ready(accounts[labId]);
    return { ...s, labName: s.lab || profile.labName, ready: ready.ok, readyNote: ready.note };
  });
  const shipTo = parseAddress(studio?.businessAddress ?? "", { name: user.businessName || user.name, email: user.email });
  if (studio?.businessPhone) shipTo.phone = studio.businessPhone;
  const symbol = formatStoreMoney(0, profile.currency).replace(/[\d.,\s]/g, "");

  return (
    <div className="max-w-3xl space-y-4">
      <div>
        <Link href="/store/orders" className="text-xs text-neutral-400 hover:underline inline-flex min-h-[44px] items-center">
          ← Orders
        </Link>
        <h2 className="text-xl font-display">Buy prints at lab cost</h2>
        <p className="text-sm text-neutral-500">
          Order prints of your own photos at what the lab charges you: no markup and no Pixora commission. Nothing is charged
          here; the lab bills your own lab account and ships to you.
        </p>
      </div>
      {sheets.length === 0 ? (
        <div className="card p-4 text-sm text-neutral-600">
          You have no lab products yet. Make a lab price sheet with lab costs on its sizes, then come back.{" "}
          <Link className="underline" href="/store/price-sheets">
            Price sheets
          </Link>
        </div>
      ) : (
        <AtCostClient
          collections={collections}
          initialCollection={searchParams.collection ?? ""}
          sheets={sheets}
          shipTo={shipTo}
          currencySymbol={symbol}
          currency={profile.currency}
        />
      )}
    </div>
  );
}
