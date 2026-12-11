import { requirePageUser } from "@/lib/auth";
import { getStoreProfile } from "@/lib/store";
import { chargeSetup } from "@/lib/pay-settle";
import { paymentsStatus } from "@/lib/processors";
import StoreSettingsClient from "./store-settings-client";
import LabSettings from "./lab-settings";
import { LAB_DIRECTORY, LAB_PROVIDERS } from "@/lib/labs";
import { parseAddress } from "@/lib/lab";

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
      labCard={
        <LabSettings
          labs={LAB_PROVIDERS.map((l) => ({
            id: l.id,
            name: l.id === "email" ? "Email order sheet (any lab)" : l.id === "custom" ? "My lab's own order address" : l.name,
            regions: l.regions,
            ready: l.mode() !== null && l.keys.every((k) => Boolean(process.env[k])),
            mode: l.mode(),
            missing: l.keys.filter((k) => !process.env[k]),
            colorCorrection: l.colorCorrection,
            packaging: l.packaging,
            needsEndpoint: Boolean(l.needsEndpoint),
            needsEmail: Boolean(l.needsEmail),
          }))}
          directory={LAB_DIRECTORY}
          initial={{
            labEnabled: profile.labEnabled,
            labProvider: profile.labProvider,
            labEmail: profile.labEmail,
            labEndpoint: profile.labEndpoint,
            labColorCorrection: profile.labColorCorrection,
            labPackaging: profile.labPackaging,
            labShipSpeed: profile.labShipSpeed,
            studioAddress: { name: "", line1: "", line2: "", city: "", region: "", postal: "", country: "US", phone: "", ...parseAddress(profile.studioAddress) },
          }}
        />
      }
    />
  );
}
