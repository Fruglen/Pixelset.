import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { galleryGate, readGalleryAccess } from "@/lib/gallery-auth";
import { logActivity } from "@/lib/activity";
import { addSubscriber } from "@/lib/subscribers";
import { rateLimitKey, recordFailure, retryAfterSeconds, tooManyAttempts } from "@/lib/rate-limit";

// Gallery build 2026-12-11 (G112): the gallery sign-up pop-up posts here.
export async function POST(req: NextRequest, props: { params: Promise<{ slug: string }> }) {
  const params = await props.params;
  const collection = await db.collection.findUnique({ where: { slug: params.slug } });
  if (!collection) return NextResponse.json({ error: "Not found" }, { status: 404 });
  if (!collection.signupPopup && !collection.campaignOptIn) return NextResponse.json({ error: "Sign-ups are turned off for this gallery" }, { status: 403 });
  if (galleryGate(collection, await readGalleryAccess(collection.id))) return NextResponse.json({ error: "Open the gallery first" }, { status: 403 });
  const key = rateLimitKey("gallery-subscribe", req.headers, collection.id);
  const wait = retryAfterSeconds(key);
  if (wait > 0) return tooManyAttempts(wait);
  const body = await req.json().catch(() => ({}));
  const source = (["POPUP", "CHECKOUT", "DOWNLOAD", "FAVORITES"] as const).find((x) => x === body.source) ?? "REGISTRATION";
  const out = await addSubscriber({
    userId: collection.userId,
    email: typeof body.email === "string" ? body.email : "",
    name: typeof body.name === "string" ? body.name : "",
    source,
    collectionId: collection.id,
  });
  if (!out.ok) {
    recordFailure(key);
    return NextResponse.json({ error: out.error }, { status: 400 });
  }
  await logActivity(collection.id, "MARKETING_OPT_IN", source === "POPUP" ? "Joined the mailing list from the pop-up" : "Opted in to marketing emails", String(body.email).toLowerCase().trim());
  return NextResponse.json({ ok: true });
}
