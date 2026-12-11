import { NextRequest, NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth";
import { refineStyle, type EditorStyleData } from "@/lib/editor/style";
import {
  InputError,
  MAX_STATE_UPDATES,
  jsonOrNull,
  mergeAnalysis,
  ownedCollection,
  releaseDueDeliveries,
  sanitizeStateUpdate,
  sanitizeStats,
  styleColumns,
  toEditorState,
  toStyleData,
  type StateUpdate,
} from "@/lib/editor/server";

export const runtime = "nodejs";

// Photo editor state per photo: flag, rating, colour label, recipe, analysis,
// style. GET lists a collection's rows; PATCH saves up to 500 changes at once.
// Owner only. Saving a recipe on a photo edited with a personal style teaches
// that style (refineStyle), weighted 3 for reference photos.

export async function GET(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  // Scheduled deliveries whose time has come are published on the next visit,
  // so they go out even when no cron is scheduled.
  await releaseDueDeliveries(user.id).catch(() => null);
  const collection = await ownedCollection(user.id, req.nextUrl.searchParams.get("collectionId"));
  if (!collection) return NextResponse.json({ error: "Collection not found" }, { status: 404 });
  const rows = await db.editorPhoto.findMany({ where: { userId: user.id, collectionId: collection.id } });
  return NextResponse.json({ photos: rows.map(toEditorState) });
}

export async function PATCH(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const body = await req.json().catch(() => null);
  if (!body || typeof body !== "object") return NextResponse.json({ error: "Send JSON" }, { status: 400 });
  const collection = await ownedCollection(user.id, body.collectionId);
  if (!collection) return NextResponse.json({ error: "Collection not found" }, { status: 404 });
  if (!Array.isArray(body.updates)) return NextResponse.json({ error: "updates must be a list" }, { status: 400 });
  if (body.updates.length > MAX_STATE_UPDATES) {
    return NextResponse.json({ error: `Send at most ${MAX_STATE_UPDATES} updates at a time` }, { status: 400 });
  }

  // Validate everything first; later updates for the same photo win.
  const byPhoto: Record<string, StateUpdate> = {};
  try {
    for (const raw of body.updates) {
      const u = sanitizeStateUpdate(raw);
      byPhoto[u.photoId] = { ...(byPhoto[u.photoId] ?? {}), ...u };
    }
  } catch (e) {
    if (e instanceof InputError) return NextResponse.json({ error: e.message }, { status: e.status });
    throw e;
  }
  const ids = Object.keys(byPhoto);
  if (!ids.length) return NextResponse.json({ ok: true, count: 0 });

  // Every photo must be in this collection (which belongs to this user).
  const photos = await db.photo.findMany({ where: { id: { in: ids }, collectionId: collection.id }, select: { id: true } });
  if (photos.length !== ids.length) {
    return NextResponse.json({ error: "Some photos are not in this collection" }, { status: 400 });
  }
  const existing = await db.editorPhoto.findMany({ where: { photoId: { in: ids } } });
  const prevById: Record<string, (typeof existing)[number]> = {};
  for (const row of existing) {
    if (row.userId !== user.id) return NextResponse.json({ error: "Some photos are not in this collection" }, { status: 400 });
    prevById[row.photoId] = row;
  }

  // Personal styles that saved recipes should teach.
  const styleIds: string[] = [];
  for (const id of ids) {
    const u = byPhoto[id];
    if (!u.recipe) continue;
    const sid = u.styleId !== undefined ? u.styleId : prevById[id]?.styleId ?? null;
    if (sid && !styleIds.includes(sid)) styleIds.push(sid);
  }
  const styleRows = styleIds.length ? await db.editorStyle.findMany({ where: { id: { in: styleIds }, userId: user.id } }) : [];
  const styles: Record<string, EditorStyleData> = {};
  for (const row of styleRows) styles[row.id] = toStyleData(row);
  const touchedStyles: string[] = [];

  const now = new Date();
  const ops: Prisma.PrismaPromise<unknown>[] = [];
  for (const id of ids) {
    const u = byPhoto[id];
    const prev = prevById[id];
    const data: Prisma.EditorPhotoUpdateInput = {};
    if (u.flag !== undefined) data.flag = u.flag;
    if (u.rating !== undefined) data.rating = u.rating;
    if (u.label !== undefined) data.label = u.label;
    if (u.inEdit !== undefined) data.inEdit = u.inEdit;
    if (u.reference !== undefined) data.reference = u.reference;
    if (u.styleId !== undefined) data.styleId = u.styleId;
    if (u.recipe !== undefined) {
      data.recipe = jsonOrNull(u.recipe);
      if (u.editedAt === undefined) data.editedAt = u.recipe ? now : null;
    }
    if (u.editedAt !== undefined) data.editedAt = u.editedAt;
    let analysis: Record<string, unknown> | null = prev?.analysis && typeof prev.analysis === "object" ? (prev.analysis as Record<string, unknown>) : null;
    if (u.analysis !== undefined) {
      analysis = mergeAnalysis(prev?.analysis ?? null, u.analysis);
      data.analysis = jsonOrNull(analysis);
    }

    // Learn from this edit.
    const sid = u.styleId !== undefined ? u.styleId : prev?.styleId ?? null;
    if (u.recipe && sid && styles[sid]) {
      const stats = sanitizeStats(analysis?.stats);
      if (stats) {
        const reference = u.reference !== undefined ? u.reference : prev?.reference ?? false;
        try {
          styles[sid] = refineStyle(styles[sid], { stats, recipe: u.recipe }, reference ? 3 : 1);
          if (!touchedStyles.includes(sid)) touchedStyles.push(sid);
        } catch {
          // A style that cannot learn from this sample just stays as it was.
        }
      }
    }

    const create: Prisma.EditorPhotoCreateInput = {
      userId: user.id,
      collectionId: collection.id,
      photoId: id,
      flag: u.flag,
      rating: u.rating,
      label: u.label,
      inEdit: u.inEdit,
      reference: u.reference,
      styleId: u.styleId ?? null,
      recipe: u.recipe ? jsonOrNull(u.recipe) : undefined,
      analysis: u.analysis ? jsonOrNull(analysis) : undefined,
      editedAt: u.editedAt !== undefined ? u.editedAt : u.recipe ? now : null,
    };
    ops.push(db.editorPhoto.upsert({ where: { photoId: id }, create, update: data }));
  }
  for (let i = 0; i < ops.length; i += 50) await db.$transaction(ops.slice(i, i + 50));
  for (const sid of touchedStyles) {
    await db.editorStyle.update({ where: { id: sid }, data: styleColumns(styles[sid]) });
  }
  return NextResponse.json({ ok: true, count: ids.length, refinedStyles: touchedStyles.length });
}
