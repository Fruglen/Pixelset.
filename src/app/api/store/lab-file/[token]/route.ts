import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { readLabFileToken } from "@/lib/labs/files";
import { absoluteUrl } from "@/lib/mailer";
import { b2Enabled, isStoredUrl, keyFromStoredUrl, presignGet, readStoredBytes } from "@/lib/storage";

// Store build (labs builder), Dec 11: the full-size print file of one order
// item, for the lab. The link is signed (src/lib/labs/files.ts) and expires
// after 30 days; it only works for items on an order that has a lab order.
// A finished print file (OrderItem.renderUrl: cards, collages) is printed in
// place of the photo when it is set.
export const dynamic = "force-dynamic";

const TYPES: Record<string, string> = {
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  tif: "image/tiff",
  tiff: "image/tiff",
  heic: "image/heic",
  webp: "image/webp",
  pdf: "application/pdf",
};

export async function GET(_req: NextRequest, { params }: { params: { token: string } }) {
  const itemId = readLabFileToken(params.token);
  if (!itemId) return NextResponse.json({ error: "This print file link is not valid or has expired" }, { status: 404 });
  const item = await db.orderItem.findUnique({ where: { id: itemId }, include: { order: { include: { labOrders: true } } } });
  if (!item || item.order.status === "CANCELLED" || !item.order.labOrders.some((l) => l.status !== "CANCELLED")) {
    return NextResponse.json({ error: "Print file not found" }, { status: 404 });
  }
  const src = item.renderUrl || item.photoUrl;
  if (!src) return NextResponse.json({ error: "Print file not found" }, { status: 404 });
  if (/^https?:\/\//.test(src)) return NextResponse.redirect(src, 302);
  if (isStoredUrl(src)) {
    const key = keyFromStoredUrl(src)!;
    const bytes = await readStoredBytes(src);
    if (!bytes && b2Enabled()) return NextResponse.redirect(await presignGet(key, 3600), 302);
    if (!bytes) return NextResponse.json({ error: "Print file not found" }, { status: 404 });
    const ext = (key.split(".").pop() ?? "").toLowerCase();
    const name = (item.photoName || key.split("/").pop() || "print").replace(/["\r\n]/g, "");
    return new NextResponse(new Uint8Array(bytes), {
      headers: {
        "Content-Type": TYPES[ext] ?? "application/octet-stream",
        "Content-Disposition": `inline; filename="${name}"`,
        "Cache-Control": "private, no-store",
      },
    });
  }
  return NextResponse.redirect(absoluteUrl(src), 302);
}
