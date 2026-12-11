import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth";
import { permissionError } from "@/lib/team";
import { GALLERY_LIMITS, planFor } from "@/lib/plans";
import { absoluteUrl, deliveryNote, sendMail, resendConnected } from "@/lib/mailer";
import { openForOwner } from "@/lib/secret-vault";
import { bulkShareEmail } from "@/lib/gallery-share";
import { logActivity } from "@/lib/activity";

export const runtime = "nodejs";

const abs = (u: string) => (!u ? "" : u.startsWith("/") ? absoluteUrl(u) : /^https:\/\//.test(u) ? u : "");

// Gallery build 2026-12-11 (G79): share many collections in one go. Each
// client gets their own email with their own gallery link, a preview photo,
// and the gallery password and download PIN when there is one.
// Body: { items: [{ collectionId, email?, name? }], note?, preview?: true }
export async function POST(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const denied = await permissionError("send_documents");
  if (denied) return NextResponse.json({ error: denied }, { status: 403 });
  const body = await req.json().catch(() => ({}));
  const items: { collectionId: string; email: string; name: string }[] = Array.isArray(body.items)
    ? body.items.slice(0, 200).map((i: { collectionId?: unknown; email?: unknown; name?: unknown }) => ({
        collectionId: String(i?.collectionId || ""),
        email: typeof i?.email === "string" ? i.email.toLowerCase().trim() : "",
        name: typeof i?.name === "string" ? i.name.trim().slice(0, 120) : "",
      }))
    : [];
  if (items.length === 0) return NextResponse.json({ error: "Pick at least one collection to share" }, { status: 400 });
  const plan = await planFor(user.id);
  if (items.length > 1 && !GALLERY_LIMITS[plan.gallery].bulkSharing) {
    return NextResponse.json({ error: "Sharing several collections at once is part of the paid plan. You can still share them one at a time." }, { status: 403 });
  }
  const collections = await db.collection.findMany({
    where: { id: { in: items.map((i) => i.collectionId) }, userId: user.id, deletedAt: null },
    include: { contact: { select: { name: true, email: true } }, photos: { where: { deletedAt: null, mediaType: "IMAGE" }, orderBy: { order: "asc" }, take: 1, select: { id: true, url: true } } },
  });
  const owner = await db.user.findUnique({ where: { id: user.id }, select: { businessName: true, name: true, timezone: true } });
  const business = owner?.businessName || owner?.name || "Your photographer";
  const note = typeof body.note === "string" ? body.note.slice(0, 2000) : "";
  const results: { collectionId: string; name: string; email: string; status: "sent" | "logged" | "failed" | "skipped"; detail: string }[] = [];
  for (const item of items) {
    const c = collections.find((x) => x.id === item.collectionId);
    if (!c) continue;
    const email = item.email || (c.contact?.email || "").toLowerCase().trim();
    const clientName = item.name || c.contact?.name || "";
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      results.push({ collectionId: c.id, name: c.name, email, status: "skipped", detail: "No client email. Link a client in the collection settings or type an email." });
      continue;
    }
    if (c.status === "DRAFT") {
      results.push({ collectionId: c.id, name: c.name, email, status: "skipped", detail: "This collection is still a draft. Publish it first." });
      continue;
    }
    const mail = bulkShareEmail({
      galleryName: c.name,
      link: absoluteUrl(`/g/${c.slug}`),
      clientName,
      business,
      password: c.password ? openForOwner(c.passwordEnc) : "",
      pin: c.pinEnabled && c.downloadEnabled ? openForOwner(c.downloadPinEnc) : "",
      // The preview is the cover image, or the first photo unless the gallery is watermarked (then no clean file leaves).
      coverUrl: abs(c.coverImageUrl || (!c.watermark && c.photos[0] ? c.photos[0].url : "")),
      note,
      expiryLabel: c.expiresAt ? c.expiresAt.toLocaleDateString("en-US", { timeZone: owner?.timezone || "America/Chicago", year: "numeric", month: "long", day: "numeric" }) : "",
    });
    if (body.preview === true) {
      results.push({ collectionId: c.id, name: c.name, email, status: "logged", detail: mail.text });
      continue;
    }
    const sent = await sendMail({ userId: user.id, to: email, subject: mail.subject, text: mail.text, html: mail.html });
    await db.invite.create({
      data: { collectionId: c.id, email, recipientName: clientName, subject: mail.subject, message: note, sentAt: new Date(), status: sent.error ? "FAILED" : "SENT", deliveryNote: deliveryNote(sent) },
    });
    await logActivity(c.id, "INVITE_SENT", `Shared with ${email} in a bulk share (${deliveryNote(sent)})`, email);
    results.push({ collectionId: c.id, name: c.name, email, status: sent.sent ? "sent" : sent.error ? "failed" : "logged", detail: deliveryNote(sent) });
  }
  return NextResponse.json({ ok: true, connected: resendConnected(), results });
}
