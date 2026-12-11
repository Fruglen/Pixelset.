import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { getCurrentSession, getCurrentUser, hashPassword, verifyPassword } from "@/lib/auth";
import { permissionError } from "@/lib/team";

export async function PATCH(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const denied = await permissionError("settings");
  if (denied) return NextResponse.json({ error: denied }, { status: 403 });
  const body = await req.json();
  const data: Record<string, unknown> = {};
  if (typeof body.name === "string" && body.name.trim()) data.name = body.name.trim();
  if (typeof body.businessName === "string") data.businessName = body.businessName.trim();
  if (typeof body.watermarkText === "string") data.watermarkText = body.watermarkText.trim();
  if (typeof body.mailFrom === "string") data.mailFrom = body.mailFrom.trim();
  if (typeof body.marketingWebsite === "string") data.marketingWebsite = body.marketingWebsite.trim().slice(0, 300);
  if (typeof body.marketingUnsubscribeMsg === "string") data.marketingUnsubscribeMsg = body.marketingUnsubscribeMsg.trim().slice(0, 2000);
  if (body.removeFavicon === true) data.galleryFaviconUrl = "";
  // Phase 5B account level gallery settings
  if (typeof body.timezone === "string" && body.timezone) {
    try {
      new Intl.DateTimeFormat("en-US", { timeZone: body.timezone });
      data.timezone = body.timezone;
    } catch {
      return NextResponse.json({ error: "Unknown timezone" }, { status: 400 });
    }
  }
  if (typeof body.locale === "string" && ["auto", "en", "es", "pt", "fr"].includes(body.locale)) data.locale = body.locale;
  if (typeof body.galleryGaId === "string") {
    const ga = body.galleryGaId.trim();
    if (ga && !/^(G|UA)-[A-Z0-9-]{4,}$/i.test(ga)) return NextResponse.json({ error: "Google Analytics ID looks like G-XXXXXXX" }, { status: 400 });
    data.galleryGaId = ga;
  }
  // Run 3 wave C: Client Gallery > Integrations > Facebook Pixel
  if (typeof body.galleryFbPixelId === "string") {
    const px = body.galleryFbPixelId.trim();
    if (px && !/^\d{6,20}$/.test(px)) return NextResponse.json({ error: "Facebook Pixel ID is a number, like 123456789012345" }, { status: 400 });
    data.galleryFbPixelId = px;
  }
  if (body.onboarded === true) data.onboardedAt = new Date(); // Phase 5B: first run wizard finished
  if (typeof body.galleryHomeTitle === "string") data.galleryHomeTitle = body.galleryHomeTitle.trim();
  // Phase 5B platform: account default preset for new collections
  if (typeof body.galleryDefaultPresetId === "string") {
    if (body.galleryDefaultPresetId) {
      const preset = await db.preset.findFirst({ where: { id: body.galleryDefaultPresetId, userId: user.id } });
      if (!preset) return NextResponse.json({ error: "Preset not found" }, { status: 400 });
    }
    data.galleryDefaultPresetId = body.galleryDefaultPresetId;
  }
  if ("galleryHomeSlug" in body) {
    const raw = typeof body.galleryHomeSlug === "string" ? body.galleryHomeSlug : "";
    const slug = raw.toLowerCase().trim().replace(/[^a-z0-9-]+/g, "-").replace(/^-+|-+$/g, "");
    if (slug) {
      const clash = await db.user.findFirst({ where: { galleryHomeSlug: slug, NOT: { id: user.id } } });
      if (clash) return NextResponse.json({ error: "That homepage address is taken" }, { status: 409 });
    }
    data.galleryHomeSlug = slug || null;
  }
  // Phase 5B platform: preview rendition size and JPEG quality
  if (typeof body.previewSize === "number") {
    if (![1024, 1600, 2048, 2560, 3200].includes(body.previewSize)) return NextResponse.json({ error: "Unknown preview size" }, { status: 400 });
    data.previewSize = body.previewSize;
  }
  if (typeof body.previewQuality === "number") data.previewQuality = Math.min(95, Math.max(60, Math.round(body.previewQuality)));
  if (typeof body.watermarkMode === "string" && ["text", "image"].includes(body.watermarkMode)) data.watermarkMode = body.watermarkMode;
  if (typeof body.watermarkPosition === "string") data.watermarkPosition = body.watermarkPosition;
  if (typeof body.watermarkOpacity === "number") data.watermarkOpacity = Math.min(100, Math.max(5, Math.round(body.watermarkOpacity)));
  if (typeof body.watermarkScale === "number") data.watermarkScale = Math.min(90, Math.max(5, Math.round(body.watermarkScale)));
  if (typeof body.watermarkSizes === "string") {
    data.watermarkSizes = body.watermarkSizes
      .split(",")
      .filter((x: string) => ["high3600", "web2048", "web1024", "web640"].includes(x))
      .join(",");
  }

  if (typeof body.newPassword === "string" && body.newPassword) {
    if (typeof body.currentPassword !== "string" || !verifyPassword(body.currentPassword, user.passwordHash)) {
      return NextResponse.json({ error: "Current password is incorrect" }, { status: 400 });
    }
    if (body.newPassword.length < 8) {
      return NextResponse.json({ error: "New password must be at least 8 characters" }, { status: 400 });
    }
    data.passwordHash = hashPassword(body.newPassword);
    // GLE-123 (M8): a new password ends every other session on this login, in
    // the same transaction, so a stolen session cannot outlive the change.
    const current = await getCurrentSession();
    await db.$transaction([
      db.user.update({ where: { id: user.id }, data }),
      db.session.deleteMany({ where: { userId: user.id, NOT: current ? { id: current.id } : undefined } }),
    ]);
    return NextResponse.json({ ok: true });
  }

  await db.user.update({ where: { id: user.id }, data });
  return NextResponse.json({ ok: true });
}

// Plans build 2026-12-11 (P21): delete my account, for good. Owner only; the
// password is asked again, plus the two-step code when that is switched on.
export async function DELETE(req: NextRequest) {
  const session = await getCurrentSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const login = await db.user.findUnique({ where: { id: session.userId } });
  if (!login) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (login.teamOwnerId || session.role !== "OWNER") {
    return NextResponse.json({ error: "Only the account owner can delete the account." }, { status: 403 });
  }
  const { clearFailures, rateLimitKey, recordFailure, retryAfterSeconds, tooManyAttempts } = await import("@/lib/rate-limit");
  const key = rateLimitKey("delete-account", req.headers, login.id);
  const wait = retryAfterSeconds(key);
  if (wait > 0) return tooManyAttempts(wait);
  const body = await req.json().catch(() => ({}));
  if (typeof body.confirm !== "string" || body.confirm.trim().toLowerCase() !== login.email.toLowerCase()) {
    return NextResponse.json({ error: "Type your account email address exactly to confirm." }, { status: 400 });
  }
  if (typeof body.password !== "string" || !verifyPassword(body.password, login.passwordHash)) {
    recordFailure(key);
    return NextResponse.json({ error: "That password is not right. Nothing was deleted." }, { status: 403 });
  }
  if (login.totpEnabledAt) {
    const { checkSecondStep } = await import("@/lib/totp");
    const proof = await checkSecondStep(login.id, typeof body.code === "string" ? body.code : "");
    if (!proof.ok) {
      recordFailure(key);
      return NextResponse.json({ error: "Enter the newest code from your authenticator app, or a recovery code. Nothing was deleted.", needsCode: true }, { status: 403 });
    }
  }
  clearFailures(key);
  const { deleteAccount } = await import("@/lib/account-delete");
  const out = await deleteAccount(login.id);
  if (!out.ok) return NextResponse.json({ error: out.error }, { status: 409 });
  const { cookies } = await import("next/headers");
  const { SESSION_COOKIE } = await import("@/lib/auth");
  (await cookies()).delete(SESSION_COOKIE);
  return NextResponse.json({ ok: true, galleries: out.galleries, planCancelled: out.planCancelled });
}
