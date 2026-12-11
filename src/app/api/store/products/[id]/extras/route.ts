import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth";
import { permissionError } from "@/lib/team";
import { CARD_LAYOUTS, collageLayouts } from "@/lib/store-layouts";

// Store build 2026-12-11: a product's design and lab details.
// PATCH { photoSlots, layoutIds[], mockupScene, labSku, variants: [{id, labSku, labOptions}] }
export async function PATCH(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const denied = await permissionError("manage_store");
  if (denied) return NextResponse.json({ error: denied }, { status: 403 });
  const product = await db.product.findFirst({ where: { id: params.id, priceSheet: { userId: user.id } }, include: { variants: true } });
  if (!product) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const body = await req.json().catch(() => ({}));
  const data: Record<string, unknown> = {};
  if ("photoSlots" in body) {
    const n = Math.min(12, Math.max(1, Math.round(Number(body.photoSlots) || 1)));
    if (n > 1 && ["DIGITAL", "PACKAGE", "ALBUM", "CARD"].includes(product.category)) return NextResponse.json({ error: "Several photos in one print works for prints and wall art. Cards have their own designs." }, { status: 400 });
    data.photoSlots = n;
  }
  const slots = Number(data.photoSlots ?? product.photoSlots);
  if ("layoutIds" in body) {
    const valid = new Set((product.category === "CARD" ? CARD_LAYOUTS : collageLayouts(slots)).map((l) => l.id));
    const list = (Array.isArray(body.layoutIds) ? body.layoutIds : []).map((x: unknown) => String(x)).filter((x: string) => valid.has(x));
    data.layoutIds = list.join(",");
  }
  if (["", "sofa", "shelf", "table", "none"].includes(body.mockupScene)) data.mockupScene = body.mockupScene;
  if (typeof body.labSku === "string") data.labSku = body.labSku.trim().slice(0, 120);
  await db.product.update({ where: { id: product.id }, data });
  if (Array.isArray(body.variants)) {
    for (const v of body.variants) {
      const row = product.variants.find((x) => x.id === String(v?.id ?? ""));
      if (!row) continue;
      let options = "";
      if (typeof v.labOptions === "string" && v.labOptions.trim()) {
        // Written as "paper=lustre, finish=matte"; stored as JSON for the lab.
        const o: Record<string, string> = {};
        for (const part of v.labOptions.split(/[,\n]/)) {
          const [k, ...rest] = part.split("=");
          if (k?.trim() && rest.length) o[k.trim().slice(0, 60)] = rest.join("=").trim().slice(0, 120);
        }
        options = Object.keys(o).length ? JSON.stringify(o) : "";
      }
      await db.productVariant.update({ where: { id: row.id }, data: { labSku: typeof v.labSku === "string" ? v.labSku.trim().slice(0, 120) : row.labSku, labOptions: options } });
    }
  }
  return NextResponse.json({ ok: true });
}
