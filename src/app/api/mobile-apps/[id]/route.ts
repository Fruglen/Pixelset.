import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth";
import { brandFor } from "@/lib/brand";
import { appBaseUrl } from "@/lib/mailer";
import { GALLERY_LIMITS, planFor } from "@/lib/plans";
import { siteRootDomain } from "@/lib/site-domains";
import {
  cnameTargetFromBase,
  domainCandidates,
  isOption,
  validateAppDomain,
  validateCta,
  validatePhotoSelection,
  validateSocial,
} from "@/lib/mobile-app-design";

async function owned(id: string) {
  const user = await getCurrentUser();
  if (!user) return null;
  const app = await db.mobileApp.findFirst({ where: { id, userId: user.id } });
  return app ? { app, user } : null;
}

const bad = (error: string, status = 400) => NextResponse.json({ error }, { status });

export async function PATCH(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const found = await owned(params.id);
  if (!found) return bad("Not found", 404);
  const { app, user } = found;
  const body = await req.json().catch(() => null);
  if (!body || typeof body !== "object" || Array.isArray(body)) return bad("Send the settings as JSON");
  const data: Record<string, unknown> = {};
  if (typeof body.appName === "string" && body.appName.trim()) data.appName = body.appName.trim().slice(0, 80);
  if (typeof body.accentColor === "string" && /^#[0-9a-fA-F]{6}$/.test(body.accentColor)) data.accentColor = body.accentColor;
  if (typeof body.contactEmail === "string") data.contactEmail = body.contactEmail.trim();
  if (typeof body.contactPhone === "string") data.contactPhone = body.contactPhone.trim();
  if (typeof body.enabled === "boolean") data.enabled = body.enabled;

  // A05 layout and theme (A06 cover style uses the same option check)
  for (const k of ["layout", "theme", "fontStyle", "coverStyle"] as const) {
    if (body[k] === undefined) continue;
    if (!isOption(k, body[k])) return bad(`Unknown ${k} option`);
    data[k] = body[k];
  }

  // A02 chosen photos and A06 cover photo: ids must be visible photos of this app's own collection
  if (body.photoIds !== undefined || body.coverPhotoId !== undefined) {
    const photos = await db.photo.findMany({
      where: { collectionId: app.collectionId, deletedAt: null, isPrivate: false },
      select: { id: true },
    });
    const ids = photos.map((p) => p.id);
    if (body.photoIds !== undefined) {
      const sel = validatePhotoSelection(body.photoIds, ids);
      if (!sel.ok) return bad(sel.error);
      data.photoIdsJson = sel.json;
    }
    if (body.coverPhotoId !== undefined) {
      if (typeof body.coverPhotoId !== "string") return bad("Cover photo must be a photo id");
      if (body.coverPhotoId && !ids.includes(body.coverPhotoId)) return bad("That cover photo is not in this gallery");
      data.coverPhotoId = body.coverPhotoId;
    }
  }

  // A09 call to action button
  if (body.ctaLabel !== undefined || body.ctaUrl !== undefined) {
    const cta = validateCta(body.ctaLabel ?? app.ctaLabel, body.ctaUrl ?? app.ctaUrl);
    if (!cta.ok) return bad(cta.error);
    data.ctaLabel = cta.label;
    data.ctaUrl = cta.url;
  }

  // A10 social links
  if (body.social !== undefined) {
    const s = validateSocial(body.social);
    if (!s.ok) return bad(s.error);
    data.socialJson = s.json;
  }

  // A11 logo, branding mark, custom domain
  if (body.logoUrl !== undefined) {
    if (typeof body.logoUrl !== "string") return bad("Logo must be a link");
    const brandLogo = (await brandFor(user.id)).logoUrl;
    // Only the studio logo, this app's own uploaded logo, or none. New files come through /logo.
    if (body.logoUrl && body.logoUrl !== brandLogo && body.logoUrl !== app.logoUrl) return bad("Upload the logo or use your studio logo");
    data.logoUrl = body.logoUrl;
  }
  if (body.showBranding !== undefined || body.customDomain !== undefined) {
    const limits = GALLERY_LIMITS[(await planFor(user.id)).gallery];
    if (body.showBranding !== undefined) {
      if (typeof body.showBranding !== "boolean") return bad("showBranding must be true or false");
      if (!body.showBranding && !limits.removeBranding) return bad("Removing the Made with Pixora mark is part of the paid gallery plans", 403);
      data.showBranding = body.showBranding;
    }
    if (body.customDomain !== undefined) {
      const d = validateAppDomain(body.customDomain, { rootDomain: siteRootDomain(), appHost: cnameTargetFromBase(appBaseUrl()) });
      if (!d.ok) return bad(d.error);
      if (d.domain && !limits.customDomain) return bad("Custom domains for apps are part of the paid gallery plans", 403);
      if (d.domain && d.domain !== app.customDomain) {
        const cands = domainCandidates(d.domain);
        const [otherApp, site, gallery] = await Promise.all([
          db.mobileApp.findFirst({ where: { customDomain: { in: cands }, id: { not: app.id } }, select: { id: true } }),
          db.website.findFirst({ where: { customDomain: { in: cands } }, select: { id: true } }),
          db.user.findFirst({ where: { galleryDomain: { in: cands } }, select: { id: true } }),
        ]);
        if (otherApp || site || gallery) return bad("That domain is already connected to another Pixora app, website or gallery", 409);
      }
      data.customDomain = d.domain;
    }
  }

  await db.mobileApp.update({ where: { id: app.id }, data });
  return NextResponse.json({ ok: true });
}

export async function DELETE(_req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const found = await owned(params.id);
  if (!found) return bad("Not found", 404);
  await db.mobileAppClient.deleteMany({ where: { appId: found.app.id } }); // Phase 5B per client installs
  await db.mobileApp.delete({ where: { id: found.app.id } });
  return NextResponse.json({ ok: true });
}
