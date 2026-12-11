import { notFound } from "next/navigation";
import { requirePageUser } from "@/lib/auth";
import { db } from "@/lib/db";
import SheetEditor from "./sheet-editor";
import { parseFrames } from "@/lib/store-rates";

export const dynamic = "force-dynamic";

export default async function PriceSheetEditorPage(props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const user = (await requirePageUser());
  const sheet = await db.priceSheet.findFirst({
    where: { id: params.id, userId: user.id },
    include: {
      products: { orderBy: { order: "asc" }, include: { variants: { orderBy: { order: "asc" } } } },
      collections: { select: { name: true } },
    },
  });
  if (!sheet) notFound();

  return (
    <SheetEditor
      sheet={{
        id: sheet.id,
        name: sheet.name,
        fulfillment: sheet.fulfillment,
        lab: sheet.lab,
        collectionNames: sheet.collections.map((c) => c.name),
        products: sheet.products.map((p) => ({
          id: p.id,
          name: p.name,
          category: p.category,
          description: p.description,
          selfFulfilled: p.selfFulfilled,
          allPhotos: p.allPhotos,
          pickCount: p.pickCount,
          shippingCents: p.shippingCents,
          active: p.active,
          pricingMode: p.pricingMode,
          markupPct: p.markupPct,
          packageItems: p.packageItems,
          variants: p.variants.map((v) => ({
            id: v.id,
            name: v.name,
            priceCents: v.priceCents,
            labCostCents: v.labCostCents,
          })),
          frames: parseFrames(p.frameOptions),
          extras: {
            id: p.id,
            name: p.name,
            category: p.category,
            selfFulfilled: p.selfFulfilled,
            photoSlots: p.photoSlots,
            layoutIds: p.layoutIds,
            mockupScene: p.mockupScene,
            labSku: p.labSku,
            variants: p.variants.map((v) => ({ id: v.id, name: v.name, labSku: v.labSku, labOptions: v.labOptions })),
          },
        })),
      }}
    />
  );
}
