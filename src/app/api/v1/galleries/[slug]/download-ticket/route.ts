import { NextRequest, NextResponse } from "next/server";
import { openGallery } from "@/lib/api-v1-gallery";
import { issueDownloadTicket, DOWNLOAD_TICKET_TTL_SECONDS } from "@/lib/gallery-auth";

export const dynamic = "force-dynamic";

// POST a short-lived download ticket for the phone app. Android's download
// manager fetches files without the app's cookies, so the app calls this while
// it holds the gallery cookie, then adds `&t={ticket}` to the /api/download
// address. The ticket carries the same access as the cookie for this gallery
// only and lasts ten minutes; /api/download still checks the PIN, allowed
// emails, sizes and per set switches on every request.
export async function POST(req: NextRequest, props: { params: Promise<{ slug: string }> }) {
  const params = await props.params;
  const opened = await openGallery(req, params.slug);
  if ("error" in opened && opened.error) return opened.error;
  const { collection, access } = opened as Exclude<typeof opened, { error: NextResponse }>;
  if (!collection.downloadEnabled) return NextResponse.json({ error: "Downloads are off for this gallery" }, { status: 403, headers: { "Cache-Control": "private, no-store" } });
  const { ticket, expiresAt } = issueDownloadTicket(collection.id, access);
  return NextResponse.json({ ticket, expiresAt, ttlSeconds: DOWNLOAD_TICKET_TTL_SECONDS }, { headers: { "Cache-Control": "private, no-store" } });
}
