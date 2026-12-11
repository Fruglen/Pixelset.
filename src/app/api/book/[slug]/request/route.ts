import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { logStudioMessage, upsertContact } from "@/lib/studio";
import { notify } from "@/lib/notify";
import { parsePreferred, preferredLabel } from "@/lib/studio-scheduling";
import { rateLimitKey, recordFailure, retryAfterSeconds, tooManyAttempts } from "@/lib/rate-limit";

// M09: a client asks for a time that is not on the booking site. The
// photographer accepts one of the suggested times (which books it) or declines.
export async function POST(req: NextRequest, props: { params: Promise<{ slug: string }> }) {
  const params = await props.params;
  const profile = await db.studioProfile.findUnique({ where: { bookingSlug: params.slug } });
  if (!profile || !profile.acceptAvailabilityRequests) {
    return NextResponse.json({ error: "This photographer is not taking time requests online." }, { status: 404 });
  }
  // Every request counts toward the per-visitor limit (10 per 15 minutes).
  const limitKey = rateLimitKey("availability-request", req.headers, params.slug);
  const wait = retryAfterSeconds(limitKey);
  if (wait) return tooManyAttempts(wait);
  recordFailure(limitKey);
  const body = await req.json().catch(() => ({}));
  const name = typeof body.name === "string" ? body.name.trim().slice(0, 120) : "";
  const email = typeof body.email === "string" ? body.email.trim().toLowerCase().slice(0, 200) : "";
  const phone = typeof body.phone === "string" ? body.phone.trim().slice(0, 40) : "";
  if (!name) return NextResponse.json({ error: "Enter your name" }, { status: 400 });
  if (!/.+@.+\..+/.test(email)) return NextResponse.json({ error: "Enter a valid email" }, { status: 400 });
  const preferred = parsePreferred(body.preferred);
  if (!preferred.length) return NextResponse.json({ error: "Suggest at least one future date and time" }, { status: 400 });
  let sessionTypeId: string | null = null;
  let typeName = "a session";
  if (typeof body.sessionTypeId === "string" && body.sessionTypeId) {
    const st = await db.sessionType.findFirst({ where: { id: body.sessionTypeId, userId: profile.userId, isMini: false, active: true } });
    if (st) {
      sessionTypeId = st.id;
      typeName = st.name;
    }
  }
  const contact = await upsertContact(profile.userId, { name, email, phone });
  if (body.marketingOptIn === true) {
    await db.contact.update({ where: { id: contact.id }, data: { marketingOptIn: true, marketingOptInAt: new Date() } });
  }
  const message = typeof body.message === "string" ? body.message.slice(0, 2000) : "";
  const request = await db.availabilityRequest.create({
    data: {
      userId: profile.userId,
      sessionTypeId,
      contactId: contact.id,
      name,
      email,
      phone,
      preferredJson: JSON.stringify(preferred),
      message,
    },
  });
  await logStudioMessage(profile.userId, {
    kind: "BOOKING",
    name,
    email,
    subject: `Time request: ${typeName}, ${name}`,
    body: `${name} asked for ${typeName} at a time that is not on your booking site.\n\nTimes they suggested:\n${preferred.map((p) => `- ${preferredLabel(p)}`).join("\n")}${message ? `\n\nMessage: ${message}` : ""}\n\nAccept or decline it in Studio > Availability.`,
    meta: phone ? `Phone ${phone}` : "",
  });
  await notify(profile.userId, "BOOKING", `Time request from ${name}`, typeName, "/studio/availability");
  return NextResponse.json({ ok: true, id: request.id });
}
