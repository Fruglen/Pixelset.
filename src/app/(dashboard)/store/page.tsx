import { getCurrentUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { getStoreProfile } from "@/lib/store";
import GetStartedClient from "./get-started-client";

export const dynamic = "force-dynamic";

// GLE-215: Store Get Started, Pixieset's two-card composition
// ("Launch your Store in 2 easy steps"). Setup progress only drives card state.
export default async function StoreGetStartedPage() {
  const user = (await getCurrentUser())!;
  const profile = await getStoreProfile(user.id);

  const productCount = await db.product.count({ where: { priceSheet: { userId: user.id } } });

  return (
    <GetStartedClient
      productsDone={productCount > 0}
      // Pixora checkout is manual: setup counts as done once offline payment
      // is switched on with instructions for the client.
      checkoutDone={profile.offlinePayments && profile.offlineInstructions.trim().length > 0}
    />
  );
}
