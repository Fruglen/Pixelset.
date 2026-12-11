import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { readGalleryAccess, withOwnedList, writeGalleryAccess } from "@/lib/gallery-auth";
import { needsEmailVerification } from "@/lib/gallery-verify";
import { logActivity } from "@/lib/activity";
import { upsertContact } from "@/lib/contact-sync";

export async function POST(req: NextRequest, props: { params: Promise<{ slug: string }> }) {
  const params = await props.params;
  const collection = await db.collection.findUnique({ where: { slug: params.slug } });
  if (!collection) return NextResponse.json({ error: "Not found" }, { status: 404 });
  if (!collection.favoritesEnabled) {
    return NextResponse.json({ error: "Favorites are turned off for this gallery" }, { status: 403 });
  }
  const access = await readGalleryAccess(collection.id);
  if (!access.email) {
    return NextResponse.json({ error: "Identify yourself first (email required)" }, { status: 401 });
  }
  // GLE-122: nobody adds lists under a client's address without proving it.
  if (await needsEmailVerification(collection.id, access)) {
    return NextResponse.json({ error: "Confirm your email to use these favorites", needsVerification: true }, { status: 403 });
  }
  const body = await req.json();
  let name = typeof body.name === "string" && body.name.trim() ? body.name.trim().slice(0, 80) : "My Favorites";
  // G58: the photographer's limit wins. A client can only make a list stricter.
  const asked = body.selectionLimit === null || body.selectionLimit === undefined ? null : Math.round(Number(body.selectionLimit)) || null;
  let selectionLimit = collection.favoriteLimit ?? asked;
  if (collection.favoriteLimit && asked && asked > 0) selectionLimit = Math.min(asked, collection.favoriteLimit);
  // G57: start a copy of a list the photographer prepared.
  let instructions = "";
  let presetId = "";
  if (typeof body.presetId === "string" && body.presetId) {
    const preset = await db.favoriteList.findFirst({ where: { id: body.presetId, collectionId: collection.id, isPreset: true } });
    if (!preset) return NextResponse.json({ error: "That list is no longer offered" }, { status: 404 });
    const mine = await db.favoriteList.findFirst({ where: { collectionId: collection.id, clientEmail: access.email, presetId: preset.id } });
    if (mine) {
      await writeGalleryAccess(collection.id, withOwnedList(access, mine.id));
      return NextResponse.json({ id: mine.id, name: mine.name, instructions: mine.instructions, selectionLimit: mine.selectionLimit, existing: true });
    }
    name = preset.name;
    instructions = preset.instructions;
    selectionLimit = preset.selectionLimit ?? collection.favoriteLimit ?? null;
    presetId = preset.id;
  }

  const list = await db.favoriteList.create({
    data: {
      collectionId: collection.id,
      clientEmail: access.email,
      clientName: access.name,
      name,
      selectionLimit,
      instructions,
      presetId,
    },
  });
  await writeGalleryAccess(collection.id, withOwnedList(access, list.id));
  await upsertContact(collection.userId, access.email, access.name, "GALLERY", { tag: "gallery client", makeClient: true });
  await logActivity(collection.id, "LIST_CREATED", `Favorite list “${name}” created`, access.email);
  return NextResponse.json({ id: list.id, name: list.name, instructions: list.instructions, selectionLimit: list.selectionLimit });
}
