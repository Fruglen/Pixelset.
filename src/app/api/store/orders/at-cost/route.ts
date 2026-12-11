import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth";
import { permissionError } from "@/lib/team";
import { createAtCostOrder } from "@/lib/labs/at-cost";
import { emptyShipTo } from "@/lib/labs/plan";

// Store build (labs builder), Dec 11 (S25): buy prints at lab cost.
//   GET  ?collectionId=  the gallery's photos to pick from
//   POST { collectionId, lines: [{photoId, productId, variantId, qty}], shipTo, note }
export async function GET(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const collectionId = req.nextUrl.searchParams.get("collectionId") ?? "";
  const collection = await db.collection.findFirst({ where: { id: collectionId, userId: user.id, deletedAt: null } });
  if (!collection) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const photos = await db.photo.findMany({
    where: { collectionId: collection.id, deletedAt: null, mediaType: "IMAGE" },
    orderBy: [{ order: "asc" }, { createdAt: "asc" }],
    select: { id: true, filename: true, url: true, isExternal: true },
    take: 2000,
  });
  return NextResponse.json({
    photos: photos.map((p) => ({
      id: p.id,
      filename: p.filename,
      thumb: p.isExternal || /\.gif$/i.test(p.url) ? p.url : `/api/preview/${p.id}?w=640`,
    })),
  });
}

export async function POST(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const denied = await permissionError("manage_store");
  if (denied) return NextResponse.json({ error: denied }, { status: 403 });
  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const raw = (body.shipTo ?? {}) as Record<string, unknown>;
  const shipTo = emptyShipTo();
  for (const k of Object.keys(shipTo) as (keyof typeof shipTo)[]) if (typeof raw[k] === "string") shipTo[k] = (raw[k] as string).trim().slice(0, 120);
  shipTo.country = shipTo.country.toUpperCase().slice(0, 2);
  shipTo.state = shipTo.state.toUpperCase();
  const out = await createAtCostOrder(user.id, {
    collectionId: String(body.collectionId ?? ""),
    lines: Array.isArray(body.lines) ? (body.lines as { photoId: string; productId: string; variantId: string; qty: number }[]) : [],
    shipTo,
    note: typeof body.note === "string" ? body.note : "",
  });
  if ("error" in out) return NextResponse.json({ error: out.error }, { status: 400 });
  return NextResponse.json({ ok: true, orderId: out.order.id, number: out.order.number, sent: out.sent, detail: out.detail });
}
