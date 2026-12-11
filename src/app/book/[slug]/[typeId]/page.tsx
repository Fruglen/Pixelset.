import Link from "next/link";
import { clientPaymentMethods } from "@/lib/processors";
import { brandFor, brandVars } from "@/lib/brand";
import { BrandMark } from "@/components/brand-mark";
import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { db } from "@/lib/db";
import { BookingFlow } from "./booking-flow";
import { STUDIO_LIMITS, planFor } from "@/lib/plans";

export const dynamic = "force-dynamic";

async function load(slug: string, typeId: string) {
  const profile = await db.studioProfile.findUnique({ where: { bookingSlug: slug } });
  if (!profile) return null;
  const user = await db.user.findUnique({ where: { id: profile.userId } });
  if (!user) return null;
  const sessionType = await db.sessionType.findFirst({
    where: { id: typeId, userId: user.id },
    include: {
      addOns: { orderBy: { order: "asc" } },
      questionnaire: true,
      contractTemplate: true,
      dates: {
        orderBy: { date: "asc" },
        include: {
          slots: {
            orderBy: { order: "asc" },
            include: { bookings: { where: { status: { in: ["CONFIRMED", "PENDING", "AWAITING_CLIENT"] } } } },
          },
        },
      },
    },
  });
  if (!sessionType) return null;
  if (sessionType.isMini ? !sessionType.published : !sessionType.active) return null;
  return { profile, user, sessionType };
}

export async function generateMetadata(
  props: {
    params: Promise<{ slug: string; typeId: string }>;
  }
): Promise<Metadata> {
  const params = await props.params;
  const data = await load(params.slug, params.typeId);
  if (!data) return { title: "Booking" };
  return { title: `Book ${data.sessionType.name}, ${data.user.businessName || data.user.name}` };
}

export default async function BookSessionPage(
  props: {
    params: Promise<{ slug: string; typeId: string }>;
    searchParams?: Promise<{ slot?: string }>;
  }
) {
  const searchParams = await props.searchParams;
  const params = await props.params;
  const data = await load(params.slug, params.typeId);
  if (!data) notFound();
  const { profile, user, sessionType } = data;

  const fields = sessionType.questionnaire
    ? (JSON.parse(sessionType.questionnaire.fields || "[]") as {
        id: string;
        type: string;
        label: string;
        options: string;
        required: boolean;
      }[])
    : [];

  const studioLimits = STUDIO_LIMITS[(await planFor(user.id)).studio];
  const brand = await brandFor(user.id);
  return (
    <div className="min-h-screen bg-neutral-50 text-ink branded" style={brandVars(brand)}>
      <header className="border-b border-neutral-200 bg-white">
        <div className="max-w-2xl mx-auto px-6 py-6 flex items-center justify-between">
          <Link href={`/book/${params.slug}`} className="text-sm text-neutral-500 hover:text-neutral-900">
            ← All sessions
          </Link>
          <BrandMark brand={brand} size="sm" />
        </div>
      </header>
      <main className="max-w-2xl mx-auto px-6 py-10">
        {/* Phase 5B platform: plan gated booking features */}
        <BookingFlow
          initialSlotId={typeof searchParams?.slot === "string" ? searchParams.slot : ""}
          slug={params.slug}
          sessionType={{
            id: sessionType.id,
            name: sessionType.name,
            description: sessionType.description,
            coverUrl: sessionType.coverUrl,
            durationMin: sessionType.durationMin,
            priceCents: sessionType.priceCents,
            taxRate: sessionType.taxRate,
            locationType: sessionType.locationType,
            location: sessionType.location,
            cancellationPolicy: sessionType.cancellationPolicy,
            // Phase 5B platform: Pro features follow the photographer's plan
            retainerType: studioLimits.retainers ? sessionType.retainerType : "NONE",
            requiresApproval: sessionType.requiresApproval && studioLimits.manualApproval,
            retainerValue: sessionType.retainerValue,
            isMini: sessionType.isMini,
            showBookedSpots: sessionType.showBookedSpots,
            waitlistEnabled: sessionType.waitlistEnabled,
            hasContract: !!sessionType.contractTemplate,
            marketingOptInText: profile.marketingOptInText,
            acceptsTimeRequests: profile.acceptAvailabilityRequests && !sessionType.isMini,
          }}
          addOns={sessionType.addOns.map((a) => ({
            id: a.id,
            name: a.name,
            priceCents: a.priceCents,
            description: a.description,
          }))}
          questionnaireFields={fields}
          dates={sessionType.dates.map((d) => ({
            id: d.id,
            date: d.date,
            slots: d.slots.map((s) => ({
              id: s.id,
              startsAt: s.startsAt.toISOString(),
              endsAt: s.endsAt.toISOString(),
              capacity: s.capacity,
              booked: s.bookings.length,
            })),
          }))}
          payMethods={{
            stripe: profile.showStripe,
            paypal: profile.showPaypal,
            manual: profile.showManual && profile.manualEnabled,
            manualInstructions: profile.manualInstructions,
            online: clientPaymentMethods(profile).stripeLive || clientPaymentMethods(profile).paypalLive,
          }}
        />
      </main>
    </div>
  );
}
