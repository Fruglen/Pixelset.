import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { outstandingCents } from "@/lib/studio-payments";
import { roleHas, ROLE_LABELS } from "@/lib/team";
import { apiUnauthorized, bookingOut, DATE_RE, dayRange, studioApiContext, todayIn } from "@/lib/studio-api";

// Studio build 2026-12-11 (D06): the phone app's home screen.
// GET /api/v1/studio/today?date=YYYY-MM-DD  (date defaults to today in the studio's time zone)
export async function GET(req: NextRequest) {
  const ctx = await studioApiContext();
  if (!ctx) return apiUnauthorized();
  const { user, role } = ctx;
  const tz = user.timezone || "America/Chicago";
  const raw = req.nextUrl.searchParams.get("date") || "";
  const date = DATE_RE.test(raw) ? raw : todayIn(tz);
  const { start, end } = dayRange(date, date, tz);
  const weekEndDate = new Date(`${date}T00:00:00Z`);
  weekEndDate.setUTCDate(weekEndDate.getUTCDate() + 6);
  const week = dayRange(date, weekEndDate.toISOString().slice(0, 10), tz);

  const live = { not: "CANCELLED" };
  const [bookings, weekCount, unread, approvals, blockOffs] = await Promise.all([
    db.booking.findMany({
      where: { userId: user.id, status: live, startsAt: { lt: end }, endsAt: { gt: start } },
      include: { contact: true, sessionType: true },
      orderBy: { startsAt: "asc" },
    }),
    db.booking.count({ where: { userId: user.id, status: live, startsAt: { gte: week.start, lt: week.end } } }),
    db.studioMessage.count({ where: { userId: user.id, read: false } }),
    db.booking.count({ where: { userId: user.id, approvalState: "REQUESTED", status: live } }),
    db.studioBlockOff.findMany({ where: { userId: user.id, startsAt: { lt: end }, endsAt: { gt: start } }, orderBy: { startsAt: "asc" } }),
  ]);
  const canSeeMoney = roleHas(role, "payments");
  return NextResponse.json({
    date,
    timeZone: tz,
    role,
    roleLabel: ROLE_LABELS[role] ?? role,
    bookings: bookings.map(bookingOut),
    blockedTime: blockOffs.map((b) => ({ id: b.id, label: b.label, startsAt: b.startsAt.toISOString(), endsAt: b.endsAt.toISOString() })),
    counts: {
      bookingsNext7Days: weekCount,
      unreadMessages: unread,
      bookingsWaitingForApproval: approvals,
    },
    // Money totals only for logins that may handle payments, like the web dashboard.
    outstandingCents: canSeeMoney ? await outstandingCents(user.id) : null,
    currency: user.currency, // the studio's own currency (complaint fix 5)
  });
}
