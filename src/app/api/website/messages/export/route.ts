import { NextRequest, NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { messagesToCsv } from "@/lib/contact-fields";

// Website batch 2 (W36): download form submissions as a CSV file.
// ?kind=CONTACT|BOOKING|NEWSLETTER limits the export to one kind.
export async function GET(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const website = await db.website.findUnique({ where: { userId: user.id } });
  if (!website) return NextResponse.json({ error: "No website" }, { status: 404 });
  const kind = req.nextUrl.searchParams.get("kind") ?? "";
  const rows = await db.siteMessage.findMany({
    where: { websiteId: website.id, ...(["CONTACT", "BOOKING", "NEWSLETTER"].includes(kind) ? { kind } : {}) },
    orderBy: { createdAt: "desc" },
    take: 10000,
  });
  const csv = messagesToCsv(rows);
  const day = new Date().toISOString().slice(0, 10);
  return new NextResponse("﻿" + csv, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="website-messages-${day}.csv"`,
      "Cache-Control": "no-store",
    },
  });
}
