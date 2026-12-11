import { NextRequest, NextResponse } from "next/server";
import path from "path";
import { mkdir, rm } from "fs/promises";
import { randomBytes } from "crypto";
import { db } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth";
import { makeVideoPosterAt } from "@/lib/media";
import { b2Enabled, deleteStored, keyFromStoredUrl, presignGet, putFile, saveStoredBuffer, storedUrlFor } from "@/lib/storage";

export const runtime = "nodejs";

// Gallery build 2026-12-11 (G13): the photographer picks the frame used as a
// film's thumbnail. Body: { time: seconds }.
export async function POST(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const photo = await db.photo.findFirst({ where: { id: params.id, collection: { userId: user.id } } });
  if (!photo) return NextResponse.json({ error: "Not found" }, { status: 404 });
  if (photo.mediaType !== "VIDEO") return NextResponse.json({ error: "Only films have a thumbnail frame" }, { status: 400 });
  // G13 (more): the photographer uploads any still (a hero photo, a title card) as the thumbnail.
  if ((req.headers.get("content-type") || "").startsWith("multipart/form-data")) {
    const form = await req.formData().catch(() => null);
    const file = form?.get("image");
    if (!file || typeof file === "string") return NextResponse.json({ error: "Choose an image first" }, { status: 400 });
    if (file.size > 15 * 1024 * 1024) return NextResponse.json({ error: "That image is over 15 MB" }, { status: 400 });
    let jpeg: Buffer;
    try {
      const sharp = (await import("sharp")).default;
      jpeg = await sharp(Buffer.from(await file.arrayBuffer()))
        .rotate()
        .resize({ width: 2048, height: 2048, fit: "inside", withoutEnlargement: true })
        .jpeg({ quality: 86 })
        .toBuffer();
    } catch {
      return NextResponse.json({ error: "That file is not an image we can read. Try a JPEG or PNG." }, { status: 400 });
    }
    const posterUrl = await saveStoredBuffer(`uploads/${photo.collectionId}/${photo.id}-poster-${randomBytes(4).toString("hex")}.jpg`, jpeg, "image/jpeg");
    const old = photo.posterUrl;
    await db.photo.update({ where: { id: photo.id }, data: { posterUrl, posterTime: null } });
    if (old && old !== posterUrl) {
      if (old.startsWith("/uploads/")) await rm(path.join(process.cwd(), "public", old), { force: true }).catch(() => {});
      else await deleteStored(old).catch(() => {});
    }
    return NextResponse.json({ ok: true, posterUrl, posterTime: null });
  }
  const body = await req.json().catch(() => ({}));
  const time = Number(body.time);
  if (!Number.isFinite(time) || time < 0) return NextResponse.json({ error: "Pick a moment in the film first" }, { status: 400 });
  const max = photo.durationSec ? Math.max(0, photo.durationSec - 0.1) : time;
  const at = Math.min(time, max);

  const stamp = randomBytes(4).toString("hex");
  let posterUrl = "";
  if (photo.url.startsWith("/uploads/")) {
    const src = path.join(process.cwd(), "public", photo.url);
    const name = `${path.basename(photo.url).replace(/\.[^.]+$/, "")}-poster-${stamp}.jpg`;
    const out = path.join(path.dirname(src), name);
    if (!(await makeVideoPosterAt(src, out, at))) return NextResponse.json({ error: "Could not read that frame. Try another moment." }, { status: 422 });
    posterUrl = `${path.posix.dirname(photo.url)}/${name}`;
  } else if (b2Enabled() && keyFromStoredUrl(photo.url)) {
    const key = keyFromStoredUrl(photo.url)!;
    const tmp = path.join(process.cwd(), ".uploads-tmp", `${randomBytes(8).toString("hex")}-poster.jpg`);
    await mkdir(path.dirname(tmp), { recursive: true });
    const ok = await makeVideoPosterAt(await presignGet(key, 900), tmp, at);
    if (!ok) {
      await rm(tmp, { force: true });
      return NextResponse.json({ error: "Could not read that frame. Try another moment." }, { status: 422 });
    }
    const posterKey = `${key.replace(/\.[^.]+$/, "")}-poster-${stamp}.jpg`;
    await putFile(posterKey, tmp);
    await rm(tmp, { force: true });
    posterUrl = storedUrlFor(posterKey);
  } else {
    return NextResponse.json({ error: "This film is hosted elsewhere, so its thumbnail cannot be changed here" }, { status: 400 });
  }
  const old = photo.posterUrl;
  await db.photo.update({ where: { id: photo.id }, data: { posterUrl, posterTime: at } });
  if (old && old !== posterUrl) {
    if (old.startsWith("/uploads/")) await rm(path.join(process.cwd(), "public", old), { force: true }).catch(() => {});
    else await deleteStored(old).catch(() => {});
  }
  return NextResponse.json({ ok: true, posterUrl, posterTime: at });
}
