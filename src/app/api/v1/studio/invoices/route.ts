import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { apiUnauthorized, invoiceOut, pageSize, studioApiContext } from "@/lib/studio-api";

// Studio build 2026-12-11 (D08): invoices for the phone app, newest first.
// GET /api/v1/studio/invoices?status=OPEN|OVERDUE|PAID|DRAFT|CANCELLED|ALL&contactId=&limit=&cursor=
// OPEN means sent and not fully paid (SENT, PARTIAL and OVERDUE).
const FILTERS = ["ALL", "OPEN", "OVERDUE", "PAID", "DRAFT", "CANCELLED", "PARTIAL"];

export async function GET(req: NextRequest) {
  const ctx = await studioApiContext();
  if (!ctx) return apiUnauthorized();
  const sp = req.nextUrl.searchParams;
  const filter = (sp.get("status") || "ALL").toUpperCase();
  if (!FILTERS.includes(filter)) return NextResponse.json({ error: `status must be one of ${FILTERS.join(", ")}` }, { status: 400 });
  const limit = pageSize(sp.get("limit"));
  const contactId = sp.get("contactId") || undefined;
  // Effective status depends on instalments, so filter after loading; studios have
  // hundreds of invoices at most, and the page is cut after filtering.
  const all = await db.invoice.findMany({
    where: { userId: ctx.user.id, ...(contactId ? { contactId } : {}) },
    include: { installments: true, contact: true },
    orderBy: [{ issueDate: "desc" }, { id: "desc" }],
  });
  const rows = all.map((i) => invoiceOut(i)).filter((r) => {
    if (filter === "ALL") return true;
    if (filter === "OPEN") return ["SENT", "PARTIAL", "OVERDUE"].includes(r.status);
    return r.status === filter;
  });
  const cursor = sp.get("cursor");
  const startAt = cursor ? rows.findIndex((r) => r.id === cursor) + 1 : 0;
  const page = rows.slice(startAt, startAt + limit);
  const nextCursor = startAt + limit < rows.length && page.length ? page[page.length - 1].id : null;
  return NextResponse.json({ invoices: page, nextCursor });
}
