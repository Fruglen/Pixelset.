import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth";
import { computeStats, type ImageStats } from "@/lib/editor/analysis";
import { BUILTIN_STYLES, refineStyle, trainStyle } from "@/lib/editor/style";
import { sanitizeRecipe } from "@/lib/editor/recipe";
import {
  InputError,
  cleanName,
  decodeRgba,
  isId,
  loadPreviewBytes,
  parseIdList,
  parseStyleSamples,
  sanitizeStats,
  styleColumns,
  toStyleData,
} from "@/lib/editor/server";

export const runtime = "nodejs";
export const maxDuration = 300;

// Personal editing styles. A style is learned from the photographer's own
// delivered galleries (measured on the server, one photo at a time at 256 px),
// from reference pictures, or from their edits (measured in the browser and
// sent as stats). Owner only.

const MAX_STYLES = 100;
const GALLERY_SAMPLE_LIMIT = 300;

function fail(e: unknown) {
  if (e instanceof InputError) return NextResponse.json({ error: e.message }, { status: e.status });
  throw e;
}

export async function GET() {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const rows = await db.editorStyle.findMany({ where: { userId: user.id }, orderBy: { createdAt: "desc" } });
  return NextResponse.json({ styles: rows.map(toStyleData), builtin: BUILTIN_STYLES });
}

/** Stats of up to 300 photos from the given galleries, newest and most "finished" first. */
async function galleryStats(userId: string, collectionIds: string[]): Promise<ImageStats[]> {
  const cols = await db.collection.findMany({
    where: { id: { in: collectionIds }, userId, deletedAt: null },
    select: { id: true, status: true },
  });
  if (!cols.length) throw new InputError("Choose at least one of your galleries", 404);
  const published: Record<string, boolean> = {};
  for (const c of cols) published[c.id] = c.status === "PUBLISHED";
  const candidates = await db.photo.findMany({
    where: { collectionId: { in: cols.map((c) => c.id) }, mediaType: "IMAGE" },
    orderBy: { createdAt: "desc" },
    take: 3000,
    select: { id: true, collectionId: true, filename: true, url: true, isExternal: true, mediaType: true, posterUrl: true, isPrivate: true, starred: true },
  });
  if (!candidates.length) throw new InputError("Those galleries have no photos to learn from");
  // Photos that look finished first: in a delivered gallery, visible to the
  // client, saved by an editor ("-edited", "-final"), or starred. Newest first
  // within the same score (the list is already newest first and sort is stable).
  const score = (p: (typeof candidates)[number]) =>
    (published[p.collectionId] ? 4 : 0) +
    (p.isPrivate ? 0 : 2) +
    (/-(edit|edited|final|retouch|retouched)\b|[-_](edit|final)/i.test(p.filename) ? 2 : 0) +
    (p.starred ? 1 : 0);
  const ordered = candidates.map((p, i) => ({ p, i, s: score(p) })).sort((a, b) => b.s - a.s || a.i - b.i);
  const out: ImageStats[] = [];
  for (let k = 0; k < ordered.length && out.length < GALLERY_SAMPLE_LIMIT; k++) {
    // One photo at a time: read, decode at 256 px, measure, let go.
    const bytes = await loadPreviewBytes(ordered[k].p).catch(() => null);
    if (!bytes) continue;
    try {
      const img = await decodeRgba(bytes, 256);
      out.push(computeStats(img));
    } catch {
      // Unreadable file: skip it.
    }
  }
  if (!out.length) throw new InputError("Could not read any photos in those galleries");
  return out;
}

export async function POST(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const body = await req.json().catch(() => null);
  if (!body || typeof body !== "object") return NextResponse.json({ error: "Send JSON" }, { status: 400 });
  try {
    const name = cleanName(body.name);
    if (!name) throw new InputError("Give the style a name");
    const count = await db.editorStyle.count({ where: { userId: user.id } });
    if (count >= MAX_STYLES) throw new InputError(`You can keep up to ${MAX_STYLES} styles. Delete one first.`);
    const source = body.source;
    let style;
    if (source === "gallery") {
      const ids = parseIdList(body.collectionIds, 50, "collectionIds");
      if (!ids.length) throw new InputError("Choose at least one gallery");
      const stats = await galleryStats(user.id, ids);
      style = trainStyle(name, "gallery", stats.map((s) => ({ stats: s })));
    } else if (source === "references" || source === "edits") {
      const samples = parseStyleSamples(body.samples);
      style = trainStyle(name, source, samples);
    } else {
      throw new InputError('source must be "gallery", "references" or "edits"');
    }
    const row = await db.editorStyle.create({ data: { userId: user.id, ...styleColumns({ ...style, name }) } });
    return NextResponse.json({ style: toStyleData(row) });
  } catch (e) {
    return fail(e);
  }
}

export async function PATCH(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const body = await req.json().catch(() => null);
  if (!body || typeof body !== "object") return NextResponse.json({ error: "Send JSON" }, { status: 400 });
  if (!isId(body.id)) return NextResponse.json({ error: "Style not found" }, { status: 404 });
  const row = await db.editorStyle.findFirst({ where: { id: body.id, userId: user.id } });
  if (!row) return NextResponse.json({ error: "Style not found" }, { status: 404 });
  let style = toStyleData(row);
  if (body.name !== undefined) {
    const name = cleanName(body.name);
    if (!name) return NextResponse.json({ error: "Give the style a name" }, { status: 400 });
    style = { ...style, name };
  }
  if (body.refine !== undefined) {
    const r = body.refine && typeof body.refine === "object" ? body.refine : null;
    const stats = sanitizeStats(r?.stats);
    if (!stats) return NextResponse.json({ error: "refine needs the photo's stats" }, { status: 400 });
    const recipe = r?.recipe && typeof r.recipe === "object" ? sanitizeRecipe(r.recipe) : undefined;
    const w = Number(r?.weight);
    style = refineStyle(style, { stats, recipe }, Number.isFinite(w) ? Math.min(10, Math.max(0, w)) : undefined);
    style = { ...style, name: style.name || row.name };
  }
  const saved = await db.editorStyle.update({ where: { id: row.id }, data: styleColumns(style) });
  return NextResponse.json({ style: toStyleData(saved) });
}

export async function DELETE(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const id = req.nextUrl.searchParams.get("id");
  if (!isId(id)) return NextResponse.json({ error: "Style not found" }, { status: 404 });
  const r = await db.editorStyle.deleteMany({ where: { id, userId: user.id } });
  if (!r.count) return NextResponse.json({ error: "Style not found" }, { status: 404 });
  // Photos that pointed at it keep their recipes; they just stop learning.
  await db.editorPhoto.updateMany({ where: { userId: user.id, styleId: id }, data: { styleId: null } });
  return NextResponse.json({ ok: true });
}
