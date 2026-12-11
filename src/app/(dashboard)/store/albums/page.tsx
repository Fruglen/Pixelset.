import { requirePageUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { absoluteUrl } from "@/lib/mailer";
import AlbumsClient from "./albums-client";

export const dynamic = "force-dynamic";

// Store build (S15): what to order from the bindery, in one line.
function albumSpec(coverJson: string, pagesJson: string): string {
  try {
    const c = JSON.parse(coverJson) as Record<string, unknown>;
    const pages = JSON.parse(pagesJson) as unknown[];
    const str = (k: string) => (typeof c[k] === "string" ? (c[k] as string) : "");
    return [str("size"), str("paper") && `${str("paper")} paper`, str("corners") && `${str("corners").toLowerCase()} corners`, [str("material"), str("color")].filter(Boolean).join(" in "), `${Array.isArray(pages) ? pages.length : 0} spreads`]
      .filter(Boolean)
      .join(" · ");
  } catch {
    return "";
  }
}

export default async function AlbumsPage() {
  const user = (await requirePageUser());
  const [designs, products, orders] = await Promise.all([
    db.albumDesign.findMany({ where: { userId: user.id }, orderBy: { updatedAt: "desc" } }),
    db.product.findMany({
      where: { priceSheet: { userId: user.id }, category: { in: ["ALBUM", "PACKAGE"] } },
      orderBy: { name: "asc" },
      select: { id: true, name: true },
    }),
    db.order.findMany({
      where: { userId: user.id },
      orderBy: { createdAt: "desc" },
      take: 30,
      select: { id: true, number: true, customerName: true },
    }),
  ]);
  return (
    <AlbumsClient
      designs={designs.map((d) => ({
        id: d.id,
        title: d.title,
        clientName: d.clientName,
        clientEmail: d.clientEmail,
        status: d.status,
        spec: albumSpec(d.coverJson, d.pagesJson),
        link: absoluteUrl(`/album/${d.token}`),
        updatedAt: d.updatedAt.toISOString().slice(0, 10),
      }))}
      products={products}
      orders={orders}
    />
  );
}
