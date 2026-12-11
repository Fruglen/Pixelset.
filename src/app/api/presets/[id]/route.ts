import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth";
import { PRESET_FIELDS } from "@/lib/design";
import { sanitizeGalleryDefaults } from "@/lib/gallery-prefs";

export async function PATCH(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const preset = await db.preset.findFirst({ where: { id: params.id, userId: user.id } });
  if (!preset) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const body = await req.json();
  const data: Record<string, unknown> = {};
  if (typeof body.name === "string" && body.name.trim()) data.name = body.name.trim();
  // Preset option: auto-generate a fresh gallery password for every
  // collection the preset is applied to (stored inside the settings JSON).
  let settings: Record<string, unknown> = {};
  try {
    settings = JSON.parse(preset.settings) as Record<string, unknown>;
  } catch {
    settings = {};
  }
  // GLE-211: Preferences tab edits the default preset's collection defaults.
  if (body.settings && typeof body.settings === "object") {
    for (const field of PRESET_FIELDS) {
      if (field in body.settings) settings[field] = body.settings[field];
    }
    data.settings = JSON.stringify(settings);
  }
  // Run 3 wave C: Preferences > default Status / Collection Sort / Photo Sort.
  const galleryDefaults = sanitizeGalleryDefaults(body.galleryDefaults);
  if (Object.keys(galleryDefaults).length > 0) {
    Object.assign(settings, galleryDefaults);
    data.settings = JSON.stringify(settings);
  }
  if (typeof body.autoPassword === "boolean") {
    if (body.autoPassword) settings.autoPassword = true;
    else delete settings.autoPassword;
    data.settings = JSON.stringify(settings);
  }
  if (Object.keys(data).length > 0) {
    await db.preset.update({ where: { id: preset.id }, data });
  }
  return NextResponse.json({ ok: true });
}

export async function DELETE(_req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const preset = await db.preset.findFirst({ where: { id: params.id, userId: user.id } });
  if (!preset) return NextResponse.json({ error: "Not found" }, { status: 404 });
  await db.preset.delete({ where: { id: preset.id } });
  return NextResponse.json({ ok: true });
}
