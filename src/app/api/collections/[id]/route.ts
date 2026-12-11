import { NextRequest, NextResponse } from "next/server";
import { normalizeLang } from "@/lib/gallery-i18n";
import { db } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth";
import { hashSecret } from "@/lib/gallery-secrets";
import { slugify, generatePin, endOfDay } from "@/lib/utils";
import { permissionError } from "@/lib/team";
import { hardDeleteCollection } from "@/lib/photo-trash";
import { generateTvCode } from "@/lib/tv-code";
import { openForOwner, sealForOwner } from "@/lib/secret-vault";
import { DOWNLOAD_SIZES } from "@/lib/design";

async function ownedCollection(id: string) {
  const user = await getCurrentUser();
  if (!user) return null;
  const collection = await db.collection.findFirst({ where: { id, userId: user.id } });
  return collection;
}

export async function PATCH(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const collection = await ownedCollection(params.id);
  if (!collection) return NextResponse.json({ error: "Not found" }, { status: 404 });

  const body = await req.json();
  const data: Record<string, unknown> = {};

  if (typeof body.name === "string" && body.name.trim()) data.name = body.name.trim();
  if (typeof body.slug === "string" && body.slug.trim()) {
    const next = slugify(body.slug);
    if (next !== collection.slug) {
      const clash = await db.collection.findUnique({ where: { slug: next } });
      if (clash && clash.id !== collection.id) {
        return NextResponse.json({ error: "That URL is already in use" }, { status: 409 });
      }
      data.slug = next;
    }
  }
  if ("eventDate" in body) {
    data.eventDate = body.eventDate ? new Date(`${body.eventDate}T12:00:00`) : null;
  }
  if (typeof body.status === "string" && ["DRAFT", "PRERELEASE", "PUBLISHED"].includes(body.status)) {
    data.status = body.status;
    if (body.status === "PUBLISHED" && !collection.publishedAt) data.publishedAt = new Date();
  }
  if ("folderId" in body) data.folderId = body.folderId || null;

  // Design
  for (const key of ["coverStyle", "fontPairing", "palette", "gridStyle", "thumbSize", "gridSpacing", "coverVideoUrl", "coverImageUrl", "navStyle", "language"]) {
    if (typeof body[key] === "string") data[key] = body[key];
  }
  // Fix batch 2026-11-20: only supported gallery languages are stored
  if (typeof body.language === "string") data.language = normalizeLang(body.language);
  // Phase 5B gallery switches
  for (const key of ["coverAnimation", "seoIndexing", "showOnHomepage", "clientOnlyDownloads", "emailedDownloadAll", "desktopOnlyZip", "favoritesEnabled", "socialSharing", "campaignOptIn", "galleryAssist", "starred"]) {
    if (typeof body[key] === "boolean") data[key] = body[key];
  }
  if (typeof body.zipPartSize === "number") data.zipPartSize = Math.min(2000, Math.max(10, Math.round(body.zipPartSize)));
  if ("coverPhotoId" in body) data.coverPhotoId = body.coverPhotoId || null;
  if (typeof body.focalX === "number") data.focalX = Math.min(1, Math.max(0, body.focalX));
  if (typeof body.focalY === "number") data.focalY = Math.min(1, Math.max(0, body.focalY));

  // Privacy
  // GLE-123: the dashboard never receives the stored value, so a blank field
  // means "unchanged". Removing the password is an explicit action.
  if (body.clearPassword === true) {
    data.password = "";
    data.passwordEnc = "";
  } else if (typeof body.password === "string" && body.password) {
    data.password = await hashSecret(body.password);
    data.passwordEnc = sealForOwner(body.password);
  }
  for (const key of ["emailRegistration", "watermark", "downloadEnabled", "pinEnabled", "allowSingle", "allowZip", "videoDownloadEnabled", "expiryReminder", "salesEmails"]) {
    if (typeof body[key] === "boolean") data[key] = body[key];
  }

  // Download
  if ("pinUseLimit" in body) data.pinUseLimit = body.pinUseLimit === null ? null : Number(body.pinUseLimit) || null;
  if ("freeDownloadCap" in body) data.freeDownloadCap = body.freeDownloadCap === null ? null : Number(body.freeDownloadCap) || null;
  if (typeof body.downloadSizes === "string" && body.downloadSizes) data.downloadSizes = body.downloadSizes;

  // Auto-generate PIN when enabling and none exists
  const pinTurningOn = data.pinEnabled === true || (collection.pinEnabled && data.pinEnabled !== false);
  // GLE-123: a stored PIN cannot be read back, so a lost one is replaced. The
  // new PIN is returned once, and its use count starts over.
  let newPin = "";
  if (pinTurningOn && (!collection.downloadPin || body.regeneratePin === true)) {
    newPin = generatePin();
    data.downloadPin = await hashSecret(newPin);
    data.downloadPinEnc = sealForOwner(newPin);
    if (collection.downloadPin) data.pinUseCount = 0;
  }

  // Expiry, hides at 11:59pm local on the chosen date
  if ("expiresAt" in body) {
    const owner = await db.user.findUnique({ where: { id: collection.userId }, select: { timezone: true } });
    data.expiresAt = body.expiresAt ? endOfDay(body.expiresAt, owner?.timezone || undefined) : null;
    // A new expiry date re-arms the automated reminder.
    if (String(data.expiresAt) !== String(collection.expiresAt)) data.expiryReminderSentAt = null;
  }
  if (typeof body.expiryReminderDays === "number") data.expiryReminderDays = Math.min(60, Math.max(0, Math.round(body.expiryReminderDays)));

  // ---- Gallery build 2026-12-11 ----
  const hex = (v: unknown) => (typeof v === "string" && (v === "" || /^#[0-9a-fA-F]{6}$/.test(v)) ? v : null);
  for (const key of ["customBg", "customText", "customAccent"]) {
    if (key in body) {
      const v = hex(body[key]);
      if (v === null) return NextResponse.json({ error: "Colours must look like #1a2b3c" }, { status: 400 });
      data[key] = v;
    }
  }
  for (const key of ["showFilenames", "clientCanHide", "pinSingle", "emailSingle", "signupPopup", "expiryReminderIncludePin", "expiryReminderIncludePassword"]) {
    if (typeof body[key] === "boolean") data[key] = body[key];
  }
  const intOrNull = (v: unknown, min: number, max: number) => {
    if (v === null || v === "" || v === undefined) return null;
    const n = Math.round(Number(v));
    return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : null;
  };
  if ("expiryReminderDays2" in body) data.expiryReminderDays2 = intOrNull(body.expiryReminderDays2, 0, 60);
  if ("expiryReminderDays3" in body) data.expiryReminderDays3 = intOrNull(body.expiryReminderDays3, 0, 60);
  if (typeof body.expiryReminderText === "string") data.expiryReminderText = body.expiryReminderText.slice(0, 2000);
  if ("downloadCapTotal" in body) data.downloadCapTotal = intOrNull(body.downloadCapTotal, 1, 1000000);
  if ("favoriteLimit" in body) data.favoriteLimit = intOrNull(body.favoriteLimit, 1, 100000);
  if (typeof body.signupPopupDelay === "number") data.signupPopupDelay = Math.min(300, Math.max(3, Math.round(body.signupPopupDelay)));
  if (typeof body.singleSize === "string") {
    if (body.singleSize !== "" && !DOWNLOAD_SIZES.some((d) => d.id === body.singleSize)) return NextResponse.json({ error: "Unknown download size" }, { status: 400 });
    data.singleSize = body.singleSize;
  }
  if (typeof body.downloadAllowedEmails === "string") {
    const emails = Array.from(new Set(body.downloadAllowedEmails.split(/[\s,;]+/).map((e: string) => e.toLowerCase().trim()).filter((e: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e))));
    data.downloadAllowedEmails = emails.slice(0, 500).join("\n");
  }
  if (typeof body.tags === "string") {
    const tags = Array.from(new Set(body.tags.split(",").map((t: string) => t.trim().replace(/\s+/g, " ").slice(0, 40)).filter(Boolean)));
    data.tags = tags.slice(0, 20).join(",");
  }
  if (typeof body.assistCards === "string") {
    const ok = ["fullscreen", "favorites", "downloads", "store", "share"];
    data.assistCards = body.assistCards.split(",").filter((x: string) => ok.includes(x)).join(",");
  }
  if ("contactId" in body) {
    if (!body.contactId) data.contactId = null;
    else {
      const contact = await db.contact.findFirst({ where: { id: String(body.contactId), userId: collection.userId }, select: { id: true } });
      if (!contact) return NextResponse.json({ error: "That contact was not found" }, { status: 400 });
      data.contactId = contact.id;
    }
  }
  // A new expiry date, or changed reminder days, re-arms every reminder.
  if ("expiresAt" in body || "expiryReminderDays2" in body || "expiryReminderDays3" in body) {
    if ("expiresAt" in body && String(data.expiresAt) !== String(collection.expiresAt)) {
      data.expiryRemindersSent = "";
      data.expiryOwnerNotifiedAt = null;
    }
  }

  // Store + slideshow (Phase 4)
  for (const key of ["storeEnabled", "slideshowEnabled"]) {
    if (typeof body[key] === "boolean") data[key] = body[key];
  }
  if (typeof body.slideshowMusicUrl === "string") data.slideshowMusicUrl = body.slideshowMusicUrl.trim();
  if ("priceSheetId" in body) {
    if (!body.priceSheetId) {
      data.priceSheetId = null;
    } else {
      const sheet = await db.priceSheet.findFirst({
        where: { id: String(body.priceSheetId), userId: collection.userId },
      });
      if (!sheet) return NextResponse.json({ error: "Unknown price sheet" }, { status: 400 });
      data.priceSheetId = sheet.id;
    }
  }

  // GLE-145: Watch on TV pairing code. Only this owner-authenticated route can
  // set it; the value itself is never accepted from the client, only the two
  // actions. A regenerated code replaces the old one, which stops working.
  if (body.clearTvCode === true) {
    data.tvCode = "";
  } else if (body.regenerateTvCode === true) {
    let code = generateTvCode();
    for (let i = 0; i < 5; i++) {
      const clash = await db.collection.findFirst({ where: { tvCode: code }, select: { id: true } });
      if (!clash || clash.id === collection.id) break;
      code = generateTvCode();
    }
    data.tvCode = code;
  }

  const updated = await db.collection.update({ where: { id: collection.id }, data });
  return NextResponse.json({
    ok: true,
    slug: updated.slug,
    downloadPin: newPin,
    hasPassword: !!updated.password,
    hasDownloadPin: !!updated.downloadPin,
    tvCode: updated.tvCode,
    pin: openForOwner(updated.downloadPinEnc),
  });
}

export async function DELETE(_req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const collection = await ownedCollection(params.id);
  if (!collection) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const denied = await permissionError("delete");
  if (denied) return NextResponse.json({ error: denied }, { status: 403 });
  await hardDeleteCollection(collection);
  return NextResponse.json({ ok: true });
}
