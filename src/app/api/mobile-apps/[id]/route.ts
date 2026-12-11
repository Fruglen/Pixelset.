import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth";
import { APP_COLORS, APP_COVERS, APP_GRIDS, APP_PHOTO_CAP, APP_THEMES, cleanAppLink, socialLink } from "@/lib/mobile-app";

async function owned(id: string) {
  const user = await getCurrentUser();
  if (!user) return null;
  return db.mobileApp.findFirst({ where: { id, userId: user.id } });
}

export async function PATCH(req: NextRequest, { params }: { params: { id: string } }) {
  const app = await owned(params.id);
  if (!app) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const body = await req.json();
  const data: Record<string, unknown> = {};
  if (typeof body.appName === "string" && body.appName.trim()) data.appName = body.appName.trim();
  if (typeof body.accentColor === "string" && /^#[0-9a-fA-F]{6}$/.test(body.accentColor)) data.accentColor = body.accentColor;
  if (typeof body.contactEmail === "string") data.contactEmail = body.contactEmail.trim();
  if (typeof body.contactPhone === "string") data.contactPhone = body.contactPhone.trim();
  if (typeof body.enabled === "boolean") data.enabled = body.enabled;

  // Gallery build 2026-12-11 (A02 to A11): saved look, photo pick, link button, social links, logo.
  const pick = <T extends readonly string[]>(list: T, v: unknown) => (typeof v === "string" && (list as readonly string[]).includes(v) ? v : null);
  const theme = pick(APP_THEMES, body.theme);
  if (theme) data.theme = theme;
  const grid = pick(APP_GRIDS, body.gridLayout);
  if (grid) data.gridLayout = grid;
  const color = pick(APP_COLORS, body.colorMode);
  if (color) data.colorMode = color;
  const cover = pick(APP_COVERS, body.coverStyle);
  if (cover) data.coverStyle = cover;

  if (Array.isArray(body.photoIds)) {
    const ids = Array.from(new Set((body.photoIds as unknown[]).filter((x): x is string => typeof x === "string" && x.length < 60)));
    if (ids.length > APP_PHOTO_CAP) {
      return NextResponse.json({ error: `An app holds up to ${APP_PHOTO_CAP} photos. You picked ${ids.length}.` }, { status: 400 });
    }
    // only photos of this app's own gallery can be picked
    const real = await db.photo.findMany({ where: { id: { in: ids }, collectionId: app.collectionId, deletedAt: null }, select: { id: true } });
    const ok = new Set(real.map((p) => p.id));
    data.photoIds = ids.filter((id) => ok.has(id)).join(",");
  }
  if (typeof body.coverPhotoId === "string") {
    if (!body.coverPhotoId) data.coverPhotoId = "";
    else {
      const p = await db.photo.findFirst({ where: { id: body.coverPhotoId, collectionId: app.collectionId, deletedAt: null }, select: { id: true } });
      if (!p) return NextResponse.json({ error: "That cover photo is not in this gallery." }, { status: 400 });
      data.coverPhotoId = p.id;
    }
  }
  if (typeof body.ctaLabel === "string") data.ctaLabel = body.ctaLabel.trim().slice(0, 40);
  if (typeof body.ctaUrl === "string") {
    const url = cleanAppLink(body.ctaUrl);
    if (body.ctaUrl.trim() && !url) return NextResponse.json({ error: "The button link needs to be a web address, for example https://yourstudio.com" }, { status: 400 });
    data.ctaUrl = url;
  }
  for (const kind of ["instagram", "facebook", "tiktok"] as const) {
    if (typeof body[kind] === "string") {
      const url = socialLink(kind, body[kind]);
      if (body[kind].trim() && !url) return NextResponse.json({ error: `That ${kind} link does not look right. Use your profile name or the full link.` }, { status: 400 });
      data[kind] = url;
    }
  }
  if (typeof body.websiteUrl === "string") {
    const url = cleanAppLink(body.websiteUrl);
    if (body.websiteUrl.trim() && (!url || !/^https?:/.test(url))) return NextResponse.json({ error: "The website needs to be a web address." }, { status: 400 });
    data.websiteUrl = url;
  }
  if (typeof body.showLogo === "boolean") data.showLogo = body.showLogo;

  await db.mobileApp.update({ where: { id: app.id }, data });
  return NextResponse.json({ ok: true });
}

export async function DELETE(_req: NextRequest, { params }: { params: { id: string } }) {
  const app = await owned(params.id);
  if (!app) return NextResponse.json({ error: "Not found" }, { status: 404 });
  await db.mobileAppClient.deleteMany({ where: { appId: app.id } }); // Phase 5B per client installs
  await db.mobileApp.delete({ where: { id: app.id } });
  return NextResponse.json({ ok: true });
}
