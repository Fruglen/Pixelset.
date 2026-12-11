import { db } from "@/lib/db";
import { requirePageUser } from "@/lib/auth";
import { absoluteUrl } from "@/lib/mailer";
import { openForOwner } from "@/lib/secret-vault";
import FoldersClient from "./folders-client";

export const dynamic = "force-dynamic";

// Gallery build 2026-12-11 (G77): group collections under one link, with one
// password and a sort order.
export default async function FoldersPage() {
  const user = await requirePageUser();
  const [folders, collections] = await Promise.all([
    db.folder.findMany({ where: { userId: user.id }, orderBy: { name: "asc" } }),
    db.collection.findMany({ where: { userId: user.id, deletedAt: null }, orderBy: { name: "asc" }, select: { id: true, name: true, folderId: true, status: true } }),
  ]);
  return (
    <FoldersClient
      base={absoluteUrl("/folder/")}
      folders={folders.map((f) => ({ id: f.id, name: f.name, slug: f.slug, isPublic: f.isPublic, password: openForOwner(f.password), sortBy: f.sortBy, showOnHomepage: f.showOnHomepage }))}
      collections={collections}
    />
  );
}
