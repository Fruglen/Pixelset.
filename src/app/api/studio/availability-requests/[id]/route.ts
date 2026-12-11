import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth";
import { sendStudioEmail } from "@/lib/studio-flow";

// Accept: the dashboard first books the chosen time (POST /api/studio/bookings
// with force), then records it here with { action: "accept", bookingId }.
// Decline: emails the client a short note and closes the request.
export async function POST(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const r = await db.availabilityRequest.findFirst({ where: { id: params.id, userId: user.id } });
  if (!r) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const body = await req.json().catch(() => ({}));
  if (r.status !== "OPEN") return NextResponse.json({ error: "This request was already answered" }, { status: 400 });
  if (body.action === "accept") {
    const b = await db.booking.findFirst({ where: { id: String(body.bookingId ?? ""), userId: user.id } });
    if (!b) return NextResponse.json({ error: "Book the time first" }, { status: 400 });
    await db.availabilityRequest.update({ where: { id: r.id }, data: { status: "ACCEPTED", bookingId: b.id, respondedAt: new Date() } });
    return NextResponse.json({ ok: true });
  }
  if (body.action === "decline") {
    const note = typeof body.message === "string" ? body.message.trim().slice(0, 2000) : "";
    const business = user.businessName || user.name;
    const text =
      note ||
      `Hi ${r.name},\n\nThank you for asking. Unfortunately none of the times you suggested work for me. Please have a look at the open times on my booking page, or reply to this email and we can find another time.\n\n${business}`;
    const delivery = await sendStudioEmail(user.id, { email: r.email, name: r.name }, `About your session request`, text, "Time request declined");
    await db.availabilityRequest.update({ where: { id: r.id }, data: { status: "DECLINED", respondedAt: new Date() } });
    return NextResponse.json({ ok: true, delivery });
  }
  return NextResponse.json({ error: "Unknown action" }, { status: 400 });
}
