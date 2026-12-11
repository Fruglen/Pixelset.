import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { apiUnauthorized, pageSize, studioApiContext } from "@/lib/studio-api";

// Studio build 2026-12-11 (D10): the studio inbox for the phone app, newest first.
// GET /api/v1/studio/inbox?filter=all|unread&kind=&q=&limit=&cursor=
// Mark read or delete with PATCH / DELETE /api/studio/messages/{id}; reply with
// POST /api/studio/messages/send (both accept the app's bearer token).
export async function GET(req: NextRequest) {
  const ctx = await studioApiContext();
  if (!ctx) return apiUnauthorized();
  const sp = req.nextUrl.searchParams;
  const filter = (sp.get("filter") || "all").toLowerCase();
  if (!["all", "unread"].includes(filter)) return NextResponse.json({ error: "filter must be all or unread" }, { status: 400 });
  const kind = (sp.get("kind") || "").toUpperCase();
  const q = (sp.get("q") || "").trim().slice(0, 100);
  const limit = pageSize(sp.get("limit"));
  const cursor = sp.get("cursor");
  const where = {
    userId: ctx.user.id,
    ...(filter === "unread" ? { read: false } : {}),
    ...(kind ? { kind } : {}),
    ...(q
      ? {
          OR: [
            { name: { contains: q, mode: "insensitive" as const } },
            { email: { contains: q, mode: "insensitive" as const } },
            { subject: { contains: q, mode: "insensitive" as const } },
            { body: { contains: q, mode: "insensitive" as const } },
          ],
        }
      : {}),
  };
  if (cursor) {
    const ok = await db.studioMessage.findFirst({ where: { id: cursor, userId: ctx.user.id }, select: { id: true } });
    if (!ok) return NextResponse.json({ error: "That page has expired, start again from the top." }, { status: 400 });
  }
  const [rows, unread] = await Promise.all([
    db.studioMessage.findMany({
      where,
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take: limit + 1,
      ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
    }),
    db.studioMessage.count({ where: { userId: ctx.user.id, read: false } }),
  ]);
  const page = rows.slice(0, limit);
  return NextResponse.json({
    messages: page.map((m) => ({
      id: m.id,
      kind: m.kind,
      name: m.name,
      email: m.email,
      subject: m.subject,
      body: m.body,
      meta: m.meta,
      read: m.read,
      createdAt: m.createdAt.toISOString(),
    })),
    unread,
    nextCursor: rows.length > limit ? page[page.length - 1].id : null,
  });
}
