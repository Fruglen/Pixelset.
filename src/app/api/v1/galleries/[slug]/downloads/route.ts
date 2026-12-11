import { NextRequest, NextResponse } from "next/server";
import { openGallery } from "@/lib/api-v1-gallery";
import { DOWNLOAD_SIZES } from "@/lib/design";
import { GALLERY_LIMITS, planFor } from "@/lib/plans";

export const dynamic = "force-dynamic";

// GET what this visitor can download and how. This call never hands out a
// file: files come from GET /api/download, which checks every rule the
// photographer set (PIN, allowed emails, sizes, per set switches) on each
// request. An app reads this first so it can show the right buttons and ask
// for the PIN or email before it tries.
export async function GET(req: NextRequest, props: { params: Promise<{ slug: string }> }) {
  const params = await props.params;
  const opened = await openGallery(req, params.slug);
  if ("error" in opened && opened.error) return opened.error;
  const { collection, access } = opened as Exclude<typeof opened, { error: NextResponse }>;
  const plan = await planFor(collection.userId);
  const capPx = GALLERY_LIMITS[plan.gallery].maxDownloadPx;
  const offered = collection.downloadSizes.split(",").filter(Boolean);
  const sizes = DOWNLOAD_SIZES.filter((s) => offered.includes(s.id) && !(capPx && s.id === "original")).map((s) => ({ id: s.id, label: s.label, longEdgePx: s.px ?? null }));
  const pinSet = (collection.pinEnabled || collection.clientOnlyDownloads) && !!collection.downloadPin;
  const allowedEmails = collection.downloadAllowedEmails.split("\n").map((e) => e.trim()).filter(Boolean);
  const slug = encodeURIComponent(collection.slug);
  return NextResponse.json(
    {
      enabled: collection.downloadEnabled,
      singlePhoto: collection.downloadEnabled && collection.allowSingle,
      wholeGallery: collection.downloadEnabled && collection.allowZip,
      films: collection.downloadEnabled && collection.videoDownloadEnabled,
      sizes,
      pin: {
        forWholeGallery: pinSet,
        forSinglePhoto: pinSet && (collection.pinSingle || collection.clientOnlyDownloads),
      },
      emailNeeded: {
        forSinglePhoto: collection.emailSingle || collection.clientOnlyDownloads || allowedEmails.length > 0,
        forWholeGallery: collection.clientOnlyDownloads || allowedEmails.length > 0,
        invitedClientsOnly: allowedEmails.length > 0,
      },
      signedInAs: access.email || null,
      setsWithDownloadsOff: collection.sets.filter((s) => !s.downloadEnabled).map((s) => s.id),
      how: {
        singlePhoto: `/api/download?slug=${slug}&photo={photoId}&size={sizeId}&pin={pin}`,
        wholeGallery: `/api/download?slug=${slug}&all=1&size={sizeId}&pin={pin}`,
        favoriteList: `/api/download?slug=${slug}&list={listId}&size={sizeId}&pin={pin}`,
        // Phone apps whose downloader can't send cookies: POST this first, then
        // add `&t={ticket}` to any address above. Tickets last ten minutes.
        ticket: `/api/v1/galleries/${slug}/download-ticket`,
      },
    },
    { headers: { "Cache-Control": "private, no-store" } }
  );
}
