import { requirePageUser } from "@/lib/auth";
import { getStoreProfile } from "@/lib/store";
import { chargeSetup } from "@/lib/pay-settle";
import { paymentsStatus } from "@/lib/processors";
import StoreSettingsClient from "./store-settings-client";
import LabConnections from "./lab-connections";
import { publicAccount, readLabAccounts, vaultReady } from "@/lib/labs/accounts";
import { labStatusRows } from "@/lib/labs/index";
import { PRODIGI_SHIPPING } from "@/lib/labs/prodigi";
import { WHCC_PACKAGING, WHCC_PRIORITIES } from "@/lib/labs/whcc";

export const dynamic = "force-dynamic";

export default async function StoreSettingsPage() {
  const user = (await requirePageUser());
  const profile = await getStoreProfile(user.id);
  const setup = await chargeSetup(user.id);
  const status = paymentsStatus();
  const labAccounts = readLabAccounts(profile.labAccounts);
  return (
    <>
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
    <LabConnections
      labs={labStatusRows(labAccounts).map((r) => ({ ...r, account: publicAccount(labAccounts[r.id]) }))}
      defaultLab={profile.labName}
      vaultReady={vaultReady()}
      cronReady={Boolean(process.env.CRON_SECRET)}
      options={{
        whccPriorities: WHCC_PRIORITIES.map((p) => ({ id: p.id, label: p.label })),
        whccPackaging: WHCC_PACKAGING.map((p) => ({ id: p.id, label: p.label })),
        prodigiShipping: [...PRODIGI_SHIPPING],
      }}
    />
    </>
  );
}
