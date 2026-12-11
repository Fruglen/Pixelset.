import { db } from "../db";
import { createLabOrder, sendLabOrder } from "../lab";
import { nextOrderNumber } from "../store";
import { addressText, missingAddressFields, priceAtCost } from "./plan";
import type { ShipTo } from "./types";

// Store build (labs builder), Dec 11 (S25): the photographer buys prints of
// their own gallery photos at lab cost. No markup, no commission, no card
// payment in Pixora: the lab bills the photographer's own lab account. The
// order is marked atCost, sent to the lab straight away (no order delay, it
// is their own order), and ships to the address they give.

export interface AtCostLine {
  photoId: string;
  productId: string;
  variantId: string;
  qty: number;
}

export async function atCostCatalog(userId: string) {
  const sheets = await db.priceSheet.findMany({
    where: { userId, fulfillment: "LAB" },
    include: {
      products: {
        where: { selfFulfilled: false, category: { notIn: ["DIGITAL", "PACKAGE"] } },
        orderBy: { order: "asc" },
        include: { variants: { orderBy: { order: "asc" } } },
      },
    },
    orderBy: { createdAt: "asc" },
  });
  return sheets
    .filter((s) => s.products.length > 0)
    .map((s) => ({
      id: s.id,
      name: s.name,
      lab: s.lab,
      products: s.products.map((p) => ({
        id: p.id,
        name: p.name,
        category: p.category,
        labSku: p.labSku,
        variants: p.variants.map((v) => ({ id: v.id, name: v.name, labCostCents: v.labCostCents })),
      })),
    }));
}

export async function createAtCostOrder(userId: string, input: { collectionId: string; lines: AtCostLine[]; shipTo: ShipTo; note?: string }) {
  const user = await db.user.findUnique({ where: { id: userId } });
  if (!user) return { error: "Not found" };
  const collection = await db.collection.findFirst({ where: { id: input.collectionId, userId, deletedAt: null } });
  if (!collection) return { error: "Choose one of your galleries" };
  const lines = (input.lines ?? []).filter((l) => l && l.photoId && l.productId && l.variantId).slice(0, 200);
  if (lines.length === 0) return { error: "Pick at least one photo and print" };

  const photos = await db.photo.findMany({ where: { id: { in: lines.map((l) => l.photoId) }, collectionId: collection.id, deletedAt: null } });
  const products = await db.product.findMany({
    where: { id: { in: lines.map((l) => l.productId) }, priceSheet: { userId, fulfillment: "LAB" }, selfFulfilled: false },
    include: { variants: true },
  });
  type Pick = {
    photo: (typeof photos)[number];
    product: (typeof products)[number];
    productName: string;
    variantName: string;
    category: string;
    labCostCents: number;
    qty: number;
  };
  const picks: Pick[] = [];
  for (const l of lines) {
    const photo = photos.find((p) => p.id === l.photoId);
    const product = products.find((p) => p.id === l.productId);
    const variant = product?.variants.find((v) => v.id === l.variantId);
    if (!photo || !product || !variant) return { error: "A photo or print you picked is no longer available" };
    if (product.category === "DIGITAL" || product.category === "PACKAGE") return { error: `${product.name} is not a print` };
    picks.push({ photo, product, productName: product.name, variantName: variant.name, category: product.category, labCostCents: variant.labCostCents, qty: l.qty });
  }
  const priced = priceAtCost(picks);
  if (priced.missing.length) return { error: `Set the lab cost on the price sheet first for: ${Array.from(new Set(priced.missing)).join(", ")}` };
  const shipTo: ShipTo = { ...input.shipTo, name: input.shipTo.name || user.businessName || user.name, email: input.shipTo.email || user.email };
  const missing = missingAddressFields(shipTo);
  if (missing.length) return { error: `The ship-to address needs: ${missing.join(", ")}` };

  const order = await db.order.create({
    data: {
      userId,
      collectionId: collection.id,
      number: await nextOrderNumber(userId),
      status: "NEW",
      customerName: user.businessName || user.name,
      customerEmail: user.email,
      shippingAddress: addressText(shipTo),
      shippingCountry: shipTo.country,
      shippingRegion: shipTo.state,
      subtotalCents: priced.subtotalCents,
      totalCents: 0,
      labCostCents: priced.subtotalCents,
      feeCents: 0,
      commissionCents: 0,
      payoutCents: 0,
      paymentMethod: "Billed to your lab account",
      paymentStatus: "PAID",
      paidAt: new Date(),
      fulfillment: "LAB",
      atCost: true,
      notes: (input.note ?? "").slice(0, 1000),
      items: {
        create: priced.lines.map((l, idx) => ({
          productId: picks[idx].product.id,
          productName: l.productName,
          variantName: l.variantName,
          category: l.category,
          photoId: picks[idx].photo.id,
          photoUrl: picks[idx].photo.url,
          photoName: picks[idx].photo.filename,
          qty: l.qty,
          unitCents: l.unitCents,
        })),
      },
    },
  });
  const labOrder = await createLabOrder(order.id, { shipTo });
  const sent = labOrder ? await sendLabOrder(labOrder.id) : { sent: false, detail: "No lab order was made" };
  return { order, sent: sent.sent, detail: sent.detail, totalCents: priced.subtotalCents };
}
