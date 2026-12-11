import { NextRequest } from "next/server";
import { sendTest } from "@/lib/push-routes";

// D12: "Send a test alert" in Settings > Notifications.
export async function POST(req: NextRequest) {
  return sendTest(req, "session");
}
