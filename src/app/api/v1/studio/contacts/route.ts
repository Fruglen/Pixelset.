import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { apiUnauthorized, pageSize, studioApiContext } from "@/lib/studio-api";

// Studio build 2026-12-11 (D11): the client list for the phone app, A to Z.
// GET /api/v1/studio/contacts?q=&state=LEAD|CLIENT&limit=&cursor=
// Add a client with POST /api/studio/contacts (accepts the app's bearer token).
export async function GET(req: NextRequest) {
  const ctx = await studioApiContext();
  if (!ctx) return apiUnauthorized();
  const sp = req.nextUrl.searchParams;
  const q = (sp.get("q") || "").trim().slice(0, 100);
  const state = (sp.get("state") || "").toUpperCase();
  if (state && !["LEAD", "CLIENT"].includes(state)) return NextResponse.json({ error: "state must be LEAD or CLIENT" }, { status: 400 });
  const limit = pageSize(sp.get("limit"), 50, 200);
  const cursor = sp.get("cursor");
  if (cursor) {
    const ok = await db.contact.findFirst({ where: { id: cursor, userId: ctx.user.id }, select: { id: true } });
    if (!ok) return NextResponse.json({ error: "That page has expired, start again from the top." }, { status: 400 });
  }
  const rows = await db.contact.findMany({
    where: {
      userId: ctx.user.id,
      ...(state ? { state } : {}),
      ...(q
        ? {
            OR: [
              { name: { contains: q, mode: "insensitive" as const } },
              { email: { contains: q, mode: "insensitive" as const } },
              { phone: { contains: q } },
              { company: { contains: q, mode: "insensitive" as const } },
            ],
          }
        : {}),
    },
    orderBy: [{ name: "asc" }, { id: "asc" }],
    take: limit + 1,
    ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
    include: { _count: { select: { bookings: true, invoices: true } } },
  });
  const page = rows.slice(0, limit);
  return NextResponse.json({
    contacts: page.map((c) => ({
      id: c.id,
      name: c.name,
      email: c.email,
      phone: c.phone,
      company: c.company,
      state: c.state,
      tags: c.tags ? c.tags.split(",").map((t) => t.trim()).filter(Boolean) : [],
      bookings: c._count.bookings,
      invoices: c._count.invoices,
    })),
    nextCursor: rows.length > limit ? page[page.length - 1].id : null,
  });
}
