import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { contentTypeFor } from "@/lib/media";
import { safeFetchBytes } from "@/lib/safe-fetch";
import { isStoredUrl, readStoredBytes } from "@/lib/storage";

export const runtime = "nodejs";

// Digital-download fulfillment: secure link from the order confirmation,
// Expires 7 days after purchase.
export async function GET(_req: NextRequest, props: { params: Promise<{ token: string }> }) {
  const params = await props.params;
  const item = await db.orderItem.findUnique({
    where: { downloadToken: params.token },
    include: { order: true },
  });
  if (!item || !item.downloadExpires) {
    return NextResponse.json({ error: "Unknown download link" }, { status: 404 });
  }
  if (item.order.status === "CANCELLED") {
    return NextResponse.json({ error: "This order was cancelled" }, { status: 410 });
  }
  if (item.downloadExpires.getTime() < Date.now()) {
    return NextResponse.json(
      { error: "This download link has expired (links are valid for 7 days). Contact the photographer to resend it." },
      { status: 410 }
    );
  }

  // An "all photos" purchase has no single photo: hand over the whole gallery as a ZIP.
  if (!item.photoId && item.productId) {
    const product = await db.product.findUnique({ where: { id: item.productId }, select: { allPhotos: true } });
    if (product?.allPhotos) return NextResponse.redirect(new URL(`/api/store/download/${params.token}/bundle`, _req.url));
  }

  const photo = item.photoId ? await db.photo.findUnique({ where: { id: item.photoId } }) : null;
  const url = photo?.url ?? item.photoUrl;
  if (!url) return NextResponse.json({ error: "File unavailable" }, { status: 404 });

  let buffer: Buffer;
  if (isStoredUrl(url)) {
    const stored = await readStoredBytes(url);
    if (!stored) return NextResponse.json({ error: "File unavailable" }, { status: 404 });
    buffer = stored;
  } else {
    const fetched = await safeFetchBytes(url);
    // External reference (e.g. a Picflow-hosted photo) that can't be proxied
    // right now: deliver the external URL directly instead of failing.
    if (!fetched) return NextResponse.redirect(url);
    buffer = fetched;
  }

  const name = item.photoName || "photo.jpg";
  return new NextResponse(new Uint8Array(buffer), {
    headers: {
      "Content-Type": contentTypeFor(name),
      "Content-Disposition": `attachment; filename="${name}"`,
    },
  });
}
