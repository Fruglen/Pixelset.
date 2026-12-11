import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { readGalleryAccess, galleryGate } from "@/lib/gallery-auth";
import { namedClientEmails, needsEmailVerification } from "@/lib/gallery-verify";
import { logActivity } from "@/lib/activity";
import { notify } from "@/lib/notify";

// Gallery build 2026-12-11 (G32): a client the photographer named can hide a
// photo from guests. The photographer reviews these under Activities.
export async function POST(req: NextRequest, props: { params: Promise<{ slug: string }> }) {
  const params = await props.params;
  const collection = await db.collection.findUnique({ where: { slug: params.slug } });
  if (!collection) return NextResponse.json({ error: "Not found" }, { status: 404 });
  if (!collection.clientCanHide) return NextResponse.json({ error: "Hiding photos is turned off for this gallery" }, { status: 403 });
  const access = await readGalleryAccess(collection.id);
  if (galleryGate(collection, access)) return NextResponse.json({ error: "Open the gallery first" }, { status: 403 });
  if (!access.email) return NextResponse.json({ error: "Enter your email first" }, { status: 401 });
  const named = await namedClientEmails(collection.id);
  collection.downloadAllowedEmails.split("\n").filter(Boolean).forEach((e) => named.add(e));
  if (!named.has(access.email)) return NextResponse.json({ error: "Only this gallery's client can hide photos" }, { status: 403 });
  if (await needsEmailVerification(collection.id, access)) {
    return NextResponse.json({ error: "Confirm your email first", needsVerification: true }, { status: 403 });
  }
  const body = await req.json().catch(() => ({}));
  const photo = await db.photo.findFirst({ where: { id: String(body.photoId || ""), collectionId: collection.id, deletedAt: null } });
  if (!photo) return NextResponse.json({ error: "Photo not found" }, { status: 404 });
  const hide = body.hidden !== false;
  if (!hide && photo.hiddenByClient && photo.hiddenByClient !== access.email) {
    return NextResponse.json({ error: "Another client hid this photo" }, { status: 403 });
  }
  await db.photo.update({
    where: { id: photo.id },
    data: hide ? { hiddenByClient: access.email, hiddenAt: new Date() } : { hiddenByClient: "", hiddenAt: null },
  });
  await logActivity(collection.id, hide ? "PHOTO_HIDDEN" : "PHOTO_UNHIDDEN", `${photo.filename} ${hide ? "hidden from guests" : "shown to guests again"}`, access.email);
  if (hide) {
    await notify(collection.userId, "SYSTEM", `${access.name || access.email} hid a photo`, `${photo.filename} in ${collection.name}`, `/collections/${collection.id}/activities?view=private`).catch(() => {});
  }
  return NextResponse.json({ ok: true, hidden: hide });
}
