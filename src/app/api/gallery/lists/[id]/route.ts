import { NextRequest, NextResponse } from "next/server";
import { randomBytes } from "crypto";
import { db } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth";
import { ownsFavoriteList, readGalleryAccess } from "@/lib/gallery-auth";
import { logActivity } from "@/lib/activity";

// Gallery build 2026-12-11 (G56, G57, G58, G61): rename a favorite list,
// create its share link, and (photographer only) set its limit and instructions.

async function load(id: string) {
  const list = await db.favoriteList.findUnique({ where: { id }, include: { collection: { select: { id: true, userId: true, slug: true } } } });
  if (!list) return null;
  const user = await getCurrentUser();
  const isOwner = !!user && user.id === list.collection.userId;
  return { list, isOwner };
}

export async function PATCH(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const found = await load(params.id);
  if (!found) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const { list, isOwner } = found;
  const access = await readGalleryAccess(list.collectionId);
  if (!isOwner && (list.isPreset || !ownsFavoriteList(list, access))) {
    return NextResponse.json(
      { error: "This list belongs to another client", needsVerification: !!access.email && access.email === list.clientEmail },
      { status: 403 }
    );
  }
  const body = await req.json().catch(() => ({}));
  const data: Record<string, unknown> = {};
  if (typeof body.name === "string") {
    const name = body.name.trim().slice(0, 80);
    if (!name) return NextResponse.json({ error: "Give the list a name" }, { status: 400 });
    data.name = name;
  }
  if (isOwner) {
    if (typeof body.instructions === "string") data.instructions = body.instructions.trim().slice(0, 1000);
    if ("selectionLimit" in body) {
      const n = body.selectionLimit === null || body.selectionLimit === "" ? null : Math.round(Number(body.selectionLimit));
      data.selectionLimit = n && n > 0 ? Math.min(100000, n) : null;
    }
  }
  let shareToken = list.shareToken ?? "";
  if (body.share === true && !list.isPreset && !shareToken) {
    shareToken = randomBytes(12).toString("base64url");
    data.shareToken = shareToken;
  }
  if (body.share === false) {
    data.shareToken = null;
    shareToken = "";
  }
  if (Object.keys(data).length > 0) await db.favoriteList.update({ where: { id: list.id }, data });
  if (typeof data.name === "string" && data.name !== list.name && !list.isPreset) {
    await logActivity(list.collectionId, "LIST_RENAMED", `Favorite list “${list.name}” renamed to “${data.name}”`, isOwner ? "" : access.email);
  }
  return NextResponse.json({
    ok: true,
    name: (data.name as string) ?? list.name,
    shareToken,
    sharePath: shareToken ? `/g/${list.collection.slug}?list=${shareToken}` : "",
  });
}

/** Photographer only: remove a list they prepared (or any list). */
export async function DELETE(_req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const found = await load(params.id);
  if (!found) return NextResponse.json({ error: "Not found" }, { status: 404 });
  if (!found.isOwner) return NextResponse.json({ error: "Only the photographer can delete a list" }, { status: 403 });
  await db.favoriteList.delete({ where: { id: found.list.id } });
  return NextResponse.json({ ok: true });
}
