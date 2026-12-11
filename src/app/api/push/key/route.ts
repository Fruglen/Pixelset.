import { publicKey } from "@/lib/push-routes";

// D12: the public key a browser needs to subscribe to Pixora alerts.
export const dynamic = "force-dynamic";
export async function GET() {
  return publicKey();
}
