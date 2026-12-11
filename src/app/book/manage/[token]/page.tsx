import { notFound } from "next/navigation";
import { clientPaymentMethods } from "@/lib/processors";
import { brandFor, brandVars } from "@/lib/brand";
import { BrandMark } from "@/components/brand-mark";
import type { Metadata } from "next";
import { db } from "@/lib/db";
import { fmtMoney } from "@/lib/studio";
import { whereLabel } from "@/lib/availability";
import { sessionDateLabel } from "@/lib/studio-flow";
import { ManageClient } from "./manage-client";
import { ReschedulePanel } from "./reschedule-panel";
import { WaitlistPanel } from "./waitlist-panel";
import { parseQuestionFields } from "@/lib/form-fields";
import { parseContractFields } from "@/lib/contract-docs";
import { clientContractLabel, clientContractState, clientSignedContract } from "@/lib/client-steps";
import { meetingProviderLabel } from "@/lib/video-meetings";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Your booking" };

const STATUS_COPY: Record<string, string> = {
  AWAITING_CLIENT: "Awaiting your confirmation",
  CONFIRMED: "Confirmed",
  PENDING: "Pending",
  WAITLIST: "On the waitlist",
  CANCELLED: "Cancelled",
  COMPLETED: "Completed",
};

export default async function ManageBookingPage(props: { params: Promise<{ token: string }> }) {
  const params = await props.params;
  const b = await db.booking.findUnique({
    where: { clientToken: params.token },
    include: { contact: true, sessionType: { include: { questionnaire: true } }, contract: true, response: true, user: true },
  });
  if (!b) notFound();
  const profile = await db.studioProfile.findUnique({ where: { userId: b.userId } });
  const business = b.user.businessName || b.user.name;
  const where = b.sessionType ? whereLabel(b.sessionType, b) : "";
  // M52: the shared question schema, so every question type renders and validates here too.
  const fields = b.sessionType?.questionnaire ? parseQuestionFields(b.sessionType.questionnaire.fields) : [];
  const contractState = b.contract ? clientContractState(b.contract) : null;
  // M29/M30: the join link (Zoom, Google Meet or a browser room) once the session is on.
  const isVideo = b.sessionType?.locationType === "VIDEO" || b.sessionType?.locationType === "ZOOM";
  const live = ["CONFIRMED", "PENDING", "AWAITING_CLIENT"].includes(b.status) && b.endsAt.getTime() > Date.now();
  const provider = meetingProviderLabel(b.meetingLink);

  const brand = await brandFor(b.userId);
  return (
    <div className="min-h-screen bg-neutral-50 text-ink branded" style={brandVars(brand)}>
      <header className="border-b border-neutral-200 bg-white">
        <div className="max-w-2xl mx-auto px-6 py-6 flex items-center justify-between">
          <span className="text-sm text-neutral-500">Your booking</span>
          <BrandMark brand={brand} size="sm" />
        </div>
      </header>
      <main className="max-w-2xl mx-auto px-6 py-10 space-y-6">
        <div>
          <h1 className="font-display text-2xl">{b.title}</h1>
          <p className="text-sm text-neutral-500 mt-1">{sessionDateLabel(b.startsAt)}</p>
        </div>
        <div className="card p-5 text-sm space-y-2">
          <div className="flex justify-between">
            <span className="text-neutral-500">Status</span>
            <span className={b.status === "CONFIRMED" ? "text-ok-600" : b.status === "AWAITING_CLIENT" ? "text-amber-600" : ""}>
              {b.approvalState === "REQUESTED" ? "Waiting for the photographer's approval" : STATUS_COPY[b.status] ?? b.status}
            </span>
          </div>
          {where ? (
            <div className="flex justify-between gap-4">
              <span className="text-neutral-500">Where</span>
              <span className="text-right break-all">
                {b.meetingLink ? (
                  <a className="underline" href={b.meetingLink} target="_blank" rel="noreferrer">
                    {where}
                  </a>
                ) : (
                  where
                )}
              </span>
            </div>
          ) : null}
          <div className="flex justify-between">
            <span className="text-neutral-500">Total</span>
            <span>{fmtMoney(b.totalCents)}</span>
          </div>
          {b.retainerCents > 0 ? (
            <div className="flex justify-between">
              <span className="text-neutral-500">Retainer</span>
              <span>
                {fmtMoney(b.retainerCents)} · {b.paymentStatus === "UNPAID" ? "due" : "paid"}
              </span>
            </div>
          ) : null}
          {b.contract ? (
            <div className="flex justify-between items-center gap-4">
              <span className="text-neutral-500">Contract</span>
              <span className="text-right">
                {contractState === "TO_SIGN" ? null : (
                  <span className={`block ${contractState === "SIGNED" ? "text-ok-600" : "text-amber-600"}`}>{clientContractLabel(b.contract)}</span>
                )}
                <a className="underline inline-flex items-center min-h-[44px]" href={`/sign/${b.contract.token}`}>
                  {contractState === "TO_SIGN" ? "Open to sign" : "View"}
                </a>
              </span>
            </div>
          ) : null}
          {b.sessionType?.cancellationPolicy ? <p className="text-xs text-neutral-400 pt-2">{b.sessionType.cancellationPolicy}</p> : null}
        </div>

        {isVideo && live ? (
          b.meetingLink && b.status === "CONFIRMED" ? (
            <div className="card p-5 space-y-3">
              <h2 className="font-display text-lg">Your {provider === "video call" ? "video call" : `${provider} call`}</h2>
              <p className="text-sm text-neutral-600">Join from your phone or computer a minute or two before {sessionDateLabel(b.startsAt)}.</p>
              <a className="btn-primary inline-flex items-center justify-center min-h-[48px] w-full" href={b.meetingLink} target="_blank" rel="noreferrer">
                Join {provider === "video call" ? "the video call" : `on ${provider}`}
              </a>
              <p className="text-xs text-neutral-400 break-all">{b.meetingLink}</p>
            </div>
          ) : !b.meetingLink ? (
            <p className="card p-5 text-sm text-neutral-600">Your video call link will appear here and in your confirmation email once your booking is confirmed.</p>
          ) : null
        ) : null}

        {(b.status === "CONFIRMED" || b.status === "PENDING") && b.startsAt.getTime() > Date.now() ? (
          <ReschedulePanel token={params.token} currentLabel={sessionDateLabel(b.startsAt)} />
        ) : null}

        {b.status === "WAITLIST" && b.startsAt.getTime() > Date.now() ? (
          <WaitlistPanel
            token={params.token}
            offerOpen={!!b.offerExpiresAt && b.offerExpiresAt.getTime() > Date.now()}
            expiresLabel={b.offerExpiresAt ? sessionDateLabel(b.offerExpiresAt) : ""}
          />
        ) : null}

        {b.status === "AWAITING_CLIENT" ? (
          <ManageClient
            token={params.token}
            questionnaire={b.sessionType?.questionnaire && !b.response ? { name: b.sessionType.questionnaire.name, fields } : null}
            contract={
              // The client's step is done once they signed, even while the photographer's countersignature is pending.
              b.contract && !clientSignedContract(b.contract)
                ? {
                    token: b.contract.token,
                    title: b.contract.title,
                    body: b.contract.body,
                    hasClientFields: parseContractFields(b.contract.fieldsJson).some((f) => f.signer === "CLIENT"),
                  }
                : null
            }
            payment={b.retainerCents > 0 && b.paymentStatus === "UNPAID" ? { cents: b.retainerCents, bookingId: b.id, online: profile ? clientPaymentMethods(profile).stripeLive || clientPaymentMethods(profile).paypalLive : false } : null}
            payMethods={{
              stripe: profile?.showStripe ?? true,
              paypal: profile?.showPaypal ?? false,
              manual: !!(profile?.showManual && profile.manualEnabled),
            }}
          />
        ) : null}
      </main>
    </div>
  );
}
