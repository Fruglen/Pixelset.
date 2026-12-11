import { notFound } from "next/navigation";
import Link from "next/link";
import type { Metadata } from "next";
import { db } from "@/lib/db";
import { brandFor, brandVars } from "@/lib/brand";
import { BrandMark } from "@/components/brand-mark";
import { fmtMoney } from "@/lib/studio";
import { chargeSetup } from "@/lib/pay-settle";
import { bookingDueCents, legacyPaid } from "@/lib/pay-math";
import { formatDateTime } from "@/lib/utils";
import { PayBox, type PayChoice } from "@/components/pay-box";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Booking payment", robots: { index: false } };

// The client's payment page for a booking: pay the retainer (deposit) or the
// full amount, add a tip or a gift card, and see what has been paid.
export default async function BookingPayPage(
  props: { params: Promise<{ id: string }>; searchParams?: Promise<{ paid?: string; cancelled?: string; failed?: string }> }
) {
  const searchParams = await props.searchParams;
  const params = await props.params;
  const b = await db.booking.findUnique({ where: { id: params.id }, include: { contact: true } });
  if (!b) notFound();
  const [brand, setup] = await Promise.all([brandFor(b.userId), chargeSetup(b.userId)]);
  const profile = setup.profile;
  const paid = b.paidCents + legacyPaid(b);
  const retainerDue = bookingDueCents({ totalCents: b.totalCents, retainerCents: b.retainerCents, paidCents: paid });
  const fullDue = bookingDueCents({ totalCents: b.totalCents, retainerCents: b.retainerCents, paidCents: paid, payFull: true });
  const cancelled = b.status === "CANCELLED";
  const choices: PayChoice[] = [];
  if (retainerDue > 0 && retainerDue < fullDue) choices.push({ id: "retainer", label: "Retainer to hold your date", cents: retainerDue, note: `The remaining ${fmtMoney(fullDue - retainerDue)} is due by the session.` });
  if (fullDue > 0) choices.push({ id: "full", label: paid > 0 ? "Remaining balance" : "Pay in full", cents: fullDue });
  const waiting = searchParams?.paid && fullDue > 0 && paid === 0;

  return (
    <div className="min-h-screen bg-neutral-50 text-ink py-10 px-4 branded" style={brandVars(brand)}>
      <div className="max-w-xl mx-auto">
        <div className="mb-4"><BrandMark brand={brand} align="center" /></div>
        <h1 className="font-display text-2xl text-center">{b.title || "Your booking"}</h1>
        <p className="text-center text-sm text-neutral-500 mt-1 mb-6">{formatDateTime(b.startsAt)}</p>

        {searchParams?.paid && !waiting ? (
          <p className="text-sm text-ok-800 bg-ok-50 border border-ok-200 rounded-md px-3 py-2 mb-4" role="status">Thank you, your payment was received.</p>
        ) : null}
        {waiting ? (
          <p className="text-sm text-amber-800 bg-amber-50 border border-amber-200 rounded-md px-3 py-2 mb-4" role="status">
            We are confirming your payment. This can take a moment. Refresh this page in a few seconds.
          </p>
        ) : null}
        {searchParams?.cancelled || searchParams?.failed ? (
          <p className="text-sm text-amber-800 bg-amber-50 border border-amber-200 rounded-md px-3 py-2 mb-4">The payment was not finished, so you have not been charged.</p>
        ) : null}

        <div className="bg-white border border-neutral-200 rounded-xl p-5 text-sm space-y-1.5">
          <div className="flex justify-between"><span className="text-neutral-600">Session total</span><span>{fmtMoney(b.totalCents)}</span></div>
          {b.retainerCents > 0 && b.retainerCents < b.totalCents ? (
            <div className="flex justify-between"><span className="text-neutral-600">Retainer</span><span>{fmtMoney(b.retainerCents)}</span></div>
          ) : null}
          <div className="flex justify-between"><span className="text-neutral-600">Paid so far</span><span>{fmtMoney(paid)}</span></div>
          {b.tipCents > 0 ? <div className="flex justify-between"><span className="text-neutral-600">Tip</span><span>{fmtMoney(b.tipCents)}</span></div> : null}
          <div className="flex justify-between font-semibold text-base pt-1.5 border-t border-neutral-200">
            <span>Still to pay</span>
            <span>{fmtMoney(fullDue)}</span>
          </div>
        </div>

        {cancelled ? (
          <p className="text-sm text-neutral-600 text-center mt-5">This booking was cancelled. Nothing is due.</p>
        ) : fullDue <= 0 ? (
          <p className="text-sm text-ok-700 text-center mt-5">This booking is paid in full. Thank you!</p>
        ) : (
          <div className="mt-5 bg-white border border-neutral-200 rounded-xl p-5">
            <PayBox
              endpoint={`/api/pay-booking/${b.id}`}
              choices={choices}
              card={setup.stripeLive}
              paypal={setup.paypalLive}
              tips={profile.tipsEnabled}
              gift
              howToPay={profile.showManual && profile.manualEnabled ? profile.manualInstructions.trim() : ""}
              testMode={setup.mode === "test"}
            />
          </div>
        )}

        {b.clientToken && b.status === "AWAITING_CLIENT" ? (
          <p className="text-center mt-6">
            <Link href={`/book/manage/${b.clientToken}`} className="underline text-sm">Go back and finish confirming your booking</Link>
          </p>
        ) : null}
      </div>
    </div>
  );
}
