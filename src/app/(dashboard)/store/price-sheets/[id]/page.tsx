import { notFound } from "next/navigation";
import { requirePageUser } from "@/lib/auth";
import { db } from "@/lib/db";
import SheetEditor from "./sheet-editor";
import SheetLabOptions from "./sheet-lab-options";
import { getStoreProfile } from "@/lib/store";
import { readLabAccounts } from "@/lib/labs/accounts";
import { labIdFrom } from "@/lib/labs/catalog";
import { labStatusRows } from "@/lib/labs/index";
import { parseFrames } from "@/lib/store-rates";

export const dynamic = "force-dynamic";

export default async function PriceSheetEditorPage({ params }: { params: { id: string } }) {
  const user = (await requirePageUser());
  const sheet = await db.priceSheet.findFirst({
    where: { id: params.id, userId: user.id },
    include: {
      products: { orderBy: { order: "asc" }, include: { variants: { orderBy: { order: "asc" } } } },
      collections: { select: { name: true } },
    },
  });
  if (!sheet) notFound();
  // Store build (labs builder), Dec 11: lab, colour correction and lab product codes.
  const storeProfile = await getStoreProfile(user.id);
  const labRows = labStatusRows(readLabAccounts(storeProfile.labAccounts));
  const labProducts = sheet.products.filter((p) => !p.selfFulfilled && p.category !== "DIGITAL" && p.category !== "PACKAGE");
  const showLab = sheet.fulfillment === "LAB" || labProducts.length > 0;

  return (
    <div className="space-y-6">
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
        })),
      }}
    />
    {showLab && (
      <SheetLabOptions
        sheetId={sheet.id}
        isLabSheet={sheet.fulfillment === "LAB"}
        labId={labIdFrom(sheet.fulfillment === "LAB" ? sheet.lab : storeProfile.labName)}
        colorCorrection={sheet.colorCorrection}
        labs={labRows.map((r) => ({ id: r.id, name: r.name, kind: r.kind, colorCorrection: r.colorCorrection, status: r.status, ready: r.ready }))}
        products={labProducts.map((p) => ({ id: p.id, name: p.name, labSku: p.labSku, sizes: p.variants.map((v) => v.name) }))}
      />
    )}
    </div>
  );
}
