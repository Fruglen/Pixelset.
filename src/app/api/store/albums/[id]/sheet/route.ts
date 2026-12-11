import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth";
import { permissionError } from "@/lib/team";
import { albumOrderSheet } from "@/lib/album-sheet";

// S15: download the album's print-ready order sheet, for any album lab.
export async function GET(_req: Request, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Not signed in" }, { status: 401 });
  const denied = await permissionError("manage_store");
  if (denied) return NextResponse.json({ error: denied }, { status: 403 });
  const design = await db.albumDesign.findFirst({ where: { id: params.id, userId: user.id } });
  if (!design) return NextResponse.json({ error: "Not found" }, { status: 404 });
  if (design.status !== "APPROVED" && design.status !== "SENT_TO_LAB") {
    return NextResponse.json({ error: "Approve the design first, then the order sheet is ready." }, { status: 400 });
  }
  const studio = user.businessName || user.name || "the studio";
  const text = albumOrderSheet(design, studio);
  const name = (design.title || "album").replace(/[^a-z0-9]+/gi, "-").replace(/^-|-$/g, "").toLowerCase() || "album";
  return new NextResponse(text, {
    headers: { "Content-Type": "text/plain; charset=utf-8", "Content-Disposition": `attachment; filename="${name}-order-sheet.txt"` },
  });
}
