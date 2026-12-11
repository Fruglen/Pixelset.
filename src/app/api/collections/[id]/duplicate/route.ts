import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth";
import { permissionError } from "@/lib/team";
import { slugify, generatePin } from "@/lib/utils";
import { hashSecret } from "@/lib/gallery-secrets";
import { sealForOwner } from "@/lib/secret-vault";

// Gallery build 2026-12-11 (G83): duplicate a collection. The copy keeps the
// design, privacy and download settings, the sets and the prepared favorite
// lists. Photos, clients, activity and orders are not copied, and the copy
// starts as a draft with its own link and a fresh PIN.
// Body: { name? }
export async function POST(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const denied = await permissionError("upload");
  if (denied) return NextResponse.json({ error: denied }, { status: 403 });
  const src = await db.collection.findFirst({
    where: { id: params.id, userId: user.id, deletedAt: null },
    include: { sets: { orderBy: { order: "asc" } }, favoriteLists: { where: { isPreset: true } } },
  });
  if (!src) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const body = await req.json().catch(() => ({}));
  const name = (typeof body.name === "string" && body.name.trim() ? body.name.trim() : `${src.name} (copy)`).slice(0, 120);
  const base = slugify(name);
  let slug = base;
  let i = 1;
  while (await db.collection.findUnique({ where: { slug } })) slug = `${base}-${++i}`;

  // Everything that is a setting is carried over; everything that is identity,
  // history or a secret is left behind.
  /* eslint-disable @typescript-eslint/no-unused-vars */
  const {
    id,
    slug: _slug,
    name: _name,
    createdAt,
    updatedAt,
    deletedAt,
    publishedAt,
    sets,
    favoriteLists,
    password,
    passwordEnc,
    downloadPin,
    downloadPinEnc,
    pinUseCount,
    coverPhotoId,
    tvCode,
    starred,
    expiresAt,
    expiryReminderSentAt,
    expiryRemindersSent,
    expiryOwnerNotifiedAt,
    status,
    duplicatedFromId,
    ...settings
  } = src;
  /* eslint-enable @typescript-eslint/no-unused-vars */
  const pin = generatePin();
  const copy = await db.collection.create({
    data: {
      ...settings,
      name,
      slug,
      status: "DRAFT",
      duplicatedFromId: src.id,
      downloadPin: await hashSecret(pin),
      downloadPinEnc: sealForOwner(pin),
      sets: {
        create: sets.map((s) => ({ name: s.name, order: s.order, description: s.description, downloadEnabled: s.downloadEnabled })),
      },
      favoriteLists: {
        create: favoriteLists.map((l) => ({ clientEmail: "", name: l.name, isPreset: true, instructions: l.instructions, selectionLimit: l.selectionLimit })),
      },
    },
  });
  return NextResponse.json({ ok: true, id: copy.id, slug: copy.slug, name: copy.name });
}
