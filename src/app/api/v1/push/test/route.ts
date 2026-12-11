import { NextRequest } from "next/server";
import { sendTest } from "@/lib/push-routes";

// D12: lets a native app check its alerts end to end.
export async function POST(req: NextRequest) {
  return sendTest(req, "token");
}
