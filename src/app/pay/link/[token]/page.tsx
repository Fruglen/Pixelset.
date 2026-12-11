import { notFound } from "next/navigation";
import { brandFor, brandVars } from "@/lib/brand";
import { BrandMark } from "@/components/brand-mark";
import type { Metadata } from "next";
import { db } from "@/lib/db";
import { getStudioProfile } from "@/lib/studio";
import { PayBox } from "@/components/pay-box";
import { chargeSetup } from "@/lib/pay-settle";
import { fmtMoney } from "@/lib/studio";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Payment" };

export default async function PayLinkPage(
  props: { params: Promise<{ token: string }>; searchParams?: Promise<{ paid?: string; cancelled?: string; failed?: string }> }
) {
  const searchParams = await props.searchParams;
  const params = await props.params;
  const link = await db.paymentLink.findUnique({ where: { token: params.token } });
  if (!link || !link.active) notFound();
  const user = await db.user.findUnique({ where: { id: link.userId } });
  if (!user) notFound();
  const profile = await getStudioProfile(user.id);
  const brand = await brandFor(user.id);
  const setup = await chargeSetup(user.id);
  return (
    <div className="min-h-screen bg-neutral-50 text-ink py-12 px-4 branded" style={brandVars(brand)}>
      <div className="max-w-md mx-auto">
        <div className="mb-3"><BrandMark brand={brand} /></div>
        <h1 className="font-display text-2xl text-center">{link.title}</h1>
        {link.description ? <p className="text-sm text-neutral-600 text-center mt-3">{link.description}</p> : null}
        {link.amountCents > 0 ? <p className="text-center text-3xl font-display mt-5">{fmtMoney(link.amountCents)}</p> : null}
        {searchParams?.paid ? (
          <p className="mt-6 text-sm text-ok-800 bg-ok-50 border border-ok-200 rounded-md px-3 py-3 text-center" role="status">
            Thank you, your payment was received. A receipt is on its way to your email.
          </p>
        ) : (
          <div className="mt-8 bg-white border border-neutral-200 rounded-xl p-5">
            {searchParams?.cancelled || searchParams?.failed ? (
              <p className="text-sm text-amber-800 bg-amber-50 border border-amber-200 rounded-md px-3 py-2 mb-4">The payment was not finished, so you have not been charged.</p>
            ) : null}
            <PayBox
              endpoint={`/api/pay-link/${link.token}`}
              choices={link.amountCents > 0 ? [{ id: "fixed", label: link.title, cents: link.amountCents }] : []}
              card={setup.stripeLive}
              paypal={setup.paypalLive}
              tips={profile.tipsEnabled && link.allowTips}
              gift={false}
              askPayer
              howToPay={profile.showManual && profile.manualEnabled ? profile.manualInstructions.trim() : ""}
              testMode={setup.mode === "test"}
            />
          </div>
        )}
      </div>
    </div>
  );
}
