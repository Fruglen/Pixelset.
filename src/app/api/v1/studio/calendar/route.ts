import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { apiUnauthorized, bookingOut, DATE_RE, dayRange, daysBetween, MAX_CALENDAR_DAYS, studioApiContext, todayIn } from "@/lib/studio-api";

// Studio build 2026-12-11 (D07): calendar for the phone app.
// GET /api/v1/studio/calendar?from=YYYY-MM-DD&to=YYYY-MM-DD  (up to 62 days, days in the studio's time zone)
// Cancelled bookings are left out unless ?cancelled=1.


export async function GET(req: NextRequest) {
  const ctx = await studioApiContext();
  if (!ctx) return apiUnauthorized();
  const { user } = ctx;
  const tz = user.timezone || "America/Chicago";
  const sp = req.nextUrl.searchParams;
  const from = sp.get("from") || todayIn(tz);
  let to = sp.get("to") || "";
  if (!DATE_RE.test(from) || (to && !DATE_RE.test(to))) return NextResponse.json({ error: "Use dates like 2026-12-31." }, { status: 400 });
  if (!to) {
    const d = new Date(`${from}T00:00:00Z`);
    d.setUTCDate(d.getUTCDate() + 30);
    to = d.toISOString().slice(0, 10);
  }
  const days = daysBetween(from, to);
  if (days < 1) return NextResponse.json({ error: "The end date is before the start date." }, { status: 400 });
  if (days > MAX_CALENDAR_DAYS) return NextResponse.json({ error: `Ask for ${MAX_CALENDAR_DAYS} days or fewer at a time.` }, { status: 400 });
  const { start, end } = dayRange(from, to, tz);
  const [bookings, blockOffs] = await Promise.all([
    db.booking.findMany({
      where: { userId: user.id, startsAt: { lt: end }, endsAt: { gt: start }, ...(sp.get("cancelled") === "1" ? {} : { status: { not: "CANCELLED" } }) },
      include: { contact: true, sessionType: true },
      orderBy: { startsAt: "asc" },
    }),
    db.studioBlockOff.findMany({ where: { userId: user.id, startsAt: { lt: end }, endsAt: { gt: start } }, orderBy: { startsAt: "asc" } }),
  ]);
  return NextResponse.json({
    from,
    to,
    timeZone: tz,
    bookings: bookings.map(bookingOut),
    blockedTime: blockOffs.map((b) => ({ id: b.id, label: b.label, startsAt: b.startsAt.toISOString(), endsAt: b.endsAt.toISOString() })),
  });
}
