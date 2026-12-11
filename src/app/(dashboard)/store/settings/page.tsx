import { requirePageUser } from "@/lib/auth";
import { getStoreProfile } from "@/lib/store";
import { chargeSetup } from "@/lib/pay-settle";
import { paymentsStatus } from "@/lib/processors";
import StoreSettingsClient from "./store-settings-client";

export const dynamic = "force-dynamic";

export default async function StoreSettingsPage() {
  const user = (await requirePageUser());
  const profile = await getStoreProfile(user.id);
  const setup = await chargeSetup(user.id);
  const status = paymentsStatus();
  return (
    <StoreSettingsClient
      profile={{
        storeOpen: profile.storeOpen,
        closedMessage: profile.closedMessage,
        currency: profile.currency,
        cardPayments: profile.cardPayments,
        offlinePayments: profile.offlinePayments,
        paypalPayments: profile.paypalPayments,
        minOrderCents: profile.minOrderCents,
        offlineInstructions: profile.offlineInstructions,
        digitalLicense: profile.digitalLicense,
        termsOfSale: profile.termsOfSale,
        labEnabled: profile.labEnabled,
        labName: profile.labName,
        labEmail: profile.labEmail,
        labEndpoint: profile.labEndpoint,
        whiteLabelPackaging: profile.whiteLabelPackaging,
        orderDelayHours: profile.orderDelayHours,
        maintainMarkup: profile.maintainMarkup,
        rounding: profile.rounding,
        giftCardSharing: profile.giftCardSharing,
      }}
      payments={{ label: status.label, mode: status.mode, cardReady: setup.stripeLive, paypalReady: setup.paypalLive }}
      labKeyPresent={Boolean(process.env.LAB_API_KEY)}
      webhookPresent={Boolean(process.env.LAB_WEBHOOK_SECRET)}
    />
  );
}
