import { NextRequest } from "next/server";
import { addDevice, listDevices, removeDevice } from "@/lib/push-routes";

// D12: native apps register their Apple or Firebase token here with the API token.
export const dynamic = "force-dynamic";
export async function GET(req: NextRequest) {
  return listDevices(req, "token");
}
export async function POST(req: NextRequest) {
  return addDevice(req, "token");
}
export async function DELETE(req: NextRequest) {
  return removeDevice(req, "token");
}
