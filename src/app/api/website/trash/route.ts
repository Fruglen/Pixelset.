import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth";
import { permissionError } from "@/lib/team";
import { listTrash, restoreBlock, restorePage } from "@/lib/site-trash";

// Website batch 2 (W65): trash bin. GET lists deleted pages and blocks;
// POST { action: "restore" | "delete" | "empty", kind: "page" | "block", id }.
async function own() {
  const user = await getCurrentUser();
  if (!user) return null;
  return db.website.findUnique({ where: { userId: user.id } });
}

export async function GET() {
  const website = await own();
  if (!website) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  return NextResponse.json(await listTrash(website.id));
}

export async function POST(req: NextRequest) {
  const website = await own();
  if (!website) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const body = await req.json().catch(() => ({}));
  const action = String(body.action ?? "");
  const kind = String(body.kind ?? "");
  const id = String(body.id ?? "");

  if (action === "restore") {
    if (kind === "page") {
      const res = await restorePage(website.id, id);
      if ("error" in res) return NextResponse.json({ error: res.error }, { status: 400 });
      return NextResponse.json({ ok: true, pageId: res.page.id, slug: res.page.slug });
    }
    if (kind === "block") {
      const res = await restoreBlock(website.id, id);
      if ("error" in res) return NextResponse.json({ error: res.error }, { status: 400 });
      return NextResponse.json({ ok: true, pageId: res.pageId });
    }
    return NextResponse.json({ error: "Unknown item" }, { status: 400 });
  }

  if (action === "delete" || action === "empty") {
    const denied = await permissionError("delete");
    if (denied) return NextResponse.json({ error: denied }, { status: 403 });
    if (action === "empty") {
      await db.siteTrashItem.deleteMany({ where: { websiteId: website.id } });
      const res = await db.sitePage.deleteMany({ where: { websiteId: website.id, deletedAt: { not: null } } });
      return NextResponse.json({ ok: true, pages: res.count });
    }
    if (kind === "page") {
      const res = await db.sitePage.deleteMany({ where: { id, websiteId: website.id, deletedAt: { not: null } } });
      if (!res.count) return NextResponse.json({ error: "That page is not in the trash" }, { status: 404 });
      return NextResponse.json({ ok: true });
    }
    if (kind === "block") {
      const res = await db.siteTrashItem.deleteMany({ where: { id, websiteId: website.id } });
      if (!res.count) return NextResponse.json({ error: "That block is not in the trash" }, { status: 404 });
      return NextResponse.json({ ok: true });
    }
  }
  return NextResponse.json({ error: "Unknown action" }, { status: 400 });
}
