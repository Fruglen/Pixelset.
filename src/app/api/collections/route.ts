import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth";
import { slugify, generatePassword, generatePin } from "@/lib/utils";
import { PRESET_FIELDS } from "@/lib/design";
import { sealGeneratedSecrets } from "@/lib/gallery-secrets";
import { readGalleryDefaults } from "@/lib/gallery-prefs";
import { sealForOwner } from "@/lib/secret-vault";

export async function POST(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const body = await req.json();
  const name = typeof body.name === "string" ? body.name.trim() : "";
  if (!name) return NextResponse.json({ error: "Name is required" }, { status: 400 });

  let slug = slugify(typeof body.slug === "string" && body.slug.trim() ? body.slug : name);
  // Ensure slug uniqueness
  let candidate = slug;
  let i = 1;
  while (await db.collection.findUnique({ where: { slug: candidate } })) {
    candidate = `${slug}-${++i}`;
  }
  slug = candidate;

  // Apply preset defaults if provided
  let presetData: Record<string, unknown> = {};
  // Run 3 wave C: Preferences > Collection Defaults > Status (stored in the preset).
  let initialStatus = "DRAFT";
  // Phase 5B platform: the account default preset (Gallery settings) applies when none is chosen;
  // presetId "none" opts out explicitly.
  const presetId =
    typeof body.presetId === "string" && body.presetId ? body.presetId : body.presetId === undefined ? user.galleryDefaultPresetId : "";
  if (presetId && presetId !== "none") {
    const preset = await db.preset.findFirst({ where: { id: presetId, userId: user.id } });
    if (preset) {
      try {
        const parsed = JSON.parse(preset.settings) as Record<string, unknown>;
        for (const field of PRESET_FIELDS) {
          if (field in parsed) presetData[field] = parsed[field];
        }
        // A preset's default price sheet only applies while that sheet still exists.
        if (typeof presetData.priceSheetId === "string" && presetData.priceSheetId) {
          const sheet = await db.priceSheet.findFirst({ where: { id: presetData.priceSheetId, userId: user.id }, select: { id: true } });
          if (!sheet) delete presetData.priceSheetId;
        } else delete presetData.priceSheetId;
        if (presetData.pinEnabled) presetData.downloadPin = generatePin();
        // Preset option: a fresh auto-generated gallery password per collection.
        if (parsed.autoPassword === true) presetData.password = generatePassword();
        initialStatus = readGalleryDefaults(parsed).defaultStatus;
      } catch {
        presetData = {};
      }
    }
  }

  // G42: every new collection gets its own 4-digit download PIN, switched on
  // unless the chosen preset turned the PIN off on purpose.
  if (typeof presetData.downloadPin !== "string" || !presetData.downloadPin) presetData.downloadPin = generatePin();
  if (typeof presetData.pinEnabled !== "boolean") presetData.pinEnabled = true;
  const plainSecrets = { password: typeof presetData.password === "string" ? presetData.password : "", pin: String(presetData.downloadPin) };

  // GLE-123: generated secrets are stored hashed and returned this one time.
  const generated = await sealGeneratedSecrets(presetData);
  // Owner-readable copies (see secret-vault.ts).
  presetData.downloadPinEnc = sealForOwner(plainSecrets.pin);
  if (plainSecrets.password) presetData.passwordEnc = sealForOwner(plainSecrets.password);

  const collection = await db.collection.create({
    data: {
      userId: user.id,
      name,
      slug,
      eventDate: body.eventDate ? new Date(`${body.eventDate}T12:00:00`) : null,
      folderId: typeof body.folderId === "string" ? body.folderId : null,
      ...presetData,
      status: initialStatus,
      publishedAt: initialStatus === "PUBLISHED" ? new Date() : null,
      sets: { create: [{ name: "Highlights", order: 0 }] },
    },
    include: { sets: { select: { id: true } } },
  });

  return NextResponse.json({ id: collection.id, slug: collection.slug, setId: collection.sets[0]?.id ?? "", generated });
}
