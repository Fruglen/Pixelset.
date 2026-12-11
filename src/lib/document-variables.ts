import { db } from "./db";
import { addressLine, customVariableContext, parseCustomVariables } from "./contract-vars";

// M60: the extra smart field values every document gets: addresses, business
// contact details and the photographer's custom variables. Spread into the
// context passed to renderSmartFields().
export async function documentVariables(
  userId: string,
  contact?: { address?: string | null } | null
): Promise<Record<string, string>> {
  const profile = await db.studioProfile.findUnique({
    where: { userId },
    select: { businessAddress: true, businessEmail: true, businessPhone: true, customVariablesJson: true },
  });
  return {
    client_address: addressLine(contact?.address),
    business_address: addressLine(profile?.businessAddress),
    business_email: profile?.businessEmail ?? "",
    business_phone: profile?.businessPhone ?? "",
    ...customVariableContext(parseCustomVariables(profile?.customVariablesJson)),
  };
}
