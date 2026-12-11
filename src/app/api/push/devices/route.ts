import { NextRequest } from "next/server";
import { addDevice, listDevices, removeDevice } from "@/lib/push-routes";

// D12: devices that get Pixora alerts (signed-in browser, or an API token).
export const dynamic = "force-dynamic";
export async function GET(req: NextRequest) {
  return listDevices(req, "session");
}
export async function POST(req: NextRequest) {
  return addDevice(req, "session");
}
export async function DELETE(req: NextRequest) {
  return removeDevice(req, "session");
}
