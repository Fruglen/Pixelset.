import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { getStudioProfile } from "@/lib/studio";
import { calendarFeedUrl } from "@/lib/studio-scheduling";
import { AvailabilityClient } from "./availability-client";

export const dynamic = "force-dynamic";

function storedTimes(json: string): { date: string; time: string }[] {
  try {
    const list = JSON.parse(json);
    if (!Array.isArray(list)) return [];
    return list
      .filter((p) => typeof p?.date === "string" && typeof p?.time === "string")
      .map((p) => ({ date: String(p.date), time: String(p.time) }))
      .slice(0, 3);
  } catch {
    return [];
  }
}

// Studio builder: one place for shared schedules (M12), days off (M11), time
// requests (M09), the calendar feed (M28), video call links (M29, M30) and the
// booking form's marketing opt-in wording (M18).
export default async function AvailabilityPage(props: { searchParams: Promise<{ zoom?: string }> }) {
  const searchParams = await props.searchParams;
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  const profile = await getStudioProfile(user.id);
  const [schedules, blocks, requests, sessionTypes, feedUrl] = await Promise.all([
    db.availabilitySchedule.findMany({
      where: { userId: user.id },
      orderBy: { name: "asc" },
      include: { sessionTypes: { select: { id: true, name: true } } },
    }),
    db.studioBlockOff.findMany({
      where: { userId: user.id, endsAt: { gte: new Date() } },
      orderBy: { startsAt: "asc" },
    }),
    db.availabilityRequest.findMany({
      where: { userId: user.id },
      orderBy: { createdAt: "desc" },
      take: 50,
    }),
    db.sessionType.findMany({
      where: { userId: user.id, isMini: false },
      orderBy: { name: "asc" },
      select: { id: true, name: true, scheduleId: true },
    }),
    calendarFeedUrl(user.id),
  ]);
  const typeName = new Map(sessionTypes.map((t) => [t.id, t.name]));

  return (
    <AvailabilityClient
      zoomNotice={searchParams.zoom ?? ""}
      profile={{
        acceptAvailabilityRequests: profile.acceptAvailabilityRequests,
        googleMeetLinks: profile.googleMeetLinks,
        googleConnected: !!profile.googleRefreshToken,
        marketingOptInText: profile.marketingOptInText,
        bookingSlug: profile.bookingSlug,
      }}
      feedUrl={feedUrl}
      schedules={schedules.map((s) => ({
        id: s.id,
        name: s.name,
        availability: s.availability,
        isDefault: s.isDefault,
        sessionTypeIds: s.sessionTypes.map((t) => t.id),
      }))}
      sessionTypes={sessionTypes.map((t) => ({ id: t.id, name: t.name }))}
      blocks={blocks.map((b) => ({ id: b.id, label: b.label, startsAt: b.startsAt.toISOString(), endsAt: b.endsAt.toISOString() }))}
      requests={requests.map((r) => ({
        id: r.id,
        name: r.name,
        email: r.email,
        phone: r.phone,
        message: r.message,
        status: r.status,
        sessionTypeId: r.sessionTypeId ?? "",
        sessionTypeName: r.sessionTypeId ? typeName.get(r.sessionTypeId) ?? "" : "",
        preferred: storedTimes(r.preferredJson),
        createdAt: r.createdAt.toISOString(),
      }))}
    />
  );
}
