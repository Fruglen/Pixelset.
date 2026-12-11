import { NextRequest } from "next/server";
import { db } from "@/lib/db";
import { buildIcs } from "@/lib/studio-scheduling";
import { whereLabel } from "@/lib/availability";

// M28: the subscribed calendar feed. The token in the link is the only key,
// so it is long and random, and it can be reset from Availability settings.
export async function GET(_req: NextRequest, props: { params: Promise<{ token: string }> }) {
  const params = await props.params;
  const raw = params.token.replace(/\.ics$/, "");
  if (raw.length < 16) return new Response("Not found", { status: 404 });
  const profile = await db.studioProfile.findFirst({ where: { calendarFeedToken: raw } });
  if (!profile) return new Response("Not found", { status: 404 });
  const user = await db.user.findUnique({ where: { id: profile.userId }, select: { name: true, businessName: true } });
  const since = new Date(Date.now() - 90 * 86_400_000);
  const bookings = await db.booking.findMany({
    where: { userId: profile.userId, startsAt: { gte: since }, status: { in: ["CONFIRMED", "PENDING", "AWAITING_CLIENT", "COMPLETED", "CANCELLED"] } },
    include: { contact: { select: { name: true, email: true, phone: true } }, sessionType: true },
    orderBy: { startsAt: "asc" },
    take: 2000,
  });
  const blocks = await db.studioBlockOff.findMany({ where: { userId: profile.userId, endsAt: { gte: since } } });
  const events = [
    ...bookings.map((b) => ({
      uid: `booking-${b.id}`,
      title: b.contact?.name ? `${b.title}, ${b.contact.name}` : b.title,
      startsAt: b.startsAt,
      endsAt: b.endsAt,
      location: b.sessionType ? whereLabel(b.sessionType, b) : "",
      description: [
        b.status === "PENDING" ? "Waiting for your approval" : "",
        b.contact?.email ? `Email: ${b.contact.email}` : "",
        b.contact?.phone ? `Phone: ${b.contact.phone}` : "",
        b.notes ? `Notes: ${b.notes}` : "",
      ].filter(Boolean).join("\n"),
      status: (b.status === "CANCELLED" ? "CANCELLED" : b.status === "CONFIRMED" || b.status === "COMPLETED" ? "CONFIRMED" : "TENTATIVE") as "CONFIRMED" | "TENTATIVE" | "CANCELLED",
    })),
    ...blocks.map((x) => ({ uid: `block-${x.id}`, title: x.label ? `Blocked: ${x.label}` : "Blocked time", startsAt: x.startsAt, endsAt: x.endsAt })),
  ];
  const ics = buildIcs(`${user?.businessName || user?.name || "Pixora"} sessions`, events);
  return new Response(ics, {
    headers: {
      "Content-Type": "text/calendar; charset=utf-8",
      "Content-Disposition": 'inline; filename="pixora-sessions.ics"',
      "Cache-Control": "private, max-age=300",
    },
  });
}
