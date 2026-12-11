import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth";
import { permissionError } from "@/lib/team";
import { isLabId, labInfo } from "@/lib/labs/catalog";

// Store build (labs builder), Dec 11: a lab price sheet's lab options:
// which lab prints it, colour correction (S24), and each lab product's code
// at that lab (Product.labSku: a WHCC product ref, a Prodigi SKU, or the
// lab's own product code written on emailed order sheets).
export async function PATCH(req: NextRequest, { params }: { params: { id: string } }) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const denied = await permissionError("manage_store");
  if (denied) return NextResponse.json({ error: denied }, { status: 403 });
  const sheet = await db.priceSheet.findFirst({ where: { id: params.id, userId: user.id }, include: { products: { select: { id: true } } } });
  if (!sheet) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;

  const data: Record<string, unknown> = {};
  if (typeof body.colorCorrection === "boolean") data.colorCorrection = body.colorCorrection;
  if (sheet.fulfillment === "LAB" && isLabId(body.lab)) data.lab = labInfo(body.lab).name;
  if (Object.keys(data).length) await db.priceSheet.update({ where: { id: sheet.id }, data });

  if (body.labSkus && typeof body.labSkus === "object") {
    for (const [productId, sku] of Object.entries(body.labSkus as Record<string, unknown>)) {
      if (typeof sku !== "string" || !sheet.products.some((p) => p.id === productId)) continue;
      await db.product.update({ where: { id: productId }, data: { labSku: sku.trim().slice(0, 200) } });
    }
  }
  return NextResponse.json({ ok: true });
}
