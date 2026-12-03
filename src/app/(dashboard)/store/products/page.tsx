import { getCurrentUser } from "@/lib/auth";
import { db } from "@/lib/db";
import ProductsClient from "./products-client";

export const dynamic = "force-dynamic";

// GLE-215: Pixieset's Products tab is the price sheet list. Row click opens the
// existing price-sheet editor (/store/price-sheets/[id]); the all-products table
// lives at /store/products/all.
export default async function StoreProductsPage() {
  const user = (await getCurrentUser())!;
  const sheets = await db.priceSheet.findMany({
    where: { userId: user.id },
    include: { _count: { select: { products: true, collections: true } } },
    orderBy: { createdAt: "asc" },
  });

  return (
    <ProductsClient
      sheets={sheets.map((s, i) => ({
        id: s.id,
        name: s.name,
        products: s._count.products,
        collections: s._count.collections,
        // Pixora has no explicit default flag; the first (oldest) sheet is the
        // account's original/default sheet.
        isDefault: i === 0,
      }))}
    />
  );
}
