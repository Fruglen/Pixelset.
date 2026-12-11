import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth";
import { slugify } from "@/lib/utils";
import { randomBytes } from "crypto";
import { sealForOwner } from "@/lib/secret-vault";
import { friendlyPassword } from "@/lib/home-access";

export async function PATCH(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const folder = await db.folder.findFirst({ where: { id: params.id, userId: user.id } });
  if (!folder) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const body = await req.json();
  const data: Record<string, unknown> = {};
  if (typeof body.name === "string" && body.name.trim()) data.name = body.name.trim();
  // One share link for the whole folder: turning sharing on mints the public
  // slug (kept stable afterwards); the public page lives at /folder/<slug>
  // and lists the folder's published collections.
  if (typeof body.isPublic === "boolean") {
    data.isPublic = body.isPublic;
    if (body.isPublic && !folder.slug) {
      let slug = slugify(folder.name) || "folder";
      let candidate = slug;
      let i = 1;
      while (await db.folder.findUnique({ where: { slug: candidate } })) {
        candidate = `${slug}-${++i}`;
      }
      data.slug = candidate;
    }
  }
  // Gallery build 2026-12-11 (G77, G99): folder password, sort order, homepage visibility.
  let password: string | undefined;
  if (body.clearPassword === true) {
    data.password = "";
    password = "";
  } else if (body.generatePassword === true) {
    password = friendlyPassword(randomBytes(8));
    data.password = sealForOwner(password);
  } else if (typeof body.password === "string" && body.password.trim()) {
    const typed: string = body.password.trim().slice(0, 80);
    if (typed.length < 4) return NextResponse.json({ error: "Use at least 4 characters for the password" }, { status: 400 });
    password = typed;
    data.password = sealForOwner(typed);
  }
  if (body.sortBy === "name" || body.sortBy === "date") data.sortBy = body.sortBy;
  if (typeof body.showOnHomepage === "boolean") data.showOnHomepage = body.showOnHomepage;
  // Move collections in or out of this folder.
  if (Array.isArray(body.addCollectionIds)) {
    await db.collection.updateMany({ where: { id: { in: body.addCollectionIds.map(String) }, userId: user.id }, data: { folderId: folder.id } });
  }
  if (Array.isArray(body.removeCollectionIds)) {
    await db.collection.updateMany({ where: { id: { in: body.removeCollectionIds.map(String) }, userId: user.id, folderId: folder.id }, data: { folderId: null } });
  }
  if (Object.keys(data).length > 0) {
    await db.folder.update({ where: { id: folder.id }, data });
  }
  const fresh = await db.folder.findUnique({ where: { id: folder.id } });
  return NextResponse.json({ ok: true, slug: fresh?.slug ?? null, isPublic: fresh?.isPublic ?? false, hasPassword: !!fresh?.password, ...(password !== undefined ? { password } : {}) });
}

export async function DELETE(_req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const folder = await db.folder.findFirst({ where: { id: params.id, userId: user.id } });
  if (!folder) return NextResponse.json({ error: "Not found" }, { status: 404 });
  await db.folder.delete({ where: { id: folder.id } });
  return NextResponse.json({ ok: true });
}
