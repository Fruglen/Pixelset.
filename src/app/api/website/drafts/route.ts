import { NextRequest, NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { permissionError } from "@/lib/team";
import { DraftError, deleteDraft, listDrafts, publishDraft, renameDraft, saveDraftAs, saveIntoActive, switchToDraft } from "@/lib/site-drafts";
import { draftStatus } from "@/lib/site-publish";

// Website batch 2 (W15): named draft versions of the website.
async function own() {
  const user = await getCurrentUser();
  if (!user) return null;
  return db.website.findUnique({ where: { userId: user.id } });
}

export async function GET() {
  const website = await own();
  if (!website) return NextResponse.json({ error: "No website" }, { status: 404 });
  return NextResponse.json(await listDrafts(website.id));
}

// POST { action: "save" (name) | "update" | "switch" (id) | "publish" (id) | "rename" (id, name) | "delete" (id) }
export async function POST(req: NextRequest) {
  const website = await own();
  if (!website) return NextResponse.json({ error: "No website" }, { status: 404 });
  const body = await req.json().catch(() => ({}));
  const id = typeof body.id === "string" ? body.id : "";
  try {
    switch (body.action) {
      case "save":
        await saveDraftAs(website.id, body.name);
        break;
      case "update":
        await saveIntoActive(website.id);
        break;
      case "switch":
        await switchToDraft(website.id, id);
        break;
      case "publish":
        await publishDraft(website.id, id);
        break;
      case "rename":
        await renameDraft(website.id, id, body.name);
        break;
      case "delete": {
        const denied = await permissionError("delete");
        if (denied) return NextResponse.json({ error: denied }, { status: 403 });
        await deleteDraft(website.id, id);
        break;
      }
      default:
        return NextResponse.json({ error: "Unknown action" }, { status: 400 });
    }
  } catch (e) {
    if (e instanceof DraftError) return NextResponse.json({ error: e.message }, { status: 400 });
    throw e;
  }
  return NextResponse.json({ ok: true, ...(await listDrafts(website.id)), status: await draftStatus(website.id) });
}
