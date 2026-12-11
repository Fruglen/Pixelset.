import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth";
import { permissionError } from "@/lib/team";
import { syncBookingToGoogle } from "@/lib/google-calendar";
import { offerFreedSpot } from "@/lib/studio-scheduling";
import { removeBookingZoomMeeting } from "@/lib/video-meetings";

const STATUSES = ["PENDING", "AWAITING_CLIENT", "CONFIRMED", "CANCELLED", "WAITLIST", "COMPLETED"];
const PAY_STATUSES = ["UNPAID", "RETAINER_PAID", "PAID"];

async function own(id: string) {
  const user = await getCurrentUser();
  if (!user) return null;
  return db.booking.findFirst({ where: { id, userId: user.id } });
}

export async function PATCH(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const booking = await own(params.id);
  if (!booking) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const body = await req.json();
  // Compare against the stored values so a client echoing unchanged fields
  // (for example while saving notes) is not refused.
  if (PAY_STATUSES.includes(body.paymentStatus) && body.paymentStatus !== booking.paymentStatus) {
    const denied = await permissionError("payments");
    if (denied) return NextResponse.json({ error: denied }, { status: 403 });
  }
  if (STATUSES.includes(body.status) && body.status !== booking.status) {
    const denied = await permissionError("send_documents");
    if (denied) return NextResponse.json({ error: denied }, { status: 403 });
  }
  const data: Record<string, unknown> = {};
  if (STATUSES.includes(body.status)) data.status = body.status;
  if (PAY_STATUSES.includes(body.paymentStatus)) data.paymentStatus = body.paymentStatus;
  if (typeof body.notes === "string") data.notes = body.notes;

  // Promote a waitlist entry onto its slot only when a spot is actually free.
  if (booking.status === "WAITLIST" && data.status === "CONFIRMED" && booking.slotId) {
    const slot = await db.miniSlot.findUnique({
      where: { id: booking.slotId },
      include: { bookings: { where: { status: { in: ["CONFIRMED", "PENDING", "AWAITING_CLIENT"] } } } },
    });
    if (slot && slot.bookings.length >= slot.capacity) {
      return NextResponse.json({ error: "That slot is still full, cancel a booking first." }, { status: 400 });
    }
  }

  await db.booking.update({ where: { id: booking.id }, data });
  // Mirror status changes (confirm, cancel, complete) to Google Calendar.
  if (data.status) await syncBookingToGoogle(booking.id);
  // Studio builder M17: a cancelled mini booking frees a spot for the waitlist.
  if (data.status === "CANCELLED" && booking.slotId && booking.status !== "WAITLIST") {
    await offerFreedSpot(booking.slotId).catch(() => null);
  }

  // Keep the kanban roughly in sync: confirming a waitlist/pending booking files it under Booked.
  if (data.status === "CONFIRMED") {
    const project = await db.project.findUnique({ where: { bookingId: booking.id } });
    if (!project) {
      const contact = booking.contactId ? await db.contact.findUnique({ where: { id: booking.contactId } }) : null;
      const max = await db.project.aggregate({ where: { userId: booking.userId, stage: "BOOKED" }, _max: { order: true } });
      await db.project.create({
        data: {
          userId: booking.userId,
          name: contact ? `${contact.name}, ${booking.title}` : booking.title,
          contactId: booking.contactId,
          bookingId: booking.id,
          stage: "BOOKED",
          order: (max._max.order ?? 0) + 1,
        },
      });
    }
  }
  return NextResponse.json({ ok: true });
}

export async function DELETE(_req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const booking = await own(params.id);
  if (!booking) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const denied = await permissionError("delete");
  if (denied) return NextResponse.json({ error: denied }, { status: 403 });
  await removeBookingZoomMeeting(booking); // M29: its Zoom meeting goes too
  await db.booking.delete({ where: { id: booking.id } });
  if (booking.slotId && booking.status !== "WAITLIST" && booking.status !== "CANCELLED") {
    await offerFreedSpot(booking.slotId).catch(() => null);
  }
  return NextResponse.json({ ok: true });
}
