import { NextRequest, NextResponse } from "next/server";
import { rm } from "fs/promises";
import { db } from "@/lib/db";
import { tokenUnauthorized, userFromBearer } from "@/lib/api-token";
import { apiError, ownerPhoto, swapPhotoFile } from "@/lib/api-v1";
import { fileToTemp, ingestFile, precheckUpload } from "@/lib/uploads";
import { logActivity } from "@/lib/activity";

export const runtime = "nodejs";

// Republish: PUT (or POST) multipart/form-data with one field named "file".
// The photo keeps its id, its place in the set and its favorites and comments;
// only the picture changes. The new file goes through the same checks as any
// upload (type, size, storage left). If anything fails the old file stays.
async function replace(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const user = await userFromBearer(req);
  if (!user) return tokenUnauthorized();
  const photo = await db.photo.findFirst({ where: { id: params.id, deletedAt: null, collection: { userId: user.id, deletedAt: null } } });
  if (!photo) return apiError("Photo not found", 404);
  if (photo.mediaType === "EMBED") return apiError("A linked video has no file to replace.", 400);
  const ctype = (req.headers.get("content-type") || "").toLowerCase();
  if (!ctype.startsWith("multipart/form-data")) return apiError("Send multipart/form-data with one field named file", 415);
  const form = await req.formData().catch(() => null);
  const files = form ? form.getAll("file").filter((f): f is File => f instanceof File) : [];
  if (files.length !== 1) return apiError("Attach exactly one file field named file", 400);
  const f = files[0];
  if (f.size === 0) return apiError(`${f.name}: the file is empty`, 400);
  const pre = await precheckUpload(user.id, f.name, f.type, f.size);
  if (pre) return apiError(pre, 422);

  let tmp = "";
  try {
    tmp = await fileToTemp(f);
    const out = await ingestFile({ userId: user.id, collectionId: photo.collectionId, setId: photo.setId, tmpPath: tmp, originalName: f.name, mime: f.type });
    if (!out.ok || !out.photoId) return apiError(out.error || "The new file could not be saved", 422);
    const swapped = await swapPhotoFile(photo.id, out.photoId);
    if (!swapped) return apiError("The new file could not replace the old one", 500);
  } catch (e) {
    if (tmp) await rm(tmp, { force: true }).catch(() => {});
    return apiError(`${f.name}: ${e instanceof Error ? e.message : "upload failed"}`, 422);
  }
  const next = await db.photo.findUnique({ where: { id: photo.id } });
  if (!next) return apiError("Photo not found", 404);
  await logActivity(photo.collectionId, "PHOTO_REPLACED", `Replaced ${photo.filename}`, "").catch(() => undefined);
  return NextResponse.json({ ...ownerPhoto(next), collectionId: next.collectionId, replaced: true });
}

export const PUT = replace;
export const POST = replace;
