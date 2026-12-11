import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth";
import { absoluteUrl } from "@/lib/mailer";
import { openForOwner } from "@/lib/secret-vault";
import { galleryDetailsCsv } from "@/lib/gallery-share";

export const runtime = "nodejs";

// Gallery build 2026-12-11 (G80): names, links, passwords and PINs of the
// chosen collections (or all of them) as a CSV for an organiser.
// GET /api/collections/export-details?ids=a,b,c
export async function GET(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const ids = (req.nextUrl.searchParams.get("ids") || "").split(",").filter(Boolean);
  const folderId = req.nextUrl.searchParams.get("folder") || "";
  const rows = await db.collection.findMany({
    where: { userId: user.id, deletedAt: null, ...(ids.length ? { id: { in: ids } } : {}), ...(folderId ? { folderId } : {}) },
    orderBy: { name: "asc" },
    include: { contact: { select: { name: true, email: true } }, _count: { select: { photos: { where: { deletedAt: null } } } } },
  });
  const day = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : "");
  const csv = galleryDetailsCsv(
    rows.map((c) => ({
      name: c.name,
      link: absoluteUrl(`/g/${c.slug}`),
      status: c.expiresAt && c.expiresAt < new Date() ? "Expired" : c.status === "PUBLISHED" ? "Published" : c.status === "PRERELEASE" ? "Pre-release" : "Draft",
      eventDate: day(c.eventDate),
      expires: day(c.expiresAt),
      password: c.password ? openForOwner(c.passwordEnc) || "(set before passwords could be exported, set it again to include it)" : "",
      pin: c.pinEnabled && c.downloadPin ? openForOwner(c.downloadPinEnc) || "(make a new PIN to include it)" : "",
      client: c.contact?.name ?? "",
      clientEmail: c.contact?.email ?? "",
      tags: c.tags.split(",").filter(Boolean).join(" | "),
      photos: c._count.photos,
    }))
  );
  return new NextResponse(csv, { headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="gallery-details.csv"`, "Cache-Control": "no-store" } });
}
